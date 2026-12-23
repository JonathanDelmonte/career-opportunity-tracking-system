import "server-only";
import { prisma } from "@/lib/db";
import { zonedParts } from "@/lib/timezone";
import type { Prisma } from "@/generated/prisma/client";
import type { SavedEventStatus } from "@/generated/prisma/enums";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { NotFoundError } from "@/modules/profiles/access";
import { setCustomReminders, restoreDefaultReminders, syncReminders } from "./reminders";
import type { ReminderRule } from "./reminder-plan";
import { calendarPrefs, profileTimeZone } from "./settings";
import { dayIso, eventDays, type EventTiming } from "./timing";

/** O que um perfil registra sobre os eventos: salvos, situação, observações, lembretes e descartados. */

export class EventError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
    this.name = "EventError";
  }
}

/** Evento que o perfil pode ver, sempre na referência do grupo: públicos e os do próprio perfil. */
export async function visibleEvent(profileId: string, eventId: string) {
  const find = (id: string) => prisma.event.findFirst({ where: { id, OR: [{ ownerProfileId: null }, { ownerProfileId: profileId }] } });
  const event = eventId && typeof eventId === "string" ? await find(eventId) : null;
  const root = event?.canonicalId ? await find(event.canonicalId) : event;
  if (!root) throw new NotFoundError("Evento não encontrado");
  return root;
}

/** Já dá para registrar presença? Só a partir do dia do evento, no lugar dele. */
export function hasBegun(e: EventTiming & { timeZone: string | null }, viewerZone: string, now: Date): boolean {
  if (!e.allDay) return e.startsAt.getTime() <= now.getTime() + 60 * 60_000;
  const today = zonedParts(now, e.timeZone ?? viewerZone);
  return dayIso(eventDays(e).start) <= dayIso(today);
}

const SAVED_MAX = 1000;

/** Salva um evento ou muda a situação dele. */
export async function setSavedStatus(userId: string, profileId: string, eventId: string, status: SavedEventStatus, meta: RequestMeta, now = new Date()): Promise<{ savedId: string; eventId: string; created: boolean }> {
  const event = await visibleEvent(profileId, eventId);
  if (status === "ATTENDED" && !hasBegun(event, await profileTimeZone(profileId), now)) throw new EventError("O evento ainda não começou. Registre a presença no dia.");
  const existing = await prisma.savedEvent.findUnique({ where: { profileId_eventId: { profileId, eventId: event.id } } });
  if (existing?.status === status) return { savedId: existing.id, eventId: event.id, created: false };
  if (!existing && (await prisma.savedEvent.count({ where: { profileId } })) >= SAVED_MAX) throw new EventError(`Cada perfil pode ter até ${SAVED_MAX.toLocaleString("pt-BR")} eventos salvos. Remova os antigos para salvar outros.`);
  const saved = await prisma.savedEvent.upsert({
    where: { profileId_eventId: { profileId, eventId: event.id } },
    create: { profileId, eventId: event.id, status, statusChangedAt: now },
    update: { status, statusChangedAt: now },
  });
  await prisma.eventMatch.updateMany({ where: { profileId, eventId: event.id }, data: { seenAt: now, dismissedAt: null } });
  await syncReminders(saved.id, { now });
  syncCalendarsSoon(profileId);
  await audit({ action: existing ? "event.update" : "event.save", userId, profileId, entityType: "event", entityId: event.id, metadata: { status }, ...meta });
  return { savedId: saved.id, eventId: event.id, created: !existing };
}

/** Evento salvo do perfil, pelo evento. */
async function savedOf(profileId: string, eventId: string) {
  const event = await visibleEvent(profileId, eventId);
  const saved = await prisma.savedEvent.findUnique({ where: { profileId_eventId: { profileId, eventId: event.id } } });
  if (!saved) throw new NotFoundError("Este evento não está salvo no perfil");
  return saved;
}

export async function unsaveEvent(userId: string, profileId: string, eventId: string, meta: RequestMeta): Promise<void> {
  const saved = await savedOf(profileId, eventId);
  await prisma.savedEvent.delete({ where: { id: saved.id } });
  syncCalendarsSoon(profileId);
  await audit({ action: "event.unsave", userId, profileId, entityType: "event", entityId: saved.eventId, ...meta });
}

export const NOTES_MAX = 4000;

