"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { echoValues, fail, invalid, optStr, str, strList, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { parseLocalInput } from "@/lib/timezone";
import type { SavedEventStatus } from "@/generated/prisma/enums";
import { AiAccessError, AiTaskError } from "@/modules/ai/errors";
import { RUN_WINDOW_MS } from "@/modules/ai/run-soon";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { prisma } from "@/lib/db";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { eventFormSchema, readEventForm, type EventFormValues } from "./event-form";
import { interpretQuery } from "./interpret";
import { eventHref, LIMITS, parseEventParams, type EventView, type SearchParams } from "./params";
import { SAVED_STATUSES } from "./present";
import { checkNow, confirmEvent, createEvent, deleteEvent, registerEventLink, updateEvent } from "./private";
import { readQueuedPages, readQueuedPagesSoon } from "./read-soon";
import { readEventSources } from "./refresh";
import { DEADLINE_LEAD_OPTIONS, LEAD_DAY_OPTIONS, MINUTE_LEAD_OPTIONS, type ReminderRule } from "./reminder-plan";
import { EventError, markAllSeen, NOTES_MAX, setDismissed, setEventNotes, setEventReminders, setSavedStatus, unsaveEvent } from "./saved";
import { profileHome, profileTimeZone } from "./settings";
import { DEFAULT_EVENT_SOURCES } from "./types";
import { readWebPages, requestPageReading, searchWeb, WebSearchError } from "./web";
import { webQuery } from "./web-query";

/** Ações das telas de eventos: descobrir, salvar, lembrar, registrar e buscar na web. */

function refresh() {
  revalidatePath("/eventos", "layout");
  revalidatePath("/painel");
}

/** Erros esperados viram mensagem na tela; o resto sobe. */
function handled(err: unknown, values?: Record<string, unknown>): FormState<never> | null {
  if (err instanceof EventError) return fail(err.message, err.field ? { [err.field]: [err.message] } : undefined, values);
  if (err instanceof NotFoundError || err instanceof AiAccessError || err instanceof AiTaskError || err instanceof WebSearchError) return fail(err.message, undefined, values);
  return null;
}

interface Context {
  userId: string;
  profileId: string;
  meta: RequestMeta;
}

/** Confere a sessão e o dono do perfil antes de qualquer ação. */
async function forProfile<T>(fd: FormData, work: (ctx: Context) => Promise<FormState<T>>, values?: Record<string, unknown>): Promise<FormState<T>> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    return await work({ userId: user.id, profileId: profile.id, meta: await requestMeta() });
  } catch (err) {
    const state = handled(err, values);
    if (state) return state;
    throw err;
  }
}

/** A busca aberta na página, a partir do endereço dela. */
function viewOf(href: string): EventView {
  const params: SearchParams = {};
  for (const [key, value] of new URL(href.slice(0, 6000), "http://farol").searchParams) params[key] = [...((params[key] as string[] | undefined) ?? []), value];
  return parseEventParams(params);
}

// ───────────────────────────── Descobrir ─────────────────────────────

/** Entende a frase e abre a busca. As fontes são lidas depois, com a página já aberta. */
export async function discoverEventsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ profileId }) => {
    const phrase = str(fd, "q").replace(/\s+/g, " ").slice(0, LIMITS.phrase);
    if (!phrase) redirect("/eventos");
    const [timeZone, home] = await Promise.all([profileTimeZone(profileId), profileHome(profileId)]);
    const { criteria } = interpretQuery(phrase, { now: new Date(), timeZone, home: home.city });
    redirect(eventHref({ criteria, phrase }));
  });
}

/** Lê, em segundo plano, as fontes que já passaram do intervalo. A página acompanha e mostra o que chegar. */
export async function refreshEventSourcesAction(profileId: string, href: string): Promise<{ ok: boolean }> {
  const user = await requireUser();
  if (typeof profileId !== "string" || typeof href !== "string") return { ok: false };
  let id: string;
  try {
    id = (await assertProfileOwner(user.id, profileId)).id;
  } catch {
    return { ok: false };
  }
  const { criteria } = viewOf(href);
  const timeZone = await profileTimeZone(id);
  after(async () => {
    try {
      const { pending } = await readEventSources(criteria, { sources: DEFAULT_EVENT_SOURCES, now: new Date(), timeZone, deadline: Date.now() + 120_000 });
      await Promise.all(pending);
    } catch (err) {
      logger.error({ err }, "falha ao ler as fontes de eventos");
    }
  });
  return { ok: true };
}

