import "server-only";
import { prisma } from "@/lib/db";
import type { SearchOperation } from "@/generated/prisma/client";
import { notify } from "@/modules/notifications/service";
import { criteriaOfOperation, eventWhere } from "./criteria";
import { whenLabel } from "./present";
import { collapse } from "./search";
import { profileTimeZone } from "./settings";

/** Liga os eventos encontrados ao perfil de uma operação e avisa do que é novo. */

export type EventOperation = SearchOperation & { profile: { userId: string; label: string } };

const MATCH_SELECT = {
  id: true, source: true, seriesKey: true, startsAt: true, dedupKey: true, urlKey: true, cityKey: true, ownerProfileId: true,
  duplicates: { select: { source: true } },
} as const;
export interface MatchRow {
  id: string;
  source: string;
  /** Cópias do mesmo evento em outras fontes. */
  duplicates: { source: string }[];
  seriesKey: string | null;
  startsAt: Date;
  dedupKey: string;
  urlKey: string | null;
  cityKey: string | null;
  ownerProfileId: string | null;
}

export interface EventNotice {
  kind: "new_events";
  title: string;
  body: string;
  link: string;
}

export interface MatchedEvents {
  rows: MatchRow[];
  /** Quantos eventos a operação encontra hoje, com as repetições recolhidas. */
  matched: number;
  /** Eventos que o perfil ainda não tinha. */
  fresh: Set<string>;
  /** Dos novos, os que valem aviso: a segunda data de um encontro já visto não vale. */
  news: string[];
}

/** Cruza os eventos guardados com os critérios da operação e grava os que combinam. */
export async function matchOperation(op: EventOperation, opts: { sources: string[]; agendas?: string[]; timeZone: string; now: Date; onlyIds?: string[] }): Promise<MatchedEvents> {
  const { now } = opts;
  const criteria = criteriaOfOperation(op);
  const rows: MatchRow[] = await prisma.event.findMany({
    where: {
      AND: [
        eventWhere(criteria, { profileId: op.profileId, timeZone: opts.timeZone, now, sources: opts.sources, agendas: opts.agendas }),
        { status: { not: "CANCELLED" } },
        ...(opts.onlyIds ? [{ id: { in: opts.onlyIds } }] : []),
      ],
    },
    select: MATCH_SELECT,
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: 3000,
  });
  const matched = collapse(rows).length;
  if (!rows.length) return { rows, matched, fresh: new Set(), news: [] };

  const existing = new Map((await prisma.eventMatch.findMany({ where: { profileId: op.profileId, eventId: { in: rows.map((r) => r.id) } }, select: { id: true, eventId: true, operationIds: true } })).map((m) => [m.eventId, m]));
  const added = rows.filter((r) => !existing.has(r.id));
  const seriesKeys = [...new Set(added.map((r) => r.seriesKey).filter((k): k is string => k !== null))];
  const seenSeries = new Set(
    seriesKeys.length
      ? (await prisma.event.findMany({ where: { seriesKey: { in: seriesKeys }, matches: { some: { profileId: op.profileId } } }, select: { seriesKey: true }, distinct: ["seriesKey"] })).map((e) => e.seriesKey!)
      : [],
  );
  // Das várias datas de um encontro inédito, só a primeira é novidade.
  const news = new Set(collapse(added).map((r) => r.id));
  for (const r of added) if (r.seriesKey && seenSeries.has(r.seriesKey)) news.delete(r.id);
  if (added.length)
    await prisma.eventMatch.createMany({
      data: added.map((r) => ({ profileId: op.profileId, eventId: r.id, operationIds: [op.id], firstMatchedAt: now, lastMatchedAt: now, seenAt: news.has(r.id) ? null : now })),
      skipDuplicates: true,
    });
  const mine = [...existing.values()];
  const missingOp = mine.filter((m) => !m.operationIds.includes(op.id)).map((m) => m.id);
  if (missingOp.length) await prisma.eventMatch.updateMany({ where: { id: { in: missingOp } }, data: { operationIds: { push: op.id } } });
  if (mine.length) await prisma.eventMatch.updateMany({ where: { id: { in: mine.map((m) => m.id) } }, data: { lastMatchedAt: now } });
  return { rows, matched, fresh: new Set(added.map((r) => r.id)), news: [...news] };
}

/** Texto do aviso de eventos novos. */
export async function newEventsNotice(op: EventOperation, news: string[], timeZone: string, now: Date): Promise<EventNotice | null> {
  if (!news.length) return null;
  const first = await prisma.event.findMany({
    where: { id: { in: news } },
    orderBy: { startsAt: "asc" },
    take: 3,
    select: { title: true, startsAt: true, endsAt: true, allDay: true, timeZone: true, format: true },
  });
  const when = (e: (typeof first)[number]) => {
    const w = whenLabel(e, timeZone, now);
    return [w.days, w.time, w.yours].filter(Boolean).join(", ");
  };
  const list = first.map((e) => `${e.title} (${when(e)})`).join("; ");
  return {
    kind: "new_events",
    title: `${news.length} ${news.length === 1 ? "novo evento" : "novos eventos"} em “${op.name}”`,
    body: `${list}${news.length > first.length ? ` e mais ${news.length - first.length}` : ""}. Perfil ${op.profile.label}.`,
    link: `/eventos?operacao=${op.id}`,
  };
}

/** Eventos lidos depois da execução (páginas da web lidas por IA): entram na operação que as encontrou. */
export async function matchLateEvents(operationId: string, eventIds: string[], now = new Date()): Promise<number> {
  if (!eventIds.length) return 0;
  const op = await prisma.searchOperation.findFirst({ where: { id: operationId, kind: "EVENTS" }, include: { profile: { select: { userId: true, label: true } } } });
  if (!op) return 0;
  const timeZone = await profileTimeZone(op.profileId);
  const { news } = await matchOperation(op, { sources: ["web"], timeZone, now, onlyIds: eventIds });
  const notice = op.notify ? await newEventsNotice(op, news, timeZone, now) : null;
  if (notice) await notify({ userId: op.profile.userId, profileId: op.profileId, outside: op.notifyOutside, ...notice });
  return news.length;
}
