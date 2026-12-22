import type { EventStatus, SavedEventStatus } from "@/generated/prisma/enums";
import { isValidDateParts, type DateParts } from "@/lib/dates";
import { daysInMonth, MONTHS_LONG, shiftMonth, WEEKDAYS } from "@/lib/date-input";
import { addDays, formatDayTime, sameDay, zonedParts } from "@/lib/timezone";
import { daysLabel, daysOf, timeLabel, zoneLabel } from "./present";
import { dayIso, type EventTiming } from "./timing";

/** Montagem do calendário: que dias aparecem em cada visão e o que acontece em cada um. Sem banco. */

export const CALENDAR_MODES = ["mes", "semana", "dia"] as const;
export type CalendarMode = (typeof CALENDAR_MODES)[number];
export const MODE_LABELS: Record<CalendarMode, string> = { mes: "Mês", semana: "Semana", dia: "Dia" };

export type CalendarItemKind = "event" | "deadline" | "interview" | "task" | "follow_up";
export const ITEM_LABELS: Record<CalendarItemKind, string> = {
  event: "Evento",
  deadline: "Fim das inscrições",
  interview: "Entrevista",
  task: "Tarefa",
  follow_up: "Acompanhar candidatura",
};

/** Algo que ocupa um ou mais dias do calendário. */
export interface CalendarItem {
  key: string;
  kind: CalendarItemKind;
  title: string;
  href: string;
  /** Primeiro instante, para ordenar e contar os minutos no dia. */
  startsAt: Date;
  /** Dias que ocupa, no fuso da pessoa. */
  days: string[];
  /** "09:30 às 14:30", no fuso da pessoa; null quando vale o dia inteiro. */
  time: string | null;
  /** O horário no lugar do evento, quando é outro: "13:30 no horário de Lisboa". */
  localTime: string | null;
  place: string | null;
  saved: SavedEventStatus | null;
  status: EventStatus | null;
}

export interface CalendarSource extends EventTiming {
  timeZone: string | null;
}

/** Dias e horários de um evento no calendário da pessoa. */
export function placeInCalendar(e: CalendarSource & { format?: string | null }, viewerZone: string): Pick<CalendarItem, "startsAt" | "days" | "time" | "localTime"> {
  const time = timeLabel({ ...e, timeZone: viewerZone }, viewerZone);
  const zone = e.format !== "ONLINE" && e.timeZone && e.timeZone !== viewerZone ? e.timeZone : null;
  const local = zone && time ? timeLabel({ ...e, timeZone: zone }, zone) : null;
  return { startsAt: e.startsAt, days: daysOf(e, viewerZone), time, localTime: local && local !== time ? `${local} no ${zoneLabel(zone!)}` : null };
}

export interface CalendarDay {
  iso: string;
  day: number;
  month: number;
  /** 0 = domingo. */
  weekday: number;
  /** Fora do mês mostrado (só completa a semana). */
  outside: boolean;
  today: boolean;
  items: CalendarDayItem[];
}
/** Um compromisso dentro de um dia: num evento de vários dias, qual deles é. */
export type CalendarDayItem = CalendarItem & { part: { index: number; total: number } | null };

export interface CalendarWindow {
  mode: CalendarMode;
  /** Dia de referência ("AAAA-MM-DD"). */
  anchor: string;
  title: string;
  previous: string;
  next: string;
  days: Omit<CalendarDay, "items">[];
}

const parts = (iso: string): DateParts | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return year >= 2000 && year <= 2100 && isValidDateParts(year, month, day) ? { year, month, day } : null;
};
const weekdayOf = (d: DateParts) => new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
const monthName = (d: DateParts) => MONTHS_LONG[d.month - 1]!;
const ordinal = (day: number) => (day === 1 ? "1º" : String(day));

function weekTitle(start: DateParts, end: DateParts): string {
  if (start.year !== end.year) return `${ordinal(start.day)} de ${monthName(start)} de ${start.year} a ${ordinal(end.day)} de ${monthName(end)} de ${end.year}`;
  if (start.month !== end.month) return `${ordinal(start.day)} de ${monthName(start)} a ${ordinal(end.day)} de ${monthName(end)} de ${end.year}`;
  return `${ordinal(start.day)} a ${end.day} de ${monthName(end)} de ${end.year}`;
}