export async function markEventsSeenAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ profileId }) => {
    const count = await markAllSeen(profileId, optStr(fd, "_operationId"));
    refresh();
    return success(count === 1 ? "1 evento marcado como visto." : `${count} eventos marcados como vistos.`);
  });
}

// ───────────────────────────── Salvos ─────────────────────────────

const STATUS_DONE: Record<SavedEventStatus, string> = {
  SAVED: "Evento salvo no calendário.",
  INTERESTED: "Interesse confirmado.",
  REGISTERED: "Marcado como inscrição feita. O aviso de prazo de inscrição não vem mais.",
  ATTENDED: "Presença registrada.",
};

export async function setEventStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const status = str(fd, "status");
  return forProfile(fd, async ({ userId, profileId, meta }) => {
    const eventId = str(fd, "_eventId");
    if (status === "REMOVE") {
      await unsaveEvent(userId, profileId, eventId, meta);
      refresh();
      return success("Evento removido dos salvos.");
    }
    const next = SAVED_STATUSES.find((s) => s === status);
    if (!next) return fail("Situação inválida.");
    await setSavedStatus(userId, profileId, eventId, next, meta);
    refresh();
    return success(STATUS_DONE[next]);
  });
}

/** "Não tenho interesse", ou de volta com `undo`. Na lista, quem mostra o "Desfazer" é a própria linha. */
export async function dismissEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ profileId }) => {
    const undo = str(fd, "undo") === "1";
    await setDismissed(profileId, str(fd, "_eventId"), !undo);
    if (str(fd, "_refresh") === "1") refresh();
    return success(undo ? "O evento voltou às suas listas." : "O evento não aparece mais nas suas listas.");
  });
}

export async function saveEventNotesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const notes = optStr(fd, "notes");
  return forProfile(
    fd,
    async ({ userId, profileId, meta }) => {
      if (notes && notes.length > NOTES_MAX) return fail(`As observações vão até ${NOTES_MAX.toLocaleString("pt-BR")} caracteres.`, { notes: ["Texto longo demais"] }, { notes });
      await setEventNotes(userId, profileId, str(fd, "_eventId"), notes, meta);
      refresh();
      return success("Observações salvas.");
    },
    { notes },
  );
}

/** Datas marcadas à mão num evento. */
const CUSTOM_DATES_MAX = 5;

export async function saveEventRemindersAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ userId, profileId, meta }) => {
    const eventId = str(fd, "_eventId");
    if (str(fd, "mode") === "default") {
      await setEventReminders(userId, profileId, eventId, null, meta);
      refresh();
      return success("Este evento voltou aos lembretes padrão do perfil.");
    }
    const chosen = <T extends number>(name: string, options: readonly T[]) => options.filter((o) => strList(fd, name).includes(String(o)));
    const typed = strList(fd, "date");
    const timeZone = await profileTimeZone(profileId);
    const dates = typed.map((v) => parseLocalInput(v, timeZone));
    if (dates.some((d) => d === null)) return fail("Confira a data e a hora do lembrete.", { date: ["Data ou hora inválida"] });
    if (dates.length > CUSTOM_DATES_MAX) return fail(`Cada evento pode ter até ${CUSTOM_DATES_MAX} datas marcadas.`, { date: [`No máximo ${CUSTOM_DATES_MAX}`] });
    if (dates.some((d) => d! <= new Date())) return fail("O lembrete precisa ser numa data que ainda não passou.", { date: ["Já passou"] });
    const rules: ReminderRule[] = [
      ...chosen("days", LEAD_DAY_OPTIONS).map((lead) => ({ kind: "DAYS" as const, lead })),
      ...chosen("minutes", MINUTE_LEAD_OPTIONS).map((lead) => ({ kind: "MINUTES" as const, lead })),
      ...chosen("deadline", DEADLINE_LEAD_OPTIONS).map((lead) => ({ kind: "DEADLINE" as const, lead })),
      ...dates.map((at) => ({ kind: "DATE" as const, lead: null, at: at! })),
    ];
    await setEventReminders(userId, profileId, eventId, rules, meta);
    refresh();
    return success(rules.length ? "Lembretes deste evento salvos." : "Este evento ficou sem lembretes.");
  });
}

// ───────────────────────────── Eventos da pessoa ─────────────────────────────

/** Página que não trouxe tudo: a tela abre o formulário com o que deu para ler. */
export interface EventDraft {
  link: string;
  values: EventFormValues;
}

