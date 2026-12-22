import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { aiAccess } from "@/modules/ai/consent";
import { enqueueTask } from "@/modules/ai/queue";
import { loadCredential, markCredential } from "@/modules/search/credentials";
import type { SourceRunResult } from "@/modules/search/runner";
import { consumeUsage } from "@/modules/search/usage";
import { SourceError } from "@/modules/sources/types";
import { addDays, zonedParts } from "@/lib/timezone";
import { criteriaOfOperation, DEFAULT_HORIZON } from "./criteria";
import { mapLimit } from "./connectors/shared";
import { searchTavily } from "./connectors/tavily";
import { hasDateWithin } from "./extract-check";
import type { EventOperation } from "./matches";
import { normalizeEvent } from "./normalize";
import { readPage } from "./page-reader";
import { EVENT_SOURCE_INFO } from "./registry";
import { profileTimeZone } from "./settings";
import { upsertEvents } from "./store";
import type { NormalizedEvent } from "./types";
import { webQuery, type WebQuery } from "./web-query";

/**
 * Busca de eventos na web inteira, com a chave da pessoa. O serviço devolve páginas; o Farol lê os dados
 * estruturados das que permitem e, com um provedor de IA configurado, pede à IA que ache os eventos no
 * texto das demais. O que sobrar fica como página para a pessoa conferir.
 */

export class WebSearchError extends Error {
  constructor(
    message: string,
    readonly reason: "no_key" | "no_subject" | "limit" | "source",
    readonly status: SourceRunResult["status"] = "error",
  ) {
    super(message);
    this.name = "WebSearchError";
  }
}

/** A mesma busca tem a mesma chave: é por ela que a tela acha as páginas. */
export const webQueryKey = (query: Pick<WebQuery, "text">) => sha256Hex(query.text.toLowerCase()).slice(0, 32);

export const webScope = (userId: string) => `tavily:${userId}`;

export interface WebSearchOutcome {
  queryKey: string;
  found: number;
  /** Páginas que ainda não foram lidas. */
  unread: string[];
}

/** Faz uma busca (gasta 1 crédito) e guarda as páginas. */
export async function searchWeb(input: { userId: string; profileId: string; operationId: string | null; query: WebQuery; now: Date }): Promise<WebSearchOutcome> {
  const { userId, profileId, query, now } = input;
  const cred = await loadCredential(userId, "tavily");
  if (!cred) throw new WebSearchError("Cadastre a sua chave gratuita da Tavily em Configurações › Integrações para buscar na web.", "no_key", "not_configured");
  if (!(await consumeUsage({ scope: webScope(userId), limit: cred.dailyLimit, userId, now })))
    throw new WebSearchError(`O limite de ${cred.dailyLimit} ${cred.dailyLimit === 1 ? "busca" : "buscas"} na web por dia foi atingido. Ele renova à meia-noite (UTC), e você pode mudá-lo em Integrações.`, "limit", "rate_limited");
  let results;
  try {
    results = await searchTavily(cred.secret.apiKey, query.text, { country: query.country });
  } catch (err) {
    if (!(err instanceof SourceError)) {
      logger.error({ err }, "falha na busca da web");
      throw new WebSearchError("Falha inesperada na busca da web.", "source");
    }
    if (err.kind === "auth") await markCredential(userId, "tavily", "error", err.message);
    throw new WebSearchError(err.message, "source", err.kind === "rate_limited" ? "rate_limited" : err.kind === "timeout" ? "timed_out" : "error");
  }
  await markCredential(userId, "tavily", "ok");

  const queryKey = webQueryKey(query);
  const unread: string[] = [];
  for (const r of results) {
    const page = { operationId: input.operationId, query: query.text, queryKey, title: r.title, snippet: r.snippet, content: r.content, foundAt: now };
    const known = await prisma.eventWebPage.findUnique({ where: { profileId_url: { profileId, url: r.url } }, select: { id: true, status: true, dismissedAt: true } });
    if (known) {
      // Uma página já lida não gasta outra leitura; a que não tinha evento pode ter mudado.
      const again = known.status !== "EXTRACTED" && !known.dismissedAt;
      const { operationId, ...rest } = page;
      // Uma busca avulsa que acha a mesma página não a tira da operação que a tinha encontrado.
      await prisma.eventWebPage.update({ where: { id: known.id }, data: { ...rest, ...(operationId ? { operationId } : {}), ...(again ? { status: "READING" } : {}) } });
      if (again) unread.push(known.id);
    } else unread.push((await prisma.eventWebPage.create({ data: { profileId, url: r.url, ...page, status: "READING" }, select: { id: true } })).id);
  }
  return { queryKey, found: results.length, unread };
}

