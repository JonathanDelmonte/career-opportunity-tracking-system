import "server-only";
import { prisma } from "@/lib/db";
import { randomToken, sha256Hex } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { Prisma } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { consumeUsage } from "@/modules/search/usage";
import { appointmentEntry, deadlineEntry, eventEntry, type EntryContext } from "./ical/entries";
import { writeCalendar, type IcsEntry } from "./ical/write";
import { EventError, visibleEvent } from "./saved";
import { profileTimeZone } from "./settings";

/**
 * Calendário do perfil em outros aplicativos: um endereço privado de assinatura (.ics), que o Google
 * Agenda, o Outlook e o calendário do celular leem sozinhos, e os arquivos para baixar.
 * Quem tem o endereço vê os eventos: por isso ele só aparece uma vez, e pode ser trocado ou desativado.
 */

export const CALENDAR_TOKEN_PREFIX = "farol_agenda_";
/** Aplicativos releem de poucos minutos em poucos minutos a uma vez por dia. */
const READS_PER_DAY = 1000;
const TOKENS_PER_HOUR = 10;
/** Quanto do passado continua no calendário assinado. */
const PAST_MS = 90 * 86_400_000;
const ENTRIES_MAX = 1000;

const EXPORT_SELECT = {
  id: true,
  title: true,
  description: true,
  url: true,
  registrationUrl: true,
  registrationDeadline: true,
  startsAt: true,
  endsAt: true,
  allDay: true,
  timeZone: true,
  format: true,
  venue: true,
  address: true,
  city: true,
  region: true,
  countryCode: true,
  latitude: true,
  longitude: true,
  isFree: true,
  priceMin: true,
  priceMax: true,
  priceCurrency: true,
  priceText: true,
  organizer: true,
  minAge: true,
  categories: true,
  status: true,
  missing: true,
  updatedAt: true,
} as const satisfies Prisma.EventSelect;

const SAVED_SELECT = { status: true, updatedAt: true, reminders: { select: { kind: true, lead: true, remindAt: true } } } as const satisfies Prisma.SavedEventSelect;

const context = async (profileId: string, now: Date): Promise<EntryContext> => ({ appUrl: env().APP_URL.replace(/\/$/, ""), timeZone: await profileTimeZone(profileId), now });
const sinceOf = (now: Date) => new Date(now.getTime() - PAST_MS);

/** Eventos salvos do perfil como compromissos: cada evento e, quando há, o fim das inscrições. */
async function savedEntries(profileId: string, ctx: EntryContext, since: Date): Promise<IcsEntry[]> {
  const rows = await prisma.savedEvent.findMany({
    where: { profileId, event: { lastsUntil: { gt: since } } },
    select: { ...SAVED_SELECT, event: { select: EXPORT_SELECT } },
    orderBy: { event: { startsAt: "asc" } },
    take: ENTRIES_MAX,
  });
  return rows.flatMap(({ event, ...saved }) => [eventEntry(event, saved, ctx), deadlineEntry(event, saved, ctx)].filter((e): e is IcsEntry => e !== null));
}

async function appointmentEntries(profileId: string, ctx: EntryContext, since: Date): Promise<IcsEntry[]> {
  const rows = await prisma.applicationReminder.findMany({
    where: { application: { profileId }, doneAt: null, dueAt: { gt: since } },
    select: { id: true, kind: true, title: true, dueAt: true, remindAt: true, place: true, updatedAt: true, application: { select: { id: true, title: true, company: true } } },
    orderBy: { dueAt: "asc" },
    take: ENTRIES_MAX,
  });
  return rows.map((r) => appointmentEntry(r, ctx));
}

/**
 * O que o calendário externo de um perfil mostra. `everyAlarm` traz também os lembretes que já passaram, para
 * o conteúdo só mudar quando o compromisso mudar.
 */
export async function calendarEntries(profileId: string, opts: { includeApplications: boolean; now: Date; everyAlarm?: boolean }): Promise<{ timeZone: string; entries: IcsEntry[] }> {
  const ctx = await context(profileId, opts.everyAlarm ? new Date(0) : opts.now);
  const since = sinceOf(opts.now);
  const [saved, appointments] = await Promise.all([savedEntries(profileId, ctx, since), opts.includeApplications ? appointmentEntries(profileId, ctx, since) : []]);
  return { timeZone: ctx.timeZone, entries: [...saved, ...appointments] };
}

// ───────────────────────────── Arquivos para baixar ─────────────────────────────

/** Um evento como compromisso, para o arquivo .ics e os links "Adicionar à agenda". */
export async function eventAsEntry(profileId: string, eventId: string, now = new Date()): Promise<IcsEntry> {
  const root = await visibleEvent(profileId, eventId);
  const ctx = await context(profileId, now);
  const [event, saved] = await Promise.all([
    prisma.event.findUniqueOrThrow({ where: { id: root.id }, select: EXPORT_SELECT }),
    prisma.savedEvent.findUnique({ where: { profileId_eventId: { profileId, eventId: root.id } }, select: SAVED_SELECT }),
  ]);
  return eventEntry(event, saved, ctx);
}

