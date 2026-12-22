import type { EventFormat, EventStatus, SavedEventStatus } from "@/generated/prisma/enums";
import { addDays, sameDay, zonedParts } from "@/lib/timezone";
import type { DateParts } from "@/lib/dates";
import { dayIso, eventDays, isMultiDay, type EventTiming } from "./timing";
import type { MissingKey } from "./types";

/** Textos dos eventos na tela, nas notificações e no histórico: quando, onde, preço e situação. */

export const FORMAT_LABELS: Record<EventFormat, string> = { ONSITE: "Presencial", ONLINE: "Online", HYBRID: "Híbrido" };
export const STATUS_LABELS: Record<EventStatus, string> = { SCHEDULED: "Previsto", POSTPONED: "Adiado", CANCELLED: "Cancelado" };
export const SAVED_STATUSES = ["SAVED", "INTERESTED", "REGISTERED", "ATTENDED"] as const;
export const SAVED_STATUS_LABELS: Record<SavedEventStatus, string> = { SAVED: "Salvo", INTERESTED: "Tenho interesse", REGISTERED: "Inscrição feita", ATTENDED: "Participei" };

export const MISSING_LABELS: Record<MissingKey, string> = {
  time: "horário",
  place: "local",
  link: "página oficial",
  tentative: "confirmação da data",
  check: "conferência dos dados",
};

type Timed = EventTiming & { timeZone?: string | null };

const utcDate = (d: DateParts) => new Date(Date.UTC(d.year, d.month - 1, d.day));
const intl = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { ...options, timeZone: "UTC" });
const MONTH = intl({ month: "short" });
const WEEKDAY = intl({ weekday: "short" });
const MONTH_YEAR = intl({ month: "long", year: "numeric" });

const month = (d: DateParts) => MONTH.format(utcDate(d)).replace(".", "");
/** "sáb" */
export const weekdayLabel = (d: DateParts) => WEEKDAY.format(utcDate(d)).replace(".", "");
/** "Janeiro de 2027" */
export const monthTitle = (d: DateParts) => MONTH_YEAR.format(utcDate(d)).replace(/^./, (c) => c.toUpperCase());

/** "9 de jan" · "9 de jan de 2028" (o ano só aparece quando não é o corrente). */
function dayText(d: DateParts, year: number): string {
  return `${d.day} de ${month(d)}${d.year === year ? "" : ` de ${d.year}`}`;
}

/** "sáb, 9 de jan" · "16 a 17 de mar" · "30 de mar a 2 de abr de 2028". */
export function daysLabel(start: DateParts, end: DateParts, currentYear: number): string {
  if (sameDay(start, end)) return `${weekdayLabel(start)}, ${dayText(start, currentYear)}`;
  if (start.year === end.year && start.month === end.month) return `${start.day} a ${dayText(end, currentYear)}`;
  if (start.year === end.year) return `${start.day} de ${month(start)} a ${dayText(end, currentYear)}`;
  return `${start.day} de ${month(start)} de ${start.year} a ${end.day} de ${month(end)} de ${end.year}`;
}

