import type { EventFormat, EventStatus, SavedEventStatus } from "@/generated/prisma/enums";
import { zonedParts } from "@/lib/timezone";
import { truncate } from "@/modules/sources/text";
import { categoryLabel, cleanCategories } from "../categories";
import { fullPlace } from "../places";
import { missingText, priceLabel, SAVED_STATUS_LABELS } from "../present";
import { ruleLabel } from "../reminder-plan";
import { dayIso } from "../timing";
import type { IcsEntry } from "./write";

/** Como um evento do Farol vira um compromisso em outro calendário. As observações da pessoa nunca saem. */

export interface ExportableEvent {
  id: string;
  title: string;
  description: string | null;
  url: string | null;
  registrationUrl: string | null;
  registrationDeadline: Date | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  timeZone: string | null;
  format: EventFormat | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  isFree: boolean | null;
  priceMin: number | null;
  priceMax: number | null;
  priceCurrency: string | null;
  priceText: string | null;
  organizer: string | null;
  minAge: number | null;
  categories: string[];
  status: EventStatus;
  missing: string[];
  updatedAt: Date;
}

export interface SavedInfo {
  status: SavedEventStatus;
  updatedAt: Date;
  reminders: { kind: string; lead: number | null; remindAt: Date }[];
}

export interface EntryContext {
  appUrl: string;
  /** Fuso em que a pessoa lê os horários. */
  timeZone: string;
  /** Lembretes de antes disto ficam de fora. */
  now: Date;
}

export const EVENT_UID = (id: string) => `${id}@farol`;
const DEADLINE_PREFIX = "inscricao-";
const APPOINTMENT_PREFIX = "candidatura-";

/** De onde veio um compromisso, pelo identificador dele. */
export function sourceOfUid(uid: string): { kind: "event" | "appointment"; id: string } {
  const id = uid.replace(/@farol$/, "");
  if (id.startsWith(APPOINTMENT_PREFIX)) return { kind: "appointment", id: id.slice(APPOINTMENT_PREFIX.length) };
  return { kind: "event", id: id.startsWith(DEADLINE_PREFIX) ? id.slice(DEADLINE_PREFIX.length) : id };
}

const PREFIX: Record<EventStatus, string> = { SCHEDULED: "", POSTPONED: "Adiado: ", CANCELLED: "Cancelado: " };
const EXCERPT_MAX = 700;

