import { z } from "zod";
import type { EventFormat, EventStatus } from "@/generated/prisma/enums";
import type { DateParts } from "@/lib/dates";
import { findBrazilState } from "@/lib/brazil";
import { optInt, optStr, str, strList, zOptional, zRequired, zUrl } from "@/lib/forms";
import { addDays, endOfDay, zonedParts } from "@/lib/timezone";
import { countryFromName } from "@/modules/sources/location";
import { cleanCategories, EVENT_CATEGORIES, type EventCategory } from "./categories";
import type { EventPage } from "./connectors/page";
import { writtenPrices } from "./facts";
import { EVENT_DESCRIPTION_MAX, finishEvent, normalizeEvent } from "./normalize";
import { findCity, parseCityFilter, placeLabel } from "./places";
import { priceLabel } from "./present";
import { dayIso, type EventTiming } from "./timing";
import type { EventTime, NormalizedEvent, RawEvent } from "./types";

/**
 * Formulário de um evento da pessoa: leitura, validação e a conversão nos dois sentidos. Os horários são
 * os do lugar do evento; num evento online, os da pessoa.
 */

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")
  .nullable();
const clock = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido")
  .nullable();

const DAY_MINUTES = 1440;
/** Sem o último dia, "22:00 às 02:00" termina na madrugada seguinte; "08:00 às 07:00" é engano de digitação. */
const OVERNIGHT_MAX = 14 * 60;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export const eventFormSchema = z
  .object({
    title: zRequired(240),
    url: zUrl,
    startDate: isoDay,
    endDate: isoDay,
    startTime: clock,
    endTime: clock,
    format: z.enum(["ONSITE", "ONLINE", "HYBRID"]).nullable(),
    venue: zOptional(200),
    address: zOptional(300),
    place: zOptional(120),
    free: z.enum(["yes", "no"]).nullable(),
    price: zOptional(200),
    categories: z.array(z.enum(EVENT_CATEGORIES as [EventCategory, ...EventCategory[]])),
    organizer: zOptional(200),
    registrationUrl: zUrl,
    registrationDate: isoDay,
    audience: zOptional(320),
    requirements: zOptional(320),
    minAge: z.number({ error: "Informe um número" }).int().min(1, "Idade inválida").max(99, "Idade inválida").nullable(),
    description: zOptional(EVENT_DESCRIPTION_MAX),
    status: z.enum(["SCHEDULED", "POSTPONED", "CANCELLED"]),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (!v.startDate) issue("startDate", "Informe a data do evento");
    if (v.startDate && v.endDate && v.endDate < v.startDate) issue("endDate", "O fim vem antes do início");
    if (v.endTime && !v.startTime) issue("startTime", "Informe também o horário de início");
    if (v.startTime && v.endTime && v.endTime <= v.startTime) {
      if (v.endDate && v.endDate === v.startDate) issue("endTime", "O fim vem antes do início");
      else if (!v.endDate && minutesOf(v.endTime) + DAY_MINUTES - minutesOf(v.startTime) > OVERNIGHT_MAX) issue("endTime", "O fim vem antes do início. Se termina em outro dia, informe o último dia");
    }
    if (v.registrationDate && v.startDate && v.registrationDate > (v.endDate ?? v.startDate)) issue("registrationDate", "O prazo termina depois do evento");
  });

export type EventFormInput = z.output<typeof eventFormSchema>;

/** Valores que repovoam o formulário. */
export interface EventFormValues {
  title: string;
  url: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  format: EventFormat | "";
  venue: string;
  address: string;
  place: string;
  free: "yes" | "no" | "";
  price: string;
  categories: EventCategory[];
  organizer: string;
  registrationUrl: string;
  registrationDate: string;
  audience: string;
  requirements: string;
  minAge: number | null;
  description: string;
  status: EventStatus;
}

export const EMPTY_EVENT_FORM: EventFormValues = {
  title: "",
  url: "",
  startDate: "",
  endDate: "",
  startTime: "",
  endTime: "",
  format: "",
  venue: "",
  address: "",
  place: "",
  free: "",
  price: "",
  categories: [],
  organizer: "",
  registrationUrl: "",
  registrationDate: "",
  audience: "",
  requirements: "",
  minAge: null,
  description: "",
  status: "SCHEDULED",
};