/** Páginas lidas por IA a cada busca: as demais a pessoa manda ler, se quiser. */
export const AI_PAGES_PER_SEARCH = 5;
const PAGE_TIMEOUT_MS = 8_000;

export interface ReadPagesOutcome {
  /** Eventos gravados a partir dos dados estruturados das páginas. */
  eventIds: string[];
  /** Tarefas de IA criadas para o texto das demais. */
  taskIds: string[];
}

/** Lê as páginas achadas: primeiro os dados estruturados que elas publicam; sem eles, a IA. */
export async function readWebPages(input: { userId: string; profileId: string; pageIds: string[]; origin: "MANUAL" | "AUTO"; deadline: number; now: Date }): Promise<ReadPagesOutcome> {
  const { userId, profileId, now } = input;
  const pages = await prisma.eventWebPage.findMany({ where: { id: { in: input.pageIds }, profileId } });
  const order = new Map(input.pageIds.map((id, i) => [id, i]));
  pages.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  const timeZone = await profileTimeZone(profileId);
  const robots = new Map<string, Promise<string | null>>();
  const eventIds: string[] = [];

  const rest = await mapLimit(pages, 3, async (page) => {
    if (Date.now() > input.deadline - PAGE_TIMEOUT_MS) return page;
    const reading = await readPage(page.url, { automatic: true, robots, now, timeoutMs: PAGE_TIMEOUT_MS });
    if (reading.kind === "gone") {
      await prisma.eventWebPage.update({ where: { id: page.id }, data: { status: "NO_EVENT" } });
      return null;
    }
    const list = reading.kind === "read" ? reading.list : [];
    const events = list
      .map((e, i) =>
        normalizeEvent(
          "web",
          { ...e.data, externalId: `${profileId}:${sha256Hex(`${page.url}|${list.length > 1 ? `${e.title}|${i}` : ""}`).slice(0, 24)}`, title: e.title, start: e.start!, url: e.data.url ?? page.url, sourceUrl: page.url },
          { defaultTimeZone: timeZone, now },
        ),
      )
      .filter((e): e is NormalizedEvent => e !== null && e.lastsUntil > now);
    if (!events.length) return page;
    const refs = await upsertEvents(events, { ownerProfileId: profileId, now });
    eventIds.push(...refs.map((r) => r.id));
    await prisma.eventWebPage.update({ where: { id: page.id }, data: { status: "EXTRACTED", eventIds: refs.map((r) => r.id) } });
    return null;
  });

  const left = rest.filter((p) => p !== null);
  const access = left.length ? await aiAccess(userId, profileId) : null;
  const today = zonedParts(now, timeZone);
  const readable = access?.ok ? left.filter((p) => p.content && hasDateWithin({ title: p.title, text: p.content }, today, addDays(today, DEFAULT_HORIZON))).slice(0, AI_PAGES_PER_SEARCH) : [];
  const taskIds: string[] = [];
  for (const p of readable) {
    try {
      taskIds.push((await requestPageReading({ userId, profileId, pageId: p.id, origin: input.origin })).id);
    } catch (err) {
      logger.warn({ err }, "leitura de página por IA não pedida");
      break;
    }
  }
  const queued = new Set(readable.slice(0, taskIds.length).map((p) => p.id));
  const waiting = left.filter((p) => !queued.has(p.id)).map((p) => p.id);
  if (waiting.length) await prisma.eventWebPage.updateMany({ where: { id: { in: waiting } }, data: { status: "FOUND" } });
  return { eventIds, taskIds };
}

/** Coloca a leitura de uma página por IA na fila. */
export async function requestPageReading(input: { userId: string; profileId: string; pageId: string; origin: "MANUAL" | "AUTO" }) {
  const task = await enqueueTask({ userId: input.userId, profileId: input.profileId, type: "EVENT_EXTRACTION", params: { pageId: input.pageId }, origin: input.origin, dedupe: input.pageId });
  await prisma.eventWebPage.updateMany({ where: { id: input.pageId, profileId: input.profileId }, data: { status: "READING" } });
  return task;
}

// ───────────────────────────── Operações ─────────────────────────────

/** Cada busca gasta 1 crédito: uma operação busca na web no máximo uma vez por dia. */
const AUTO_COOLDOWN_MS = 23 * 3_600_000;
const MANUAL_COOLDOWN_MS = 6 * 3_600_000;

export interface WebState {
  lastRunAt?: string;
  queryKey?: string;
  lastStatus?: SourceRunResult["status"];
}