/** "sábado, 9 de janeiro de 2027". */
export function longDay(iso: string): string {
  const d = parts(iso);
  return d ? `${WEEKDAYS[weekdayOf(d)]}, ${ordinal(d.day)} de ${monthName(d)} de ${d.year}` : iso;
}

/** "hoje às 14:00", "amanhã", "sáb, 9 de jan", "até 12 de jan": quando é um compromisso, numa lista curta. */
export function itemWhen(i: Pick<CalendarItem, "days" | "time" | "startsAt">, timeZone: string, now: Date): string {
  if (i.time && i.days.length === 1) return formatDayTime(i.startsAt, now, timeZone);
  const today = zonedParts(now, timeZone);
  const [start, end] = [parts(i.days[0]!)!, parts(i.days.at(-1)!)!];
  if (i.days[0]! < dayIso(today)) return `até ${daysLabel(end, end, today.year).replace(/^[^,]+, /, "")}`;
  if (sameDay(start, today)) return "hoje";
  return sameDay(start, addDays(today, 1)) ? "amanhã" : daysLabel(start, end, today.year);
}

export function calendarWindow(mode: CalendarMode, date: string | null, timeZone: string, now: Date): CalendarWindow {
  const p = zonedParts(now, timeZone);
  const today: DateParts = { year: p.year, month: p.month, day: p.day };
  const anchor = parts(date ?? "") ?? today;
  const describe = (d: DateParts, outside = false) => ({ iso: dayIso(d), day: d.day, month: d.month, weekday: weekdayOf(d), outside, today: sameDay(d, today) });

  if (mode === "dia") {
    return { mode, anchor: dayIso(anchor), title: longDay(dayIso(anchor)), previous: dayIso(addDays(anchor, -1)), next: dayIso(addDays(anchor, 1)), days: [describe(anchor)] };
  }
  if (mode === "semana") {
    const start = addDays(anchor, -weekdayOf(anchor));
    return {
      mode,
      anchor: dayIso(anchor),
      title: weekTitle(start, addDays(start, 6)),
      previous: dayIso(addDays(anchor, -7)),
      next: dayIso(addDays(anchor, 7)),
      days: Array.from({ length: 7 }, (_, i) => describe(addDays(start, i))),
    };
  }
  const first = { ...anchor, day: 1 };
  const start = addDays(first, -weekdayOf(first));
  const weeks = Math.ceil((weekdayOf(first) + daysInMonth(first.year, first.month)) / 7);
  const step = (by: number) => dayIso({ ...shiftMonth(first.year, first.month, by), day: 1 });
  return {
    mode,
    anchor: dayIso(anchor),
    title: `${monthName(first)} de ${first.year}`,
    previous: step(-1),
    next: step(1),
    days: Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(start, i);
      return describe(d, d.month !== first.month);
    }),
  };
}

/** Distribui os compromissos pelos dias: primeiro os de dia inteiro, depois por horário. */
export function fillCalendar(window: CalendarWindow, items: CalendarItem[]): CalendarDay[] {
  const byDay = new Map<string, CalendarDayItem[]>(window.days.map((d) => [d.iso, []]));
  for (const item of items) {
    item.days.forEach((iso, index) => byDay.get(iso)?.push({ ...item, part: item.days.length > 1 ? { index: index + 1, total: item.days.length } : null }));
  }
  const starts = (i: CalendarDayItem) => (i.time === null || (i.part && i.part.index > 1) ? 0 : 1);
  const order = (a: CalendarDayItem, b: CalendarDayItem) => starts(a) - starts(b) || a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title, "pt-BR");
  return window.days.map((d) => ({ ...d, items: byDay.get(d.iso)!.sort(order) }));
}

export function parseCalendarParams(sp: Record<string, string | string[] | undefined>): { mode: CalendarMode; date: string | null } {
  const one = (key: string) => (Array.isArray(sp[key]) ? sp[key][0] : sp[key]) ?? "";
  const mode = CALENDAR_MODES.find((m) => m === one("ver")) ?? "mes";
  return { mode, date: parts(one("data")) ? one("data") : null };
}

export const calendarHref = (mode: CalendarMode, date?: string | null) => `/eventos/calendario?ver=${mode}${date ? `&data=${date}` : ""}`;