export function readEventForm(fd: FormData) {
  return {
    title: str(fd, "title"),
    url: optStr(fd, "url"),
    startDate: optStr(fd, "startDate"),
    endDate: optStr(fd, "endDate"),
    startTime: optStr(fd, "startTime"),
    endTime: optStr(fd, "endTime"),
    format: optStr(fd, "format"),
    venue: optStr(fd, "venue"),
    address: optStr(fd, "address"),
    place: optStr(fd, "place"),
    free: optStr(fd, "free"),
    price: optStr(fd, "price"),
    categories: cleanCategories(strList(fd, "categories")),
    organizer: optStr(fd, "organizer"),
    registrationUrl: optStr(fd, "registrationUrl"),
    registrationDate: optStr(fd, "registrationDate"),
    audience: optStr(fd, "audience"),
    requirements: optStr(fd, "requirements"),
    minAge: optInt(fd, "minAge"),
    description: optStr(fd, "description"),
    status: str(fd, "status") || "SCHEDULED",
  };
}

// ───────────────────────────── Do formulário para o evento ─────────────────────────────

/** "Juiz de Fora, MG", "Lisboa, Portugal", "Minas Gerais", "Portugal". */
export function parsePlaceInput(text: string | null): Pick<RawEvent, "city" | "region" | "country"> {
  const value = text?.trim();
  if (!value) return { city: null, region: null, country: null };
  if (!findCity(value)) {
    const state = findBrazilState(value.replace(/,\s*bra[sz]il$/i, ""));
    if (state) return { city: null, region: state.code, country: "BR" };
    const country = countryFromName(value);
    if (country) return { city: null, region: null, country };
  }
  const city = parseCityFilter(value);
  return { city: city?.name ?? value, region: city?.region ?? null, country: city?.country ?? null };
}

function timesOf(v: EventFormInput): { start: EventTime; end: EventTime | null } {
  const start = v.startDate!;
  if (!v.startTime) return { start: { date: start }, end: v.endDate && v.endDate > start ? { date: v.endDate } : null };
  const next = () => {
    const [year, month, day] = start.split("-").map(Number) as [number, number, number];
    return dayIso(addDays({ year, month, day }, 1));
  };
  const end = v.endTime
    ? // "22:00 às 02:00" termina no dia seguinte.
      `${v.endDate ?? (v.endTime > v.startTime ? start : next())}T${v.endTime}`
    : v.endDate && v.endDate > start
      ? `${v.endDate}T23:59`
      : null;
  return { start: { local: `${start}T${v.startTime}` }, end: end ? { local: end } : null };
}

function priceOf(v: EventFormInput): Pick<RawEvent, "isFree" | "priceText" | "priceMin" | "priceMax" | "priceCurrency"> {
  const none = { priceMin: null, priceMax: null, priceCurrency: null };
  const prices = writtenPrices(v.price).filter((p) => p.min > 0);
  if (v.free === "yes" && !prices.length) return { ...none, isFree: true, priceText: v.price };
  if (!prices.length) return { ...none, isFree: v.free === "no" ? false : null, priceText: v.price };
  const amounts = prices.map((p) => p.min);
  const from = /a partir|desde|from|m[ií]nimo/i.test(v.price ?? "");
  // "Gratuito para estudantes, R$ 50 para os demais": vai de zero ao preço mais alto.
  const min = v.free === "yes" ? 0 : Math.min(...amounts);
  return { isFree: v.free === "yes" ? null : false, priceText: v.price, priceMin: min, priceMax: from && prices.length === 1 ? null : Math.max(...amounts), priceCurrency: prices[0]!.currency };
}

type StoredEvent = Omit<NormalizedEvent, "categories" | "missing" | "source"> & { categories: string[]; missing: string[]; source: string };

