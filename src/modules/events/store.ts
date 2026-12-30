import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { utcTimestamp } from "@/lib/sql";
import type { Prisma } from "@/generated/prisma/client";
import { announceChanges, type ChangedEvent } from "./changes";
import { detectChanges } from "./diff";
import { linkDuplicates, promoteDuplicate } from "./groups";
import { syncReminders } from "./reminders";
import type { NormalizedEvent } from "./types";

/**
 * Gravação dos eventos: uma linha por fonte e identificação. Só regrava o que mudou, registra as mudanças
 * que interessam a quem salvou e liga as cópias do mesmo evento.
 */

export interface StoredEventRef {
  id: string;
  externalId: string;
  isNew: boolean;
  changed: boolean;
}

const FACTS = {
  id: true,
  externalId: true,
  contentHash: true,
  missingSince: true,
  dedupKey: true,
  urlKey: true,
  startsAt: true,
  endsAt: true,
  allDay: true,
  timeZone: true,
  format: true,
  venue: true,
  address: true,
  city: true,
  cityKey: true,
  region: true,
  countryCode: true,
  registrationDeadline: true,
  status: true,
} as const satisfies Prisma.EventSelect;

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export interface UpsertOptions {
  /** Eventos que só um perfil vê (link, cadastro à mão, agenda .ics). */
  ownerProfileId?: string | null;
  /** Correção feita pela própria pessoa: refaz os lembretes, mas não vira aviso de mudança. */
  byOwner?: boolean;
  now?: Date;
}

/** Grava eventos de uma mesma fonte. */
export async function upsertEvents(events: NormalizedEvent[], opts: UpsertOptions = {}): Promise<StoredEventRef[]> {
  const now = opts.now ?? new Date();
  const owner = opts.ownerProfileId ?? null;
  const refs: StoredEventRef[] = [];
  const bySource = new Map<string, Map<string, NormalizedEvent>>();
  for (const e of events) {
    const group = bySource.get(e.source) ?? new Map<string, NormalizedEvent>();
    if (!group.has(e.externalId)) group.set(e.externalId, e);
    bySource.set(e.source, group);
  }

  const announcements: ChangedEvent[] = [];
  const toLink: string[] = [];
  const newDeadline: string[] = [];
  for (const [source, group] of bySource) {
    const list = [...group.values()];
    const existing = new Map<string, Prisma.EventGetPayload<{ select: typeof FACTS }>>();
    for (const part of chunks(list, 500))
      // O dono faz parte da busca: a identificação de um evento privado nunca alcança o de outro perfil.
      for (const row of await prisma.event.findMany({ where: { source, externalId: { in: part.map((e) => e.externalId) }, ownerProfileId: owner }, select: FACTS })) existing.set(row.externalId, row);

    const seen = { lastSeenAt: now, checkedAt: now, missingSince: null, checkError: null };
    const fresh = list.filter((e) => !existing.has(e.externalId));
    for (const part of chunks(fresh, 500))
      for (const row of await prisma.event.createManyAndReturn({ data: part.map((e) => ({ ...e, ownerProfileId: owner, firstSeenAt: now, ...seen })), select: { id: true, externalId: true }, skipDuplicates: true })) {
        refs.push({ ...row, isNew: true, changed: false });
        if (!owner) toLink.push(row.id);
      }

    const changed = list.filter((e) => {
      const row = existing.get(e.externalId);
      return row && (row.contentHash !== e.contentHash || row.missingSince !== null);
    });
    for (const part of chunks(changed, 25)) {
      const writes: Prisma.PrismaPromise<unknown>[] = [];
      for (const e of part) {
        const row = existing.get(e.externalId)!;
        const changes = opts.byOwner ? [] : [...(row.missingSince ? [{ kind: "back" as const, before: null, after: null }] : []), ...detectChanges(row, e, now)];
        writes.push(prisma.event.update({ where: { id: row.id }, data: { ...e, ...seen } }));
        if (changes.length) {
          writes.push(prisma.eventChange.createMany({ data: changes.map((c) => ({ eventId: row.id, ...c, detectedAt: now })) }));
          announcements.push({ eventId: row.id, changes });
        }
        if (row.registrationDeadline?.getTime() !== e.registrationDeadline?.getTime()) newDeadline.push(row.id);
        if (!owner && (row.dedupKey !== e.dedupKey || row.urlKey !== e.urlKey)) toLink.push(row.id);
        refs.push({ id: row.id, externalId: e.externalId, isNew: false, changed: true });
      }
      await prisma.$transaction(writes);
    }

    const same = list.filter((e) => {
      const row = existing.get(e.externalId);
      return row && row.contentHash === e.contentHash && row.missingSince === null;
    });
    // SQL direto para não mexer em updatedAt, que marca mudanças de conteúdo.
    for (const part of chunks(same, 500))
      await prisma.$executeRaw`UPDATE "Event" SET "lastSeenAt" = ${utcTimestamp(now)}, "checkedAt" = ${utcTimestamp(now)} WHERE "id" = ANY(${part.map((e) => existing.get(e.externalId)!.id)}::text[])`;
    for (const e of same) refs.push({ id: existing.get(e.externalId)!.id, externalId: e.externalId, isNew: false, changed: false });
  }

  if (toLink.length) await linkDuplicates(toLink);
  if (announcements.length) await announceChanges(announcements, now);
  // O prazo das inscrições que muda sozinho não vira aviso, mas os lembretes dele acompanham.
  const resync = opts.byOwner ? refs.filter((r) => r.changed).map((r) => r.id) : newDeadline;
  if (resync.length)
    for (const { id } of await prisma.savedEvent.findMany({ where: { eventId: { in: resync } }, select: { id: true } })) await syncReminders(id, { now });
  return refs;
}

