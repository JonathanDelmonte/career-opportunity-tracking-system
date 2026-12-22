import "server-only";
import { createHash } from "node:crypto";
import { findBrazilState } from "@/lib/brazil";
import { decryptField } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { safeFetchCalendar, SafeFetchError } from "@/lib/safe-fetch";
import { claimFeedIfDue, ensureFeedRows, recordFeedFailure, recordFeedSuccess, type FeedRow, type FeedStatus } from "@/modules/search/feed-state";
import { SourceError } from "@/modules/sources/types";
import { fetchAgendaTech } from "./connectors/agendatech";
import { fetchConfsTech } from "./connectors/confstech";
import { fetchDevelopersEvents } from "./connectors/developers-events";
import { calendarEvents, calendarWindow, fetchLumaCity, fetchMeetupGroup } from "./connectors/ics";
import { openAgendaKnown, openAgendaUid, openAgendaWhere, readOpenAgendaRecords, searchOpenAgenda, type OpenAgendaQuery } from "./connectors/openagenda";
import { fetchSebraeState, type SebraeKnown } from "./connectors/sebrae";
import type { EventFeedData } from "./connectors/shared";
import { agendaContext } from "./crypto-context";
import { parseCalendar } from "./ical/parse";
import { normalizeEvent } from "./normalize";
import { lumaCity } from "./places";
import { EVENT_SOURCE_INFO, isEventGlobalFeed } from "./registry";
import { profileTimeZone } from "./settings";
import { markEventsMissing, markMissing, upsertEvents } from "./store";
import type { EventSource, NormalizedEvent, RawEvent } from "./types";

/**
 * Leitura das fontes de eventos: listas inteiras (confs.tech...), agendas (cidade do Luma, loja estadual
 * do Sebrae, grupo do Meetup, endereço .ics) e consultas ao OpenAgenda. Cada uma tem uma linha de controle
 * em SourceFeed, que garante o intervalo mínimo entre leituras em toda a instalação.
 */

export interface EventFeedSpec {
  source: EventSource;
  intervalMinutes: number;
  /** Cidade do Luma, estado do Sebrae, grupo do Meetup ou id da agenda privada. */
  ref: string | null;
}

/** "luma:lisbon", "sebrae:sp", "meetup:wpsampa", "ics:<id>", "confstech". Null quando a chave não é de eventos. */
export function eventFeedSpec(key: string): EventFeedSpec | null {
  if (isEventGlobalFeed(key)) return { source: key, intervalMinutes: EVENT_SOURCE_INFO[key].intervalMinutes!, ref: null };
  const m = /^(luma|sebrae|meetup|ics):(.+)$/.exec(key);
  if (!m) return null;
  const [source, ref] = [m[1] as "luma" | "sebrae" | "meetup" | "ics", m[2]!];
  if ((source === "luma" || source === "sebrae") && !placeOfFeed(source, ref)) return null;
  return { source, intervalMinutes: EVENT_SOURCE_INFO[source].intervalMinutes!, ref };
}

/** Cidade ou estado de uma agenda. */
const placeOfFeed = (source: EventSource, ref: string | null): string | null =>
  source === "luma" ? (lumaCity(ref ?? "")?.name ?? null) : source === "sebrae" ? (findBrazilState(ref)?.name ?? null) : null;

export async function ensureEventFeeds(keys: string[], labels: Record<string, string> = {}): Promise<void> {
  await ensureFeedRows(
    keys.flatMap((key): FeedRow[] => {
      const spec = eventFeedSpec(key);
      if (!spec) return [];
      return [{ key, source: spec.source, ref: spec.ref, label: labels[key] ?? placeOfFeed(spec.source, spec.ref) }];
    }),
  );
}

interface FeedContents extends EventFeedData {
  ownerProfileId: string | null;
  defaultTimeZone?: string;
  /** Nome que a própria agenda informa. */
  name?: string | null;
  /** Fonte lida página a página: `events` tem só as abertas agora. */
  pages?: { gone: string[]; empty: Record<string, string>; pending: number };
}

/** O que já se sabe de uma loja do Sebrae: evita reabrir páginas que não mudaram. */
async function sebraeKnown(feedKey: string, now: Date): Promise<SebraeKnown> {
  const [feed, rows] = await Promise.all([
    prisma.sourceFeed.findUnique({ where: { key: feedKey }, select: { emptyPages: true } }),
    prisma.event.findMany({
      where: { feedKey },
      select: { externalId: true, url: true, checkedAt: true, lastsUntil: true, missingSince: true, _count: { select: { saved: true } }, canonical: { select: { _count: { select: { saved: true } } } } },
    }),
  ]);
  const known: SebraeKnown = { upcoming: new Map(), past: new Set(), empty: { ...((feed?.emptyPages ?? {}) as Record<string, string>) } };
  for (const e of rows) {
    if (e.missingSince) known.empty[e.externalId] ??= e.missingSince.toISOString();
    else if (e.lastsUntil <= now) known.past.add(e.externalId);
    else if (e.url) known.upcoming.set(e.externalId, { url: e.url, checkedAt: e.checkedAt, saved: e._count.saved + (e.canonical?._count.saved ?? 0) > 0 });
  }
  return known;
}