/** Parte da web na execução de uma operação: busca, lê as páginas e devolve a linha do histórico. */
export async function readWebForOperation(op: EventOperation, state: WebState, opts: { manual: boolean; now: Date; deadline: number; timeZone: string }): Promise<{ result: SourceRunResult; state: WebState }> {
  const base: SourceRunResult = { source: "web", label: EVENT_SOURCE_INFO.web.label, status: "ok", fetched: 0, matched: 0, created: 0 };
  const query = webQuery(criteriaOfOperation(op), { timeZone: opts.timeZone, now: opts.now });
  if (!query) return { result: { ...base, status: "skipped", message: "A busca na web precisa de uma categoria ou de uma palavra." }, state };
  const queryKey = webQueryKey(query);
  const last = state.lastRunAt ? new Date(state.lastRunAt).getTime() : 0;
  if (last && opts.now.getTime() - last < (opts.manual ? MANUAL_COOLDOWN_MS : AUTO_COOLDOWN_MS) && (state.queryKey === queryKey || !opts.manual))
    return { result: { ...base, status: "up_to_date", message: "Já buscou na web há pouco. Cada busca gasta 1 crédito, então a operação busca uma vez por dia." }, state };
  try {
    const found = await searchWeb({ userId: op.profile.userId, profileId: op.profileId, operationId: op.id, query, now: opts.now });
    const read = await readWebPages({ userId: op.profile.userId, profileId: op.profileId, pageIds: found.unread, origin: "AUTO", deadline: opts.deadline, now: opts.now });
    const message = [
      `Busca: “${query.text}”.`,
      `${found.found} ${found.found === 1 ? "página encontrada" : "páginas encontradas"}.`,
      read.taskIds.length ? `${read.taskIds.length} ${read.taskIds.length === 1 ? "vai ser lida" : "vão ser lidas"} por IA.` : null,
    ].filter(Boolean).join(" ");
    return { result: { ...base, fetched: found.found, message }, state: { lastRunAt: opts.now.toISOString(), queryKey, lastStatus: "ok" } };
  } catch (err) {
    if (!(err instanceof WebSearchError)) throw err;
    return { result: { ...base, status: err.status, message: err.message }, state: { ...state, lastStatus: err.status } };
  }
}

// ───────────────────────────── Para a tela ─────────────────────────────

/** Uma leitura que passou disto sem terminar foi interrompida. */
const READING_MAX_MS = 5 * 60_000;

export interface WebPageView {
  id: string;
  url: string;
  title: string;
  snippet: string | null;
  foundAt: Date;
  state: "found" | "reading" | "extracted" | "no_event";
  /** Eventos que saíram da página e ainda existem. */
  events: { id: string; title: string }[];
  /** Por que a leitura por IA não terminou. */
  error: string | null;
  hasText: boolean;
}

/** Páginas guardadas de uma busca ou de uma operação. */
export async function webPages(profileId: string, where: { queryKey: string } | { operationId: string }, now: Date): Promise<WebPageView[]> {
  const rows = await prisma.eventWebPage.findMany({
    where: { profileId, dismissedAt: null, ...where },
    orderBy: [{ foundAt: "desc" }, { id: "asc" }],
    take: 40,
    select: { id: true, url: true, title: true, snippet: true, foundAt: true, status: true, eventIds: true, content: true },
  });
  if (!rows.length) return [];
  const [tasks, events] = await Promise.all([
    prisma.aiTask.findMany({
      where: { profileId, type: "EVENT_EXTRACTION", createdAt: { gt: new Date(now.getTime() - 14 * 86_400_000) } },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { status: true, error: true, params: true },
    }),
    prisma.event.findMany({ where: { id: { in: rows.flatMap((r) => r.eventIds) }, ownerProfileId: profileId }, orderBy: { startsAt: "asc" }, select: { id: true, title: true } }),
  ]);
  const latest = new Map<string, { status: string; error: string | null }>();
  for (const t of tasks) {
    const pageId = (t.params as { pageId?: string } | null)?.pageId;
    if (pageId && !latest.has(pageId)) latest.set(pageId, t);
  }
  return rows.map(({ status, content, eventIds, ...p }) => {
    const task = latest.get(p.id);
    const active = task?.status === "QUEUED" || task?.status === "RUNNING";
    const reading = status === "READING" && (active || (!task && now.getTime() - p.foundAt.getTime() < READING_MAX_MS));
    return {
      ...p,
      events: events.filter((e) => eventIds.includes(e.id)),
      state: reading ? "reading" : status === "EXTRACTED" ? "extracted" : status === "NO_EVENT" ? "no_event" : "found",
      error: task?.status === "FAILED" ? task.error : null,
      hasText: Boolean(content),
    } satisfies WebPageView;
  });
}
