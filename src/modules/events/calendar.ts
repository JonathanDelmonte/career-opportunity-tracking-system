import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { zonedParts } from "@/lib/timezone";
import { calendarWindow, fillCalendar, itemWhen, placeInCalendar, type CalendarDay, type CalendarItem, type CalendarMode, type CalendarWindow } from "./calendar-view";
import { placeLabel } from "./places";
import { profileTimeZone } from "./settings";
import { dayIso } from "./timing";

/** O que entra no calendário de um perfil: eventos salvos, fins de inscrição e compromissos das candidaturas. */

const EVENT = {
  id: true,
  title: true,
  startsAt: true,
  endsAt: true,
  allDay: true,
  timeZone: true,
  format: true,
  venue: true,
  city: true,
  region: true,
  countryCode: true,
  status: true,
  registrationDeadline: true,
} as const satisfies Prisma.EventSelect;

const REMINDER_KIND = { INTERVIEW: "interview", FOLLOW_UP: "follow_up", TASK: "task" } as const;
const DAY_MS = 86_400_000;

/** Tudo o que toca o intervalo, com folga de um dia em cada ponta por causa dos fusos. */
async function itemsBetween(profileId: string, from: Date, until: Date, timeZone: string, take = 1000): Promise<CalendarItem[]> {
  const [start, end] = [new Date(from.getTime() - DAY_MS), new Date(until.getTime() + DAY_MS)];
  const inside = { gte: start, lt: end };
  const [saved, reminders] = await Promise.all([
    prisma.savedEvent.findMany({
      where: { profileId, event: { OR: [{ startsAt: { lt: end }, lastsUntil: { gt: start } }, { registrationDeadline: inside }] } },
      select: { status: true, event: { select: EVENT } },
      orderBy: { event: { startsAt: "asc" } },
      take,
    }),
    prisma.applicationReminder.findMany({
      where: { application: { profileId }, doneAt: null, dueAt: inside },
      select: { id: true, kind: true, title: true, dueAt: true, place: true, application: { select: { id: true, title: true, company: true } } },
      orderBy: { dueAt: "asc" },
      take,
    }),
  ]);
  const items: CalendarItem[] = [];
  for (const { event, status } of saved) {
    const place = event.format === "ONLINE" ? "Online" : [event.venue, event.city || event.countryCode ? placeLabel(event) : null].filter(Boolean).join(", ") || null;
    const base = { title: event.title, href: `/eventos/${event.id}`, saved: status, status: event.status };
    items.push({ ...base, key: event.id, kind: "event", place, ...placeInCalendar(event, timeZone) });
    // Quem já se inscreveu não precisa mais do prazo.
    if (event.registrationDeadline && event.status !== "CANCELLED" && (status === "SAVED" || status === "INTERESTED"))
      items.push({ ...base, key: `${event.id}:prazo`, kind: "deadline", place: null, ...placeInCalendar({ startsAt: event.registrationDeadline, endsAt: null, allDay: false, timeZone }, timeZone) });
  }
  for (const r of reminders)
    items.push({
      key: r.id,
      kind: REMINDER_KIND[r.kind as keyof typeof REMINDER_KIND] ?? "task",
      title: r.kind === "TASK" ? r.title : `${r.application.title}${r.application.company ? `, ${r.application.company}` : ""}`,
      href: `/candidaturas/${r.application.id}`,
      place: r.place,
      saved: null,
      status: null,
      ...placeInCalendar({ startsAt: r.dueAt, endsAt: null, allDay: false, timeZone }, timeZone),
    });
  return items;
}

export interface CalendarPage {
  window: CalendarWindow;
  days: CalendarDay[];
  timeZone: string;
  /** Há algum evento salvo, em qualquer data? */
  hasSaved: boolean;
}

export async function calendarPage(profileId: string, mode: CalendarMode, date: string | null, now = new Date()): Promise<CalendarPage> {
  const timeZone = await profileTimeZone(profileId);
  const window = calendarWindow(mode, date, timeZone, now);
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const [items, count] = await Promise.all([
    itemsBetween(profileId, day(window.days[0]!.iso), new Date(day(window.days.at(-1)!.iso).getTime() + DAY_MS), timeZone),
    prisma.savedEvent.count({ where: { profileId } }),
  ]);
  return { window, days: fillCalendar(window, items), timeZone, hasSaved: count > 0 };
}

/** Próximos compromissos do perfil, para o painel e a lista ao lado do calendário. */
export async function upcomingItems(profileId: string, opts: { now?: Date; take?: number; days?: number } = {}): Promise<{ items: CalendarItem[]; timeZone: string }> {
  const now = opts.now ?? new Date();
  const timeZone = await profileTimeZone(profileId);
  const today = dayIso(zonedParts(now, timeZone));
  const items = (await itemsBetween(profileId, now, new Date(now.getTime() + (opts.days ?? 60) * DAY_MS), timeZone))
    .filter((i) => i.status !== "CANCELLED" && i.days.at(-1)! >= today && (i.time === null || i.days.length > 1 || i.startsAt.getTime() > now.getTime() - 3 * 3_600_000))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  return { items: items.slice(0, opts.take ?? 5), timeZone };
}

export interface EventsOverview {
  /** Eventos por vir que as operações do perfil encontraram. */
  found: number;
  unseen: number;
  /** Eventos salvos que ainda vão acontecer. */
  saved: number;
  next: { title: string; when: string } | null;
}

/** Números de eventos do perfil, para o painel. */
export async function eventsOverview(profileId: string, now = new Date()): Promise<EventsOverview> {
  const timeZone = await profileTimeZone(profileId);
  const ahead = { lastsUntil: { gt: now }, status: { not: "CANCELLED" } } as const satisfies Prisma.EventWhereInput;
  const matched = { profileId, dismissedAt: null, operationIds: { isEmpty: false }, event: { ...ahead, canonicalId: null, missingSince: null } } satisfies Prisma.EventMatchWhereInput;
  const [found, unseen, saved, next] = await Promise.all([
    prisma.eventMatch.count({ where: matched }),
    prisma.eventMatch.count({ where: { ...matched, seenAt: null } }),
    prisma.savedEvent.count({ where: { profileId, event: ahead } }),
    prisma.savedEvent.findFirst({ where: { profileId, event: ahead }, orderBy: { event: { startsAt: "asc" } }, select: { event: { select: EVENT } } }),
  ]);
  return { found, unseen, saved, next: next ? { title: next.event.title, when: itemWhen(placeInCalendar(next.event, timeZone), timeZone, now) } : null };
}