/** Lê e interpreta um calendário .ics de um endereço informado pela pessoa. */
export async function readCalendarUrl(url: string, agendaId: string, defaultTimeZone: string, now = new Date()): Promise<{ events: RawEvent[]; name: string | null; truncated: number }> {
  let text: string;
  try {
    ({ text } = await safeFetchCalendar(url));
  } catch (err) {
    if (!(err instanceof SafeFetchError)) throw err;
    throw new SourceError(err.message, err.kind === "gone" ? "not_found" : err.kind === "timeout" ? "timeout" : "unavailable");
  }
  const calendar = parseCalendar(text, calendarWindow(now));
  return { events: calendarEvents(calendar, agendaId, calendar.timeZone ?? defaultTimeZone), name: calendar.name, truncated: calendar.truncated };
}

async function fetchContents(key: string, spec: EventFeedSpec, now: Date): Promise<FeedContents> {
  switch (spec.source) {
    case "confstech":
      return { ...(await fetchConfsTech(now)), ownerProfileId: null };
    case "developers_events":
      return { ...(await fetchDevelopersEvents(now)), ownerProfileId: null };
    case "agendatech":
      return { ...(await fetchAgendaTech(now)), ownerProfileId: null };
    case "luma":
      return { ...(await fetchLumaCity(spec.ref!, now)), ownerProfileId: null };
    case "sebrae": {
      const { events, complete, gone, emptyPages, pending } = await fetchSebraeState(spec.ref!.toUpperCase(), await sebraeKnown(key, now), { now });
      return { events, complete, ownerProfileId: null, pages: { gone, empty: emptyPages, pending } };
    }
    case "meetup":
      return { ...(await fetchMeetupGroup(spec.ref!, now)), ownerProfileId: null };
    case "ics": {
      const agenda = await prisma.eventAgenda.findUnique({ where: { id: spec.ref! } });
      if (!agenda?.urlEnc) throw new SourceError("Agenda removida.", "not_found");
      const defaultTimeZone = await profileTimeZone(agenda.profileId);
      const read = await readCalendarUrl(decryptField(agenda.urlEnc, agendaContext(agenda.id)), agenda.id, defaultTimeZone, now);
      return { events: read.events, complete: read.truncated === 0, ownerProfileId: agenda.profileId, defaultTimeZone, name: read.name };
    }
    default:
      throw new SourceError(`Fonte sem leitura periódica: ${spec.source}`, "not_found");
  }
}

export interface EventFeedResult {
  key: string;
  status: FeedStatus;
  fetched: number;
  created: number;
  missing: number;
  message?: string;
}

/** Grava o conteúdo de um feed já lido. */
export async function storeFeedContents(key: string, spec: EventFeedSpec, data: FeedContents, now: Date): Promise<{ fetched: number; created: number; missing: number }> {
  const normalized = data.events
    .map((raw) => normalizeEvent(spec.source, raw, { feedKey: key, defaultTimeZone: data.defaultTimeZone, now }))
    .filter((e): e is NormalizedEvent => e !== null);
  const refs = await upsertEvents(normalized, { ownerProfileId: data.ownerProfileId, now });
  const missing = data.pages ? await markMissing(key, { gone: data.pages.gone }, now) : data.complete ? await markMissing(key, { seen: normalized.map((e) => e.externalId) }, now) : 0;
  const fetched = data.pages ? await prisma.event.count({ where: { feedKey: key, missingSince: null, lastsUntil: { gt: now } } }) : normalized.length;
  return { fetched, created: refs.filter((r) => r.isNew).length, missing };
}

/** Uma leitura que não coube inteira numa rodada continua logo na seguinte. */
export const PARTIAL_READ_MINUTES = 15;

/** Lê um feed já reservado, grava os eventos e agenda a próxima leitura. */
export async function refreshEventFeed(key: string, now = new Date()): Promise<EventFeedResult> {
  const feed = await prisma.sourceFeed.findUnique({ where: { key } });
  const spec = eventFeedSpec(key);
  if (!feed || !spec) return { key, status: "skipped", fetched: 0, created: 0, missing: 0, message: "Agenda desconhecida." };
  try {
    const data = await fetchContents(key, spec, now);
    const stored = await storeFeedContents(key, spec, data, now);
    if (data.pages) await prisma.sourceFeed.update({ where: { key }, data: { emptyPages: data.pages.empty } });
    await recordFeedSuccess(key, { now, intervalMinutes: data.pages?.pending ? PARTIAL_READ_MINUTES : spec.intervalMinutes, itemCount: stored.fetched });
    if (data.name && data.name !== feed.label && spec.source !== "luma") await prisma.sourceFeed.update({ where: { key }, data: { label: data.name.slice(0, 120) } });
    return { key, status: "ok", ...stored };
  } catch (err) {
    const { status, message } = await recordFeedFailure(key, err, { now, intervalMinutes: spec.intervalMinutes, consecutiveErrors: feed.consecutiveErrors });
    return { key, status, fetched: 0, created: 0, missing: 0, message };
  }
}

