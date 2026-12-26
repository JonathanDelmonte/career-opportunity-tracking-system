/**
 * Utilitários de datas. Datas "puras" (nascimento, início/fim de experiências) são guardadas
 * como DATE (meia-noite UTC); por isso lemos sempre os componentes UTC delas.
 */
import { MONTHS_SHORT } from "./locale-names";

export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

export type DateParts = { year: number; month: number; day: number };

/** Data de "hoje" no fuso informado (o aniversário vira à meia-noite local, não em UTC). */
export function todayParts(timeZone = DEFAULT_TIME_ZONE, now: Date = new Date()): DateParts {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const [y, m, d] = fmt.format(now).split("-").map(Number) as [number, number, number];
  return { year: y, month: m, day: d };
}

export function utcParts(date: Date): DateParts {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** Idade em anos completos. Nunca é armazenada: sempre calculada a partir da data de nascimento. */
export function calculateAge(birthDate: Date, today: DateParts = todayParts()): number {
  const b = utcParts(birthDate);
  let age = today.year - b.year;
  if (today.month < b.month || (today.month === b.month && today.day < b.day)) age -= 1;
  return age;
}

/**
 * Data (UTC) em que a pessoa completa `years` anos. Nascidos em 29/02 completam em 01/03 nos anos
 * não bissextos (CC, art. 132, §3º) — o estouro de dia do Date.UTC produz exatamente esse resultado.
 */
export function dateWhenAge(birthDate: Date, years: number): Date {
  const b = utcParts(birthDate);
  return new Date(Date.UTC(b.year + years, b.month - 1, b.day));
}

export function isValidDateParts(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** "2008-05-14" → Date (UTC). Retorna null para entradas vazias/ inválidas. */
export function parseDateInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidDateParts(y, mo, d) ? new Date(Date.UTC(y, mo - 1, d)) : null;
}

/** "2024-03" → 01/03/2024 (UTC). */
export function parseMonthInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [y, mo] = [Number(m[1]), Number(m[2])];
  if (mo < 1 || mo > 12) return null;
  return new Date(Date.UTC(y, mo - 1, 1));
}

export function toDateInput(date: Date | null | undefined): string {
  if (!date) return "";
  const p = utcParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function toMonthInput(date: Date | null | undefined): string {
  if (!date) return "";
  const p = utcParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}`;
}

/**
 * "mar. 2024" (pt-BR) · "Mar 2024" (en) · "März 2024" (de).
 * Usa a tabela estática de meses (mesmo resultado no servidor e no navegador).
 */
export function formatMonthYear(date: Date, locale: string): string {
  const p = utcParts(date);
  const months = MONTHS_SHORT[locale.slice(0, 2)] ?? MONTHS_SHORT.en!;
  return `${months[p.month - 1]} ${p.year}`;
}

const PRESENT: Record<string, string> = {
  pt: "presente",
  en: "Present",
  es: "actualidad",
  it: "presente",
  fr: "présent",
  de: "heute",
};

export function presentLabel(locale: string): string {
  return PRESENT[locale.slice(0, 2)] ?? PRESENT.en!;
}

/** "mar. 2024 – atual" */
export function formatPeriod(
  start: Date | null | undefined,
  end: Date | null | undefined,
  isCurrent: boolean,
  locale: string,
  style: "month" | "year" = "month",
): string {
  const fmt = (d: Date) => (style === "year" ? String(d.getUTCFullYear()) : formatMonthYear(d, locale));
  const s = start ? fmt(start) : null;
  const e = isCurrent ? presentLabel(locale) : end ? fmt(end) : null;
  if (s && e) return s === e ? s : `${s} – ${e}`;
  return s ?? e ?? "";
}

export function formatDate(date: Date, locale = "pt-BR", timeZone = "UTC"): string {
  return new Intl.DateTimeFormat(locale, { day: "2-digit", month: "short", year: "numeric", timeZone }).format(date);
}

/** Dia em que algo aconteceu, no horário de quem usa: 22h de segunda ainda é segunda, e não terça em UTC. */
export function formatDay(date: Date): string {
  return formatDate(date, "pt-BR", DEFAULT_TIME_ZONE);
}

/**
 * Último dia de um prazo. O das 23h59 em Nova York vence de madrugada aqui, no dia seguinte: escrever esse dia faria a
 * pessoa chegar tarde. Por isso, o que vence antes das 6h conta como a véspera.
 */
export function formatDeadline(date: Date): string {
  return formatDay(new Date(date.getTime() - 6 * 3_600_000));
}

export function formatDateTime(date: Date, locale = "pt-BR", timeZone = DEFAULT_TIME_ZONE): string {
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

export function formatRelative(date: Date, now: Date = new Date(), locale = "pt-BR"): string {
  const diff = (date.getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), "month");
  return rtf.format(Math.round(diff / (86400 * 365)), "year");
}