/** O que a pessoa preencheu, pronto para gravar. Na edição, o que não está no formulário continua como estava. */
export function eventFromForm(
  v: EventFormInput,
  opts: { source: "link" | "manual" | "web"; externalId: string; viewerZone: string; existing?: StoredEvent | null; now?: Date },
): NormalizedEvent | null {
  const { existing } = opts;
  const samePlace = existing && (v.place ?? "") === formPlace(existing);
  const sameSpot = samePlace && (v.venue ?? "") === (existing.venue ?? "") && (v.address ?? "") === (existing.address ?? "");
  const online = v.format === "ONLINE";
  const place = samePlace ? { city: existing.city, region: existing.region, country: existing.countryCode } : parsePlaceInput(v.place);
  const keepZone = samePlace && existing.format !== "ONLINE" ? existing.timeZone : null;
  const raw: RawEvent = {
    externalId: opts.externalId,
    title: v.title,
    description: v.description,
    url: v.url,
    sourceUrl: existing?.sourceUrl ?? null,
    registrationUrl: v.registrationUrl,
    cfpUrl: existing?.cfpUrl ?? null,
    cfpEndsAt: existing?.cfpEndsAt ? { at: existing.cfpEndsAt } : null,
    ...timesOf(v),
    // Online: o horário digitado é o da pessoa, mesmo que o organizador esteja em outro país.
    timeZone: online ? opts.viewerZone : keepZone,
    format: v.format,
    venue: v.venue,
    address: v.address,
    ...place,
    latitude: sameSpot ? existing.latitude : null,
    longitude: sameSpot ? existing.longitude : null,
    ...priceOf(v),
    organizer: v.organizer,
    audience: v.audience,
    requirements: v.requirements,
    minAge: v.minAge,
    maxAge: existing?.maxAge ?? null,
    language: existing?.language ?? null,
    tags: existing?.tags ?? [],
    status: v.status,
    soldOut: existing?.soldOut ?? false,
  };
  const event = normalizeEvent(opts.source, raw, { defaultTimeZone: opts.viewerZone, categories: v.categories, asGiven: true, now: opts.now });
  if (!event || !v.registrationDate) return event;
  const [year, month, day] = v.registrationDate.split("-").map(Number) as [number, number, number];
  const zone = event.timeZone ?? opts.viewerZone;
  // O mesmo dia de antes mantém o horário que a página informava.
  const kept = existing?.registrationDeadline && localDay(existing.registrationDeadline, zone) === v.registrationDate ? existing.registrationDeadline : null;
  return finishEvent({ ...event, registrationDeadline: kept ?? endOfDay({ year, month, day }, zone) });
}

// ───────────────────────────── Do evento para o formulário ─────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");
const localDay = (date: Date, zone: string) => dayIso(zonedParts(date, zone));
const localClock = (date: Date, zone: string) => {
  const p = zonedParts(date, zone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
};

/** Texto do campo "Cidade". Vazio quando não há lugar. */
export function formPlace(e: { city: string | null; region: string | null; countryCode: string | null }): string {
  return e.city || e.region || e.countryCode ? placeLabel(e) : "";
}

function formTimes(e: EventTiming, zone: string): Pick<EventFormValues, "startDate" | "endDate" | "startTime" | "endTime"> {
  const utcDay = (d: Date) => d.toISOString().slice(0, 10);
  if (e.allDay) return { startDate: utcDay(e.startsAt), endDate: e.endsAt ? utcDay(e.endsAt) : "", startTime: "", endTime: "" };
  const startDate = localDay(e.startsAt, zone);
  const endClock = e.endsAt ? localClock(e.endsAt, zone) : "";
  const endDate = e.endsAt ? localDay(e.endsAt, zone) : "";
  return {
    startDate,
    endDate: endDate === startDate ? "" : endDate,
    startTime: localClock(e.startsAt, zone),
    endTime: endClock === "23:59" && endDate !== startDate ? "" : endClock,
  };
}

export function formFromEvent(e: StoredEvent, viewerZone: string): EventFormValues {
  const zone = e.format === "ONLINE" ? viewerZone : (e.timeZone ?? viewerZone);
  return {
    title: e.title,
    url: e.url ?? "",
    ...formTimes(e, zone),
    format: e.format ?? "",
    venue: e.venue ?? "",
    address: e.address ?? "",
    place: formPlace(e),
    free: e.isFree === true ? "yes" : e.isFree === false ? "no" : e.priceMin === 0 && e.priceMax ? "yes" : "",
    price: e.priceText ?? (e.isFree === true ? "" : (priceLabel(e) ?? "").replace(/^Pago$/, "")),
    categories: cleanCategories(e.categories),
    organizer: e.organizer ?? "",
    registrationUrl: e.registrationUrl ?? "",
    registrationDate: e.registrationDeadline ? localDay(e.registrationDeadline, zone) : "",
    audience: e.audience ?? "",
    requirements: e.requirements ?? "",
    minAge: e.minAge,
    description: e.description ?? "",
    status: e.status,
  };
}

/** Formulário com o que deu para ler de uma página que não informou a data. */
export function formFromPage(page: Pick<EventPage, "title" | "data"> | null, url: string, viewerZone: string): EventFormValues {
  if (!page) return { ...EMPTY_EVENT_FORM, url };
  const draft = normalizeEvent("link", { ...page.data, externalId: "rascunho", title: page.title, start: { date: dayIso(zonedParts(new Date(), viewerZone) as DateParts) }, url }, { defaultTimeZone: viewerZone });
  return draft ? { ...formFromEvent(draft, viewerZone), startDate: "", endDate: "", registrationDate: "" } : { ...EMPTY_EVENT_FORM, title: page.title, url };
}