/** Uma lista que encolhe demais de uma vez é defeito da fonte, não um cancelamento em massa. */
const SUSPICIOUS_MIN = 10;

/**
 * Eventos futuros que saíram da fonte ficam marcados, e quem os salvou é avisado. Num feed completo, saiu
 * quem não foi visto; numa fonte lida página a página, quem teve a página removida.
 */
export async function markMissing(feedKey: string, which: { seen: string[] } | { gone: string[] }, now = new Date()): Promise<number> {
  const listed = { feedKey, missingSince: null, lastsUntil: { gt: now } } satisfies Prisma.EventWhereInput;
  const [gone, total] = await Promise.all([
    prisma.event.findMany({ where: { ...listed, externalId: "seen" in which ? { notIn: which.seen } : { in: which.gone } }, select: { id: true } }),
    prisma.event.count({ where: listed }),
  ]);
  if (!gone.length) return 0;
  if (gone.length >= SUSPICIOUS_MIN && gone.length > total / 2) {
    logger.warn({ feed: feedKey, gone: gone.length, total }, "lista de eventos encolheu demais; ausências ignoradas");
    return 0;
  }
  await markEventsMissing(gone.map((g) => g.id), now);
  return gone.length;
}

/** Marca eventos que a fonte deixou de mostrar. */
export async function markEventsMissing(ids: string[], now = new Date()): Promise<void> {
  if (!ids.length) return;
  await prisma.$transaction([
    prisma.event.updateMany({ where: { id: { in: ids } }, data: { missingSince: now } }),
    prisma.eventChange.createMany({ data: ids.map((eventId) => ({ eventId, kind: "missing", detectedAt: now })) }),
  ]);
  // Só avisa se nenhuma outra fonte ainda mostra o evento; se mostra, ela passa a ser a referência.
  const roots = await prisma.event.findMany({ where: { id: { in: ids }, canonicalId: null, duplicates: { some: { missingSince: null } } }, select: { id: true } });
  for (const { id } of roots) await promoteDuplicate(id);
  await announceChanges(ids.map((eventId) => ({ eventId, changes: [{ kind: "missing", before: null, after: null }] })), now);
}