const clock = (date: Date, timeZone: string) => {
  const p = zonedParts(date, timeZone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};

/** Horário no fuso dado: "09:30 às 14:30" ou só "09:30". Vazio quando a fonte só informa o dia. */
export function timeLabel(e: Timed, timeZone: string): string | null {
  if (e.allDay) return null;
  const start = clock(e.startsAt, timeZone);
  return e.endsAt && !isMultiDay({ ...e, timeZone }) ? `${start} às ${clock(e.endsAt, timeZone)}` : start;
}

export interface WhenLabel {
  /** "sáb, 9 de jan" */
  days: string;
  /** "09:30 às 14:30", no fuso do evento (ou no da pessoa, quando o evento é online). */
  time: string | null;
  /** Fuso em que `days` e `time` estão escritos. */
  timeZone: string | null;
  /** O mesmo horário no fuso da pessoa, quando é outro: "05:30 no seu horário". */
  yours: string | null;
}

/** O presencial aparece no horário do lugar, que é o que vale para chegar na hora; o online, no da pessoa. */
const shownZone = (e: Timed & { format?: EventFormat | null }, viewerZone: string) => (e.format === "ONLINE" || !e.timeZone ? viewerZone : e.timeZone);

/** Dia em que o evento começa e termina, como aparece na tela. */
export const shownDays = (e: Timed & { format?: EventFormat | null }, viewerZone: string) => eventDays({ ...e, timeZone: shownZone(e, viewerZone) }, viewerZone);

/** Data e horário de um evento. */
export function whenLabel(e: Timed & { format?: EventFormat | null }, viewerZone: string, now: Date): WhenLabel {
  const zone = shownZone(e, viewerZone);
  const { start, end } = shownDays(e, viewerZone);
  const days = daysLabel(start, end, zonedParts(now, viewerZone).year);
  const time = timeLabel(e, zone);
  if (!time || zone === viewerZone) return { days, time, timeZone: e.allDay ? null : zone, yours: null };
  const mine = clock(e.startsAt, viewerZone);
  const myDay = eventDays({ ...e, timeZone: viewerZone }, viewerZone).start;
  // Salvador e São Paulo têm fusos de nomes diferentes e o mesmo relógio: não há o que avisar.
  if (mine === clock(e.startsAt, zone) && sameDay(myDay, start)) return { days, time, timeZone: viewerZone, yours: null };
  return { days, time, timeZone: zone, yours: `${mine}${sameDay(myDay, start) ? "" : ` de ${dayText(myDay, zonedParts(now, viewerZone).year)}`} no seu horário` };
}

/** Uma linha só, para notificações e histórico: "sáb, 9 de jan, 09:30 às 14:30". */
export function whenText(e: Timed & { format?: EventFormat | null }, viewerZone: string, now: Date): string {
  const w = whenLabel(e, viewerZone, now);
  return [w.days, w.time].filter(Boolean).join(", ") + (w.yours ? ` (${w.yours})` : "");
}

/** Nome de um fuso para quem lê: "horário de Lisboa". */
export function zoneLabel(timeZone: string): string {
  if (timeZone === "America/Sao_Paulo") return "horário de Brasília";
  if (timeZone === "UTC") return "UTC";
  if (timeZone === "America/Bahia") return "horário da Bahia";
  return `horário de ${ZONE_CITIES[timeZone] ?? timeZone.split("/").pop()!.replace(/_/g, " ")}`;
}
const ZONE_CITIES: Record<string, string> = {
  "Europe/Lisbon": "Lisboa",
  "Europe/London": "Londres",
  "Europe/Rome": "Roma",
  "Europe/Madrid": "Madri",
  "Europe/Berlin": "Berlim",
  "Europe/Zurich": "Zurique",
  "Europe/Vienna": "Viena",
  "Europe/Brussels": "Bruxelas",
  "Europe/Amsterdam": "Amsterdã",
  "Europe/Copenhagen": "Copenhague",
  "Europe/Stockholm": "Estocolmo",
  "Europe/Warsaw": "Varsóvia",
  "Europe/Prague": "Praga",
  "Europe/Athens": "Atenas",
  "Europe/Bucharest": "Bucareste",
  "Europe/Budapest": "Budapeste",
  "Europe/Helsinki": "Helsinque",
  "America/New_York": "Nova York",
  "America/Mexico_City": "Cidade do México",
  "America/Argentina/Buenos_Aires": "Buenos Aires",
  "America/Bogota": "Bogotá",
  "America/Cuiaba": "Cuiabá",
  "America/Belem": "Belém",
  "America/Maceio": "Maceió",
  "America/Araguaina": "Palmas",
  "America/Noronha": "Fernando de Noronha",
  "Asia/Tokyo": "Tóquio",
  "Asia/Singapore": "Singapura",
  "Asia/Seoul": "Seul",
};

/** "Hoje", "Amanhã", "Em 5 dias", "Em andamento", "Já aconteceu". */
export function countdown(e: Timed & { lastsUntil: Date }, viewerZone: string, now: Date): string {
  if (e.lastsUntil.getTime() <= now.getTime()) return "Já aconteceu";
  const { start } = eventDays({ ...e, timeZone: viewerZone }, viewerZone);
  const today = zonedParts(now, viewerZone);
  const days = Math.round((utcDate(start).getTime() - utcDate(today).getTime()) / 86_400_000);
  if (days < 0) return "Em andamento";
  if (days === 0) return !e.allDay && e.startsAt.getTime() <= now.getTime() ? "Em andamento" : "Hoje";
  return days === 1 ? "Amanhã" : `Em ${days} dias`;
}

const money = (value: number, currency: string | null) => {
  if (!currency || !/^[A-Z]{3}$/.test(currency)) return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
  } catch {
    return `${value} ${currency}`;
  }
};

interface Priced {
  isFree: boolean | null;
  priceMin: number | null;
  priceMax: number | null;
  priceCurrency: string | null;
  priceText: string | null;
}

/** Preço em poucas palavras; null quando a fonte não informa. */
export function priceLabel(e: Priced): string | null {
  if (e.isFree === true) return "Gratuito";
  const [min, max] = [e.priceMin, e.priceMax];
  if (max !== null && max > 0 && min !== null && min < max) return min === 0 ? `Gratuito a ${money(max, e.priceCurrency)}` : `${money(min, e.priceCurrency)} a ${money(max, e.priceCurrency)}`;
  const one = max ?? min;
  if (one !== null && one > 0) return max === null ? `A partir de ${money(one, e.priceCurrency)}` : money(one, e.priceCurrency);
  if (e.isFree === false) return "Pago";
  return null;
}

/** Evento com tudo o que é preciso para ir: data, horário, lugar e página oficial. */
export function isConfirmed(e: { missing: readonly string[]; status: EventStatus; missingSince: Date | null }): boolean {
  return e.missing.length === 0 && e.status === "SCHEDULED" && e.missingSince === null;
}

/** "Falta: horário e local." */
export function missingText(missing: readonly string[]): string {
  const parts = missing.map((m) => MISSING_LABELS[m as MissingKey]).filter(Boolean);
  if (parts.length === 0) return "";
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}

/** Todos os dias que um evento ocupa, para o calendário. */
export function daysOf(e: Timed, viewerZone: string, max = 62): string[] {
  const { start, end } = eventDays({ ...e, timeZone: viewerZone }, viewerZone);
  const out: string[] = [];
  for (let d = start, i = 0; i < max; i++, d = addDays(d, 1)) {
    out.push(dayIso(d));
    if (sameDay(d, end)) break;
  }
  return out;
}
