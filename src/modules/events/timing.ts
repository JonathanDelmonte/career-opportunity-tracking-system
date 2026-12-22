import { DEFAULT_TIME_ZONE, type DateParts } from "@/lib/dates";
import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";

/** Datas de um evento: até quando ele vale e que dias ocupa. Sem dependências do servidor. */

/** Sem horário de término, o evento conta como em andamento por três horas depois do início. */
const DEFAULT_DURATION_MS = 3 * 3_600_000;

const pad = (n: number) => String(n).padStart(2, "0");
export const dayIso = (d: DateParts) => `${d.year}-${pad(d.month)}-${pad(d.day)}`;

export interface EventTiming {
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
}

/** Instante em que o evento deixa de ser futuro. Sem fuso, a data vale até acabar em todo o mundo. */
export function lastsUntilOf(e: EventTiming, timeZone: string | null): Date {
  if (!e.allDay) return e.endsAt ?? new Date(e.startsAt.getTime() + DEFAULT_DURATION_MS);
  const last = e.endsAt ?? e.startsAt;
  const next = addDays({ year: last.getUTCFullYear(), month: last.getUTCMonth() + 1, day: last.getUTCDate() }, 1);
  return timeZone ? zonedTimeToUtc(next, 0, timeZone) : new Date(Date.UTC(next.year, next.month - 1, next.day, 12));
}

/** Dia local do início e do fim: no fuso do evento para os que têm hora; a própria data para os demais. */
export function eventDays(e: EventTiming & { timeZone?: string | null }, fallback = DEFAULT_TIME_ZONE): { start: DateParts; end: DateParts } {
  if (e.allDay) {
    const utc = (d: Date): DateParts => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
    return { start: utc(e.startsAt), end: utc(e.endsAt ?? e.startsAt) };
  }
  const tz = e.timeZone ?? fallback;
  const start = zonedParts(e.startsAt, tz);
  // Quem termina à meia-noite em ponto termina no dia anterior.
  const end = e.endsAt ? zonedParts(new Date(Math.max(e.startsAt.getTime(), e.endsAt.getTime() - 60_000)), tz) : start;
  return { start: { year: start.year, month: start.month, day: start.day }, end: { year: end.year, month: end.month, day: end.day } };
}

export const isMultiDay = (e: EventTiming & { timeZone?: string | null }) => {
  const d = eventDays(e);
  return dayIso(d.start) !== dayIso(d.end);
};