export interface CalendarDownload {
  name: string;
  body: string;
  count: number;
}

/** Arquivo .ics com um evento ou, sem `eventId`, com todos os salvos. */
export async function calendarFile(profileId: string, eventId: string | null, now = new Date()): Promise<CalendarDownload> {
  const ctx = await context(profileId, now);
  if (eventId) {
    const entry = await eventAsEntry(profileId, eventId, now);
    return { name: entry.title, body: writeCalendar({ name: entry.title, timeZone: ctx.timeZone, entries: [entry], now }), count: 1 };
  }
  const { label } = await prisma.profile.findUniqueOrThrow({ where: { id: profileId }, select: { label: true } });
  const entries = await savedEntries(profileId, ctx, sinceOf(now));
  const name = `Farol: eventos de ${label}`;
  return { name, body: writeCalendar({ name, timeZone: ctx.timeZone, entries, now }), count: entries.length };
}

// ───────────────────────────── Assinatura ─────────────────────────────

export const getCalendarFeed = (profileId: string) => prisma.calendarFeed.findUnique({ where: { profileId }, select: { tokenHint: true, includeApplications: true, createdAt: true, lastReadAt: true, readCount: true } });
export type CalendarFeedView = NonNullable<Awaited<ReturnType<typeof getCalendarFeed>>>;

export const calendarPath = (token: string) => `/api/v1/calendario/${token}.ics`;

/** Cria o endereço de assinatura ou troca o atual, que para de funcionar na hora. O endereço só aparece agora. */
export async function createCalendarFeed(userId: string, profileId: string, opts: { includeApplications?: boolean; meta: RequestMeta; now?: Date }): Promise<{ url: string; rotated: boolean }> {
  const now = opts.now ?? new Date();
  const recent = await prisma.auditLog.count({ where: { userId, action: "calendar.feed.create", createdAt: { gt: new Date(now.getTime() - 3_600_000) } } });
  if (recent >= TOKENS_PER_HOUR) throw new EventError("Muitos endereços gerados na última hora. Tente de novo mais tarde.");
  const token = `${CALENDAR_TOKEN_PREFIX}${randomToken(32)}`;
  const data = { tokenHash: sha256Hex(token), tokenHint: token.slice(-4), createdAt: now, lastReadAt: null, readCount: 0 };
  const existing = await prisma.calendarFeed.findUnique({ where: { profileId }, select: { id: true } });
  const include = opts.includeApplications === undefined ? {} : { includeApplications: opts.includeApplications };
  await prisma.calendarFeed.upsert({ where: { profileId }, create: { profileId, ...data, ...include }, update: { ...data, ...include } });
  await audit({ action: "calendar.feed.create", userId, profileId, entityType: "calendarFeed", entityId: profileId, metadata: { rotated: Boolean(existing) }, ...opts.meta });
  return { url: `${env().APP_URL.replace(/\/$/, "")}${calendarPath(token)}`, rotated: Boolean(existing) };
}

export async function setFeedApplications(userId: string, profileId: string, includeApplications: boolean, meta: RequestMeta): Promise<boolean> {
  const { count } = await prisma.calendarFeed.updateMany({ where: { profileId, profile: { userId } }, data: { includeApplications } });
  if (count) await audit({ action: "calendar.feed.update", userId, profileId, entityType: "calendarFeed", entityId: profileId, metadata: { includeApplications }, ...meta });
  return count > 0;
}

export async function revokeCalendarFeed(userId: string, profileId: string, meta: RequestMeta): Promise<boolean> {
  const { count } = await prisma.calendarFeed.deleteMany({ where: { profileId, profile: { userId } } });
  if (count) await audit({ action: "calendar.feed.revoke", userId, profileId, entityType: "calendarFeed", entityId: profileId, ...meta });
  return count > 0;
}

export type FeedRead = { ok: true; body: string } | { ok: false; status: 404 | 429; error: string };

/** Conteúdo do calendário para quem apresenta o endereço de assinatura. */
export async function readCalendarFeed(token: string, now = new Date()): Promise<FeedRead> {
  const unknown = { ok: false, status: 404, error: "Calendário não encontrado. O endereço foi trocado ou desativado no Farol." } as const;
  if (!token.startsWith(CALENDAR_TOKEN_PREFIX) || token.length > 200) return unknown;
  const feed = await prisma.calendarFeed.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { profile: { select: { userId: true, label: true } } } });
  if (!feed) return unknown;
  const { profileId } = feed;
  if (!(await consumeUsage({ scope: `calendar:${feed.id}`, limit: READS_PER_DAY, userId: feed.profile.userId, now }))) return { ok: false, status: 429, error: "Leituras demais hoje. O calendário volta a responder amanhã." };
  const { timeZone, entries } = await calendarEntries(profileId, { includeApplications: feed.includeApplications, now });
  await prisma.calendarFeed.update({ where: { id: feed.id }, data: { lastReadAt: now, readCount: { increment: 1 } } });
  return { ok: true, body: writeCalendar({ name: `Farol: ${feed.profile.label}`, timeZone, entries, now, refreshHours: 6 }) };
}
