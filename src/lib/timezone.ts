import { utcParts, type DateParts } from "./dates";

/**
 * Horário local de um fuso qualquer, sem biblioteca: usado nos limites de envio ("das 8h às 20h")
 * e nos campos de data e hora dos lembretes. Só depende do Intl do próprio Node e do navegador.
 */

export interface ZonedParts extends DateParts {
  hour: number;
  minute: number;
  /** 1 = segunda ... 7 = domingo. */
  weekday: number;
}

export function isTimeZone(value: string): boolean {
  if (!value || value.length > 60) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    formatters.set(timeZone, f);
  }
  return f;
}

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = Object.fromEntries(formatterFor(timeZone).formatToParts(date).map((p) => [p.type, p.value]));
  const [year, month, day] = [Number(parts.year), Number(parts.month), Number(parts.day)];
  const sunday0 = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour: Number(parts.hour), minute: Number(parts.minute), weekday: sunday0 === 0 ? 7 : sunday0 };
}

/** Diferença, em ms, entre o relógio do fuso e o UTC naquele instante. */
function offsetAt(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return wall - Math.floor(date.getTime() / 60_000) * 60_000;
}

/**
 * Instante (UTC) de um horário local. Na virada do horário de verão, um horário que não existe cai no
 * equivalente logo depois, e um que se repete vale por uma das duas vezes.
 */
export function zonedTimeToUtc(day: DateParts, minutes: number, timeZone: string): Date {
  const wall = Date.UTC(day.year, day.month - 1, day.day, 0, minutes);
  const first = wall - offsetAt(new Date(wall), timeZone);
  const second = wall - offsetAt(new Date(first), timeZone);
  return new Date(second);
}

/** Até quando vale um prazo que só diz o dia: as 23h59 dele, no fuso dado. */
export const endOfDay = (day: DateParts, timeZone: string): Date => zonedTimeToUtc(day, 23 * 60 + 59, timeZone);

export function addDays(day: DateParts, days: number): DateParts {
  return utcParts(new Date(Date.UTC(day.year, day.month - 1, day.day + days)));
}

export const sameDay = (a: DateParts, b: DateParts) => a.year === b.year && a.month === b.month && a.day === b.day;

const pad = (n: number) => String(n).padStart(2, "0");

/** Valor de um campo `datetime-local` no fuso dado: "2026-12-22T14:30". */
export function toLocalInput(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Lê um campo `datetime-local` como horário do fuso dado. */
export function parseLocalInput(value: string | null | undefined, timeZone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value?.trim() ?? "");
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  return zonedTimeToUtc({ year, month, day }, hour * 60 + minute, timeZone);
}

/** "hoje às 14:00", "amanhã às 09:00" ou "3 de jan. às 14:00", no fuso dado. */
export function formatDayTime(date: Date, now: Date, timeZone: string): string {
  const [d, today] = [zonedParts(date, timeZone), zonedParts(now, timeZone)];
  const time = `${pad(d.hour)}:${pad(d.minute)}`;
  if (sameDay(d, today)) return `hoje às ${time}`;
  if (sameDay(d, addDays(today, 1))) return `amanhã às ${time}`;
  if (sameDay(d, addDays(today, -1))) return `ontem às ${time}`;
  const day = new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", ...(d.year === today.year ? {} : { year: "numeric" }), timeZone }).format(date);
  return `${day} às ${time}`;
}

/** "8h" ou "8h30" a partir de minutos desde a meia-noite. */
export function clockLabel(minutes: number): string {
  const m = minutes % 60;
  return m ? `${Math.floor(minutes / 60)}h${pad(m)}` : `${Math.floor(minutes / 60)}h`;
}

/** "08:30" ↔ minutos, para campos `time`. */
export const toTimeInput = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
export function parseTimeInput(value: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value?.trim() ?? "");
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2])];
  return h > 23 || min > 59 ? null : h * 60 + min;
}
