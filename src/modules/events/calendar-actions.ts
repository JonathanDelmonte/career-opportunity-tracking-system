"use server";

import { revalidatePath } from "next/cache";
import { bool, echoValues, fail, str, strList, success, type FormState } from "@/lib/forms";
import { isTimeZone, parseTimeInput } from "@/lib/timezone";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { followAgenda, refreshAgenda, unfollowAgenda } from "./agendas";
import { syncProfileReminders } from "./reminders";
import { DEADLINE_LEAD_OPTIONS, LEAD_DAY_OPTIONS } from "./reminder-plan";
import { EventError } from "./saved";
import { saveCalendarPrefs } from "./settings";
import { createCalendarFeed, revokeCalendarFeed, setFeedApplications } from "./subscription";

/** Ações das agendas acompanhadas, dos lembretes padrão e do calendário assinado por outros aplicativos. */

function handled(err: unknown, values?: Record<string, unknown>): FormState<never> | null {
  if (err instanceof EventError) return fail(err.message, err.field ? { [err.field]: [err.message] } : undefined, values);
  if (err instanceof NotFoundError) return fail(err.message, undefined, values);
  return null;
}

async function guarded<T>(work: (userId: string, meta: RequestMeta) => Promise<FormState<T>>, values?: Record<string, unknown>): Promise<FormState<T>> {
  const user = await requireUser();
  try {
    return await work(user.id, await requestMeta());
  } catch (err) {
    const state = handled(err, values);
    if (state) return state;
    throw err;
  }
}

function refresh() {
  revalidatePath("/eventos", "layout");
  revalidatePath("/painel");
}

const eventCount = (n: number) => (n === 0 ? "nenhum evento futuro" : n === 1 ? "1 evento futuro" : `${n} eventos futuros`);

// ───────────────────────────── Agendas ─────────────────────────────

export async function followAgendaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const address = str(fd, "address").slice(0, 2000);
  return guarded(
    async (userId, meta) => {
      const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
      const result = await followAgenda(userId, profile.id, address, meta);
      refresh();
      return success(`Acompanhando ${result.label}${result.events === null ? "" : `: ${eventCount(result.events)}`}.`);
    },
    { address },
  );
}

export async function unfollowAgendaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(async (userId, meta) => {
    const { label, kept } = await unfollowAgenda(userId, str(fd, "_agendaId"), meta);
    refresh();
    return success(`${label} não é mais acompanhada.${kept ? ` ${kept === 1 ? "O evento salvo dela continua" : `Os ${kept} eventos salvos dela continuam`} no calendário.` : ""}`);
  });
}

export async function refreshAgendaAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(async (userId) => {
    const { events } = await refreshAgenda(userId, str(fd, "_agendaId"));
    refresh();
    return success(`Agenda lida: ${eventCount(events)}.`);
  });
}

// ───────────────────────────── Lembretes padrão ─────────────────────────────

export async function saveCalendarPrefsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const pick = <T extends number>(name: string, options: readonly T[]) => options.filter((o) => strList(fd, name).includes(String(o)));
  const input = {
    leadDays: pick("leadDays", LEAD_DAY_OPTIONS),
    deadlineLeadDays: pick("deadlineLeadDays", DEADLINE_LEAD_OPTIONS),
    remindAt: str(fd, "remindAt"),
    timeZone: str(fd, "timeZone"),
    notifyChanges: bool(fd, "notifyChanges"),
  };
  const values = echoValues(input);
  const remindAtMinutes = parseTimeInput(input.remindAt);
  if (remindAtMinutes === null) return fail("Informe a hora dos lembretes, como 09:00.", { remindAt: ["Hora inválida"] }, values);
  if (!isTimeZone(input.timeZone)) return fail("Escolha o fuso horário.", { timeZone: ["Fuso inválido"] }, values);
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    const { leadDays, deadlineLeadDays, timeZone, notifyChanges } = input;
    await saveCalendarPrefs(profile.id, { leadDays, deadlineLeadDays, remindAtMinutes, notifyChanges, timeZone });
    await syncProfileReminders(profile.id);
    syncCalendarsSoon(profile.id);
    await audit({ action: "calendar.settings.update", userId, profileId: profile.id, metadata: { leadDays, deadlineLeadDays, notifyChanges }, ...meta });
    refresh();
    revalidatePath("/configuracoes/automacao");
    return success("Lembretes salvos.");
  }, values);
}

// ───────────────────────────── Calendário assinado ─────────────────────────────

/** Endereço novo do calendário. Só aparece nesta resposta: no banco fica a impressão digital dele. */
export async function createCalendarFeedAction(_prev: FormState<{ url: string }>, fd: FormData): Promise<FormState<{ url: string }>> {
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    const { url, rotated } = await createCalendarFeed(userId, profile.id, { meta });
    revalidatePath("/eventos/calendario/configurar");
    return success(rotated ? "Endereço trocado. O anterior parou de funcionar." : "Endereço criado.", { url });
  });
}

export async function setFeedApplicationsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    const include = bool(fd, "includeApplications");
    if (!(await setFeedApplications(userId, profile.id, include, meta))) return fail("Crie o endereço do calendário primeiro.");
    revalidatePath("/eventos/calendario/configurar");
    return success(include ? "Entrevistas e tarefas das candidaturas entram na próxima leitura." : "As candidaturas saem do calendário na próxima leitura.");
  });
}

export async function revokeCalendarFeedAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(async (userId, meta) => {
    const profile = await assertProfileOwner(userId, str(fd, "_profileId"));
    await revokeCalendarFeed(userId, profile.id, meta);
    revalidatePath("/eventos/calendario/configurar");
    return success("Endereço desativado. Os aplicativos que o assinavam param de receber os eventos.");
  });
}