export async function registerEventLinkAction(_prev: FormState<EventDraft>, fd: FormData): Promise<FormState<EventDraft>> {
  const url = str(fd, "url").slice(0, 2000);
  if (!url) return fail("Cole o endereço do evento.", { url: ["Cole o endereço do evento"] });
  return forProfile<EventDraft>(
    fd,
    async ({ userId, profileId, meta }) => {
      const result = await registerEventLink(userId, profileId, url, meta);
      if (result.kind === "form") return success(result.message, { link: url, values: result.values });
      refresh();
      redirect(`/eventos/${result.eventId}?registrado=${result.existing ? "existente" : result.several ? `varias-${result.several}` : "1"}`);
    },
    { url },
  );
}

export async function createEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = readEventForm(fd);
  const values = echoValues(raw, [], fd);
  const parsed = eventFormSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  return forProfile(
    fd,
    async ({ userId, profileId, meta }) => {
      const id = await createEvent(userId, profileId, parsed.data, { link: optStr(fd, "_link"), meta });
      refresh();
      redirect(`/eventos/${id}?registrado=1`);
    },
    values,
  );
}

export async function updateEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readEventForm(fd);
  const values = echoValues(raw, [], fd);
  const parsed = eventFormSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  try {
    await updateEvent(user.id, str(fd, "_eventId"), parsed.data, await requestMeta());
  } catch (err) {
    const state = handled(err, values);
    if (state) return state;
    throw err;
  }
  refresh();
  return success("Evento salvo.");
}

/** Ação sobre um evento do próprio perfil, sem formulário. */
async function onOwnEvent(fd: FormData, work: (userId: string, eventId: string, meta: RequestMeta) => Promise<FormState>): Promise<FormState> {
  const user = await requireUser();
  try {
    return await work(user.id, str(fd, "_eventId"), await requestMeta());
  } catch (err) {
    const state = handled(err);
    if (state) return state;
    throw err;
  }
}

export async function deleteEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return onOwnEvent(fd, async (userId, eventId, meta) => {
    await deleteEvent(userId, eventId, meta);
    refresh();
    redirect("/eventos/calendario?excluido=1");
  });
}

export async function confirmEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return onOwnEvent(fd, async (userId, eventId, meta) => {
    await confirmEvent(userId, eventId, meta);
    refresh();
    return success("Dados conferidos.");
  });
}

export async function checkEventAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return onOwnEvent(fd, async (userId, eventId) => {
    const { status, message } = await checkNow(userId, eventId);
    refresh();
    return status === "same" || status === "changed" ? success(message) : fail(message);
  });
}

// ───────────────────────────── Busca na web ─────────────────────────────

/** Uma busca na web gasta um crédito da pessoa: só acontece quando ela pede. */
export async function searchWebAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ userId, profileId, meta }) => {
    const now = new Date();
    const query = webQuery(viewOf(str(fd, "_href")).criteria, { timeZone: await profileTimeZone(profileId), now });
    if (!query) return fail("Escolha uma categoria ou uma palavra para buscar na web.");
    const found = await searchWeb({ userId, profileId, operationId: null, query, now });
    await audit({ action: "event.web_search", userId, profileId, metadata: { found: found.found }, ...meta });
    after(async () => {
      const deadline = Date.now() + RUN_WINDOW_MS;
      try {
        await readWebPages({ userId, profileId, pageIds: found.unread, origin: "MANUAL", deadline: Math.min(deadline, Date.now() + 90_000), now });
      } catch (err) {
        logger.error({ err }, "falha ao ler as páginas achadas na web");
      }
      await readQueuedPages(profileId, deadline);
    });
    refresh();
    if (!found.found) return success("A busca não trouxe nenhuma página. Tente outras palavras ou um lugar maior.");
    return success(`${found.found === 1 ? "1 página encontrada" : `${found.found} páginas encontradas`}. O Farol está procurando os eventos nelas.`);
  });
}

export async function readWebPageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ userId, profileId }) => {
    const page = await prisma.eventWebPage.findFirst({ where: { id: str(fd, "_pageId"), profileId }, select: { id: true, content: true } });
    if (!page) throw new NotFoundError("Página não encontrada");
    if (!page.content) return fail("A busca não trouxe o texto desta página. Abra o link ou registre o evento por ele.");
    await requestPageReading({ userId, profileId, pageId: page.id, origin: "MANUAL" });
    readQueuedPagesSoon(profileId);
    refresh();
    return success("A IA está lendo a página.");
  });
}

export async function dismissWebPageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return forProfile(fd, async ({ profileId }) => {
    const { count } = await prisma.eventWebPage.updateMany({ where: { id: str(fd, "_pageId"), profileId }, data: { dismissedAt: new Date() } });
    if (!count) throw new NotFoundError("Página não encontrada");
    refresh();
    return success("Página retirada da lista.");
  });
}