// ───────────────────────────── OpenAgenda ─────────────────────────────

/** Último dia do mês: a consulta de "próximos 60 dias" é a mesma durante um mês inteiro. */
function endOfMonth(day: string): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export const OPENAGENDA_PREFIX = "openagenda:";

/** Consulta com o prazo arredondado e a chave dela no controle de leituras. */
export function openAgendaFeed(query: OpenAgendaQuery): { key: string; query: OpenAgendaQuery } | null {
  const rounded = { ...query, until: query.until ? endOfMonth(query.until) : null };
  const where = openAgendaWhere(rounded);
  if (!where) return null;
  return { key: `${OPENAGENDA_PREFIX}${createHash("sha256").update(where).digest("hex").slice(0, 24)}`, query: rounded };
}

/** Faz uma consulta já reservada, grava os eventos e agenda a próxima. */
export async function refreshOpenAgenda(key: string, query: OpenAgendaQuery, now = new Date()): Promise<EventFeedResult & { total: number }> {
  const intervalMinutes = EVENT_SOURCE_INFO.openagenda.intervalMinutes!;
  const feed = await prisma.sourceFeed.findUnique({ where: { key } });
  try {
    const found = await searchOpenAgenda(query, now);
    const normalized = (found?.events ?? []).map((raw) => normalizeEvent("openagenda", raw, { now })).filter((e): e is NormalizedEvent => e !== null);
    const refs = await upsertEvents(normalized, { now });
    await recordFeedSuccess(key, { now, intervalMinutes, itemCount: found?.total ?? 0 });
    return { key, status: "ok", fetched: normalized.length, created: refs.filter((r) => r.isNew).length, missing: 0, total: found?.total ?? 0 };
  } catch (err) {
    const { status, message } = await recordFeedFailure(key, err, { now, intervalMinutes, consecutiveErrors: feed?.consecutiveErrors ?? 0 });
    return { key, status, fetched: 0, created: 0, missing: 0, total: 0, message };
  }
}

const RECHECK_AFTER_MS = 20 * 3_600_000;
/** Linha de controle da conferência: com a base fora do ar, a próxima tentativa espera em vez de vir a cada rodada. */
const RECHECK_KEY = "_openagenda";
const RECHECK_INTERVAL_MINUTES = 120;

/** Confere uma vez por dia os eventos do OpenAgenda que alguém salvou (as consultas podem não os trazer mais). */
export async function recheckOpenAgenda(now = new Date()): Promise<{ checked: number; missing: number }> {
  const due = await prisma.event.findMany({
    where: { source: "openagenda", lastsUntil: { gt: now }, missingSince: null, checkedAt: { lt: new Date(now.getTime() - RECHECK_AFTER_MS) }, OR: [{ saved: { some: {} } }, { canonical: { saved: { some: {} } } }] },
    select: { id: true, externalId: true, startsAt: true },
    orderBy: { checkedAt: "asc" },
    take: 100,
  });
  if (!due.length) return { checked: 0, missing: 0 };
  await ensureFeedRows([{ key: RECHECK_KEY, source: "system", ref: null, label: "Conferência do OpenAgenda" }]);
  if (!(await claimFeedIfDue(RECHECK_KEY, now))) return { checked: 0, missing: 0 };
  let records: Awaited<ReturnType<typeof readOpenAgendaRecords>>;
  try {
    records = await readOpenAgendaRecords(due.map((e) => openAgendaUid(e.externalId)));
  } catch (err) {
    const { consecutiveErrors } = await prisma.sourceFeed.findUniqueOrThrow({ where: { key: RECHECK_KEY }, select: { consecutiveErrors: true } });
    await recordFeedFailure(RECHECK_KEY, err, { now, intervalMinutes: RECHECK_INTERVAL_MINUTES, consecutiveErrors });
    return { checked: 0, missing: 0 };
  }
  const events: NormalizedEvent[] = [];
  const gone: string[] = [];
  for (const known of due) {
    const record = records.get(openAgendaUid(known.externalId));
    const raw = record ? openAgendaKnown(record, known, now) : null;
    const event = raw ? normalizeEvent("openagenda", raw, { now }) : null;
    if (event) events.push(event);
    else gone.push(known.id);
  }
  await upsertEvents(events, { now });
  // Uma resposta vazia para tudo é mais provável de ser defeito da base do que sumiço em massa.
  const trusted = records.size > 0 || due.length === 1;
  if (gone.length && trusted) await markEventsMissing(gone, now);
  await recordFeedSuccess(RECHECK_KEY, { now, intervalMinutes: RECHECK_INTERVAL_MINUTES, itemCount: due.length });
  return { checked: due.length, missing: trusted ? gone.length : 0 };
}