export async function setEventNotes(userId: string, profileId: string, eventId: string, notes: string | null, meta: RequestMeta): Promise<void> {
  const saved = await savedOf(profileId, eventId);
  await prisma.savedEvent.update({ where: { id: saved.id }, data: { notes: notes?.slice(0, NOTES_MAX) || null } });
  await audit({ action: "event.update", userId, profileId, entityType: "event", entityId: saved.eventId, metadata: { notes: Boolean(notes) }, ...meta });
}

/** Lembretes escolhidos para este evento; null volta aos padrões do perfil. */
export async function setEventReminders(userId: string, profileId: string, eventId: string, rules: ReminderRule[] | null, meta: RequestMeta, now = new Date()): Promise<void> {
  const saved = await savedOf(profileId, eventId);
  if (rules) await setCustomReminders(saved.id, rules, await calendarPrefs(profileId), now);
  else await restoreDefaultReminders(saved.id, now);
  syncCalendarsSoon(profileId);
  await audit({ action: "event.update", userId, profileId, entityType: "event", entityId: saved.eventId, metadata: { reminders: rules ? rules.length : "default" }, ...meta });
}

/** "Não tenho interesse": some das listas deste perfil. `false` traz de volta. */
export async function setDismissed(profileId: string, eventId: string, dismissed: boolean, now = new Date()): Promise<string> {
  const event = await visibleEvent(profileId, eventId);
  if (dismissed && (await prisma.savedEvent.count({ where: { profileId, eventId: event.id } }))) throw new EventError("Este evento está salvo. Remova-o dos salvos antes de descartar.");
  const dismissedAt = dismissed ? now : null;
  await prisma.eventMatch.upsert({
    where: { profileId_eventId: { profileId, eventId: event.id } },
    create: { profileId, eventId: event.id, seenAt: now, firstMatchedAt: now, lastMatchedAt: now, dismissedAt },
    update: { dismissedAt, seenAt: now },
  });
  return event.id;
}

export async function markEventSeen(profileId: string, eventId: string, now = new Date()): Promise<void> {
  await prisma.eventMatch.updateMany({ where: { profileId, eventId, seenAt: null }, data: { seenAt: now } });
}

/** Marca como vistos os eventos novos de uma operação (ou de todas). */
export async function markAllSeen(profileId: string, operationId: string | null, now = new Date()): Promise<number> {
  const { count } = await prisma.eventMatch.updateMany({ where: { profileId, seenAt: null, dismissedAt: null, ...(operationId ? { operationIds: { has: operationId } } : {}) }, data: { seenAt: now } });
  return count;
}

const DETAIL = {
  changes: { orderBy: { detectedAt: "desc" }, take: 30 },
  duplicates: { orderBy: { firstSeenAt: "asc" }, select: { id: true, source: true, title: true, url: true, sourceUrl: true, checkedAt: true, missingSince: true, startsAt: true, endsAt: true, allDay: true, timeZone: true, changes: { orderBy: { detectedAt: "desc" }, take: 10 } } },
} as const satisfies Prisma.EventInclude;

/** Tudo o que a página de um evento mostra. */
export async function eventDetail(profileId: string, eventId: string, now = new Date()) {
  const root = await visibleEvent(profileId, eventId);
  const [event, saved, match, otherDates] = await Promise.all([
    prisma.event.findUniqueOrThrow({ where: { id: root.id }, include: DETAIL }),
    prisma.savedEvent.findUnique({ where: { profileId_eventId: { profileId, eventId: root.id } }, include: { reminders: { orderBy: { remindAt: "asc" } } } }),
    prisma.eventMatch.findUnique({ where: { profileId_eventId: { profileId, eventId: root.id } } }),
    root.seriesKey
      ? prisma.event.findMany({
          where: { seriesKey: root.seriesKey, canonicalId: null, missingSince: null, id: { not: root.id }, lastsUntil: { gt: now }, OR: [{ ownerProfileId: null }, { ownerProfileId: profileId }] },
          select: { id: true, startsAt: true, endsAt: true, allDay: true, timeZone: true, format: true, status: true, soldOut: true, saved: { where: { profileId }, select: { id: true } } },
          orderBy: { startsAt: "asc" },
          take: 30,
        })
      : [],
  ]);
  const operations = match?.operationIds.length ? await prisma.searchOperation.findMany({ where: { id: { in: match.operationIds }, profileId }, select: { id: true, name: true } }) : [];
  return { event, saved, match, otherDates, operations };
}
export type EventDetail = Awaited<ReturnType<typeof eventDetail>>;