function deadlineText(deadline: Date, timeZone: string): string {
  const p = zonedParts(deadline, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.day)}/${pad(p.month)}/${p.year} às ${pad(p.hour)}:${pad(p.minute)}`;
}

function details(e: ExportableEvent, saved: SavedInfo | null, ctx: EntryContext): string {
  const price = priceLabel(e);
  const lines = [
    e.status === "CANCELLED" ? "O evento foi cancelado." : e.status === "POSTPONED" ? "O evento foi adiado: a data pode não valer mais." : null,
    saved ? `Situação: ${SAVED_STATUS_LABELS[saved.status]}` : null,
    e.url ? `Página oficial: ${e.url}` : null,
    e.registrationUrl && e.registrationUrl !== e.url ? `Inscrições: ${e.registrationUrl}` : null,
    e.registrationDeadline ? `Inscrições até ${deadlineText(e.registrationDeadline, ctx.timeZone)}` : null,
    price ? `Preço: ${price}` : null,
    e.organizer ? `Organização: ${e.organizer}` : null,
    e.minAge ? `Idade mínima: ${e.minAge} anos` : null,
    !e.allDay && !e.endsAt ? "O horário de término não foi informado." : null,
    e.missing.length ? `Falta confirmar: ${missingText(e.missing)}.` : null,
    `No Farol: ${ctx.appUrl}/eventos/${e.id}`,
  ].filter(Boolean);
  const about = truncate(e.description, EXCERPT_MAX);
  return [lines.join("\n"), about].filter(Boolean).join("\n\n");
}

/** Marcar a inscrição também muda o compromisso, mesmo que o evento continue igual. */
const latest = (e: ExportableEvent, saved: SavedInfo | null) => (saved && saved.updatedAt > e.updatedAt ? saved.updatedAt : e.updatedAt);

/** O evento em si. Com `saved`, leva os lembretes e só ocupa a agenda de quem se inscreveu. */
export function eventEntry(e: ExportableEvent, saved: SavedInfo | null, ctx: EntryContext): IcsEntry {
  return {
    uid: EVENT_UID(e.id),
    title: `${PREFIX[e.status]}${e.title}`,
    start: e.startsAt,
    end: e.endsAt,
    allDay: e.allDay,
    status: e.status === "CANCELLED" ? "CANCELLED" : e.status === "POSTPONED" || e.missing.includes("tentative") ? "TENTATIVE" : "CONFIRMED",
    busy: !e.allDay && e.status === "SCHEDULED" && (saved?.status === "REGISTERED" || saved?.status === "ATTENDED"),
    location: e.format === "ONLINE" ? "Online" : fullPlace(e),
    latitude: e.latitude,
    longitude: e.longitude,
    url: e.url ?? e.registrationUrl,
    description: details(e, saved, ctx),
    categories: cleanCategories(e.categories).map(categoryLabel),
    updatedAt: latest(e, saved),
    alarms: alarms(saved, ctx.now, (kind) => kind !== "DEADLINE", e.title),
  };
}

function alarms(saved: SavedInfo | null, now: Date, wanted: (kind: string) => boolean, title: string): IcsEntry["alarms"] {
  return (saved?.reminders ?? []).filter((r) => wanted(r.kind) && r.remindAt > now).map((r) => ({ at: r.remindAt, text: `${title} (${ruleLabel(r).toLowerCase()})` }));
}

/** Fim das inscrições, como um dia marcado. Some para quem já se inscreveu. */
export function deadlineEntry(e: ExportableEvent, saved: SavedInfo | null, ctx: EntryContext): IcsEntry | null {
  if (!e.registrationDeadline || e.status === "CANCELLED" || saved?.status === "REGISTERED" || saved?.status === "ATTENDED") return null;
  const day = new Date(`${dayIso(zonedParts(e.registrationDeadline, ctx.timeZone))}T00:00:00Z`);
  return {
    uid: `${DEADLINE_PREFIX}${EVENT_UID(e.id)}`,
    title: `Fim das inscrições: ${e.title}`,
    start: day,
    end: null,
    allDay: true,
    status: "CONFIRMED",
    busy: false,
    location: null,
    url: e.registrationUrl ?? e.url,
    description: `Inscrições até ${deadlineText(e.registrationDeadline, ctx.timeZone)}.\n${ctx.appUrl}/eventos/${e.id}`,
    updatedAt: latest(e, saved),
    alarms: alarms(saved, ctx.now, (kind) => kind === "DEADLINE", e.title),
  };
}

export interface ExportableAppointment {
  id: string;
  kind: string;
  title: string;
  dueAt: Date;
  remindAt: Date;
  place: string | null;
  updatedAt: Date;
  application: { id: string; title: string; company: string | null };
}

/** Entrevista, tarefa ou acompanhamento de uma candidatura. */
export function appointmentEntry(r: ExportableAppointment, ctx: EntryContext): IcsEntry {
  const job = `${r.application.title}${r.application.company ? ` (${r.application.company})` : ""}`;
  const title = r.kind === "INTERVIEW" ? `Entrevista: ${job}` : r.kind === "FOLLOW_UP" ? `Acompanhar candidatura: ${job}` : `${r.title}: ${job}`;
  return {
    uid: `${APPOINTMENT_PREFIX}${EVENT_UID(r.id)}`,
    title,
    start: r.dueAt,
    end: null,
    allDay: false,
    status: "CONFIRMED",
    busy: r.kind === "INTERVIEW",
    location: r.place,
    url: null,
    description: `No Farol: ${ctx.appUrl}/candidaturas/${r.application.id}`,
    updatedAt: r.updatedAt,
    alarms: r.remindAt > ctx.now ? [{ at: r.remindAt, text: title }] : [],
  };
}
