import { createHash } from "node:crypto";
import type { EventFormat, EventStatus } from "@/generated/prisma/enums";
import { DEFAULT_TIME_ZONE, isValidDateParts, utcParts, type DateParts } from "@/lib/dates";
import { endOfDay, isTimeZone, zonedTimeToUtc } from "@/lib/timezone";
import { detectLanguage } from "@/modules/sources/classify";
import { htmlToText, normalizeText, oneLine, safeUrl, stripTracking, tidyText, truncate } from "@/modules/sources/text";
import { classifyEvent, type EventCategory } from "./categories";
import { detectAudience, detectFree, detectMinAge, detectPrice, detectRequirements } from "./facts";
import { resolvePlace, timeZoneOfCountry } from "./places";
import { dayIso, eventDays, isMultiDay, lastsUntilOf, type EventTiming } from "./timing";
import type { EventSource, EventTime, MissingKey, NormalizedEvent, RawEvent } from "./types";

export { dayIso, eventDays, isMultiDay, lastsUntilOf, type EventTiming };

export const EVENT_DESCRIPTION_MAX = 4000;
const MAX_AHEAD_MS = 3 * 366 * 86_400_000;

function parseDay(value: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isValidDateParts(year, month, day) ? { year, month, day } : null;
}

type Moment = { instant: Date; dateOnly: boolean };

function resolveTime(time: EventTime | null | undefined, timeZone: string): Moment | null {
  if (!time) return null;
  if ("at" in time) return Number.isNaN(time.at.getTime()) ? null : { instant: time.at, dateOnly: false };
  if ("date" in time) {
    const day = parseDay(time.date);
    return day ? { instant: new Date(Date.UTC(day.year, day.month - 1, day.day)), dateOnly: true } : null;
  }
  const day = parseDay(time.local);
  const clock = /[T\s](\d{1,2}):(\d{2})/.exec(time.local);
  if (!day || !clock) return null;
  const [hour, minute] = [Number(clock[1]), Number(clock[2])];
  return hour > 23 || minute > 59 ? null : { instant: zonedTimeToUtc(day, hour * 60 + minute, timeZone), dateOnly: false };
}

/** Um prazo que só diz o dia vale até o fim dele. */
function resolveDeadline(time: EventTime | null | undefined, timeZone: string): Date | null {
  const moment = resolveTime(time, timeZone);
  return moment?.dateOnly ? endOfDay(utcParts(moment.instant), timeZone) : (moment?.instant ?? null);
}

// ───────────────────────────── Chaves de duplicidade ─────────────────────────────

/** "4ª", "10º", "12th", "3e". O `\b` do JavaScript não reconhece o fim de "ª", por isso a condição explícita. */
const ORDINALS = /(?<![\p{L}\d])\d{1,3}(?:st|nd|rd|th|a|o|e|eme|ème|\s?[ªº])(?![\p{L}\d])\.?/giu;
const TITLE_NOISE =
  /\b(edicao|edition|edicion|edizione|ausgabe|annual|anual|annuel|season|temporada|conference|conferencia|summit|event|evento|the|o|a|special|by|presents?|apresenta)\b/g;

/** Título comparável: sem ano, número da edição e palavras que cada fonte escreve de um jeito. */
export function eventTitleKey(title: string): string {
  const base = normalizeText(title.replace(/\b20\d{2}\b|[’']\s?\d{2}\b/g, " ").replace(ORDINALS, " ")).replace(/\+/g, " ");
  const short = base.replace(TITLE_NOISE, " ").replace(/\s+/g, " ").trim();
  // Título feito só dessas palavras ("The Summit 2027"): fica como está.
  return short.length >= 3 ? short : base;
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

export function eventDedupKey(e: { title: string; day: string; cityKey: string | null; format: EventFormat | null }): string {
  return hash(`${eventTitleKey(e.title)}|${e.day}|${e.format === "ONLINE" ? "online" : (e.cityKey ?? "?")}`);
}

/** Endereço oficial sem protocolo, "www", parâmetros e barra final, junto do dia: o mesmo site serve a várias edições. */
export function eventUrlKey(url: string | null, day: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/(index\.(html?|php))?$/i, "").replace(/^\/(en|pt|pt-br|es|fr|it|de)$/i, "");
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${path}#${day}`.slice(0, 500);
  } catch {
    return null;
  }
}

// ───────────────────────────── Completude ─────────────────────────────

export function missingFields(e: {
  title: string;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  timeZone: string | null;
  format: EventFormat | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  url: string | null;
}, flags: { tentative?: boolean; needsCheck?: boolean } = {}): MissingKey[] {
  const out: MissingKey[] = [];
  // Um congresso de vários dias não tem "um horário": a programação fica no site oficial.
  if (e.allDay && !isMultiDay(e)) out.push("time");
  if (e.format !== "ONLINE" && !e.city && !e.venue && !e.address) out.push("place");
  if (!e.url) out.push("link");
  if (flags.tentative) out.push("tentative");
  if (flags.needsCheck) out.push("check");
  return out;
}

// ───────────────────────────── Normalização ─────────────────────────────

const ONLINE_WORDS = /\b(online|on line|virtual|virtuel|virtuell|virtuale|webinar|webinars|webinaire|livestream|live stream|remote event|evento remoto|a distancia|en ligne|en linea|zoom|google meet|microsoft teams|youtube live)\b/;
const HYBRID_WORDS = /\b(hybrid|hibrido|hibrida|hybride|ibrido|semipresencial|presencial (?:e |ou )?online|online (?:e |ou )?presencial|in person and online|online and in person)\b/;
const ONSITE_WORDS = /(?<!\bnao )\b(presencial|in person|en presentiel|in presenza)\b/;

/** Formato dito com clareza no título ou no local. A descrição não decide: quase todas citam "online". */
export function guessFormat(title: string, place: string | null): EventFormat | null {
  const [t, p] = [normalizeText(title), normalizeText(place)];
  if (HYBRID_WORDS.test(t) || HYBRID_WORDS.test(p)) return "HYBRID";
  if (ONLINE_WORDS.test(p) || ONLINE_WORDS.test(t)) return "ONLINE";
  return ONSITE_WORDS.test(t) ? "ONSITE" : null;
}

/** "CANCELADO: Meetup de dados", "[Adiado] Congresso": é assim que muitas agendas avisam. */
export function statusInTitle(title: string): EventStatus | null {
  const m = /^\W*(cancelad[oa]|cancell?ed|cancelled|annul[ée]e?|annullat[oa]|abgesagt|adiad[oa]|postponed|report[ée]e?|rimandat[oa]|rinviat[oa]|aplazad[oa]|verschoben)(?!\p{L})/iu.exec(title);
  if (!m) return null;
  return /^(cancel|annul|abgesagt)/i.test(m[1]!) ? "CANCELLED" : "POSTPONED";
}

const cleanText = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const text = /<\/?[a-z][a-z0-9]*[\s>/]|&lt;\/?[a-z]/i.test(value) ? htmlToText(value) : tidyText(value);
  return text || null;
};

const inRange = (n: number | null | undefined, max: number) => (typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max ? n : null);
const price = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1_000_000 ? n : null);

function contentHashOf(e: Omit<NormalizedEvent, "contentHash">): string {
  const relevant = [
    e.title, e.description, e.url, e.sourceUrl, e.registrationUrl, e.registrationDeadline?.toISOString(), e.cfpUrl, e.cfpEndsAt?.toISOString(),
    e.startsAt.toISOString(), e.endsAt?.toISOString(), e.allDay, e.timeZone, e.format, e.venue, e.address, e.city, e.region, e.countryCode,
    e.latitude, e.longitude, e.isFree, e.priceMin, e.priceMax, e.priceCurrency, e.priceText, e.organizer, e.audience, e.requirements,
    e.minAge, e.maxAge, e.language, e.categories.join(","), e.tags.join(","), e.status, e.soldOut, e.missing.join(","),
  ];
  return hash(JSON.stringify(relevant));
}

export interface NormalizeOptions {
  feedKey?: string | null;
  /** Fuso usado quando nem o evento nem o lugar informam um. */
  defaultTimeZone?: string;
  /** Dados lidos por IA: contam como incompletos até a pessoa conferir. */
  needsCheck?: boolean;
  /** Categorias escolhidas pela pessoa: valem no lugar da classificação. */
  categories?: EventCategory[];
  /** Dados preenchidos pela pessoa: valem como vieram, e um campo vazio continua vazio. */
  asGiven?: boolean;
  now?: Date;
}

/** Texto em que a busca procura: um espaço em cada ponta, para comparar palavras inteiras. */
export function buildSearchText(e: Pick<NormalizedEvent, "title" | "description" | "venue" | "city" | "region" | "organizer" | "audience" | "tags">): string {
  const parts = [e.title, e.organizer, e.venue, e.city, e.region, e.audience, e.tags.join(" "), e.description?.slice(0, 3000)];
  return ` ${normalizeText(parts.filter(Boolean).join(" · "))} `;
}

type Derived = "lastsUntil" | "missing" | "searchText" | "dedupKey" | "urlKey" | "contentHash";

/** Calcula o que depende dos fatos do evento: até quando vale, o que falta, texto da busca e chaves. */
export function finishEvent(base: Omit<NormalizedEvent, Derived>, flags: { tentative?: boolean; needsCheck?: boolean } = {}): NormalizedEvent {
  const day = dayIso(eventDays(base).start);
  const event: Omit<NormalizedEvent, "contentHash"> = {
    ...base,
    lastsUntil: lastsUntilOf(base, base.timeZone),
    missing: missingFields(base, flags),
    searchText: buildSearchText(base),
    dedupKey: eventDedupKey({ title: base.title, day, cityKey: base.cityKey, format: base.format }),
    urlKey: eventUrlKey(base.url, day),
  };
  return { ...event, contentHash: contentHashOf(event) };
}

/** Classifica e completa um evento bruto. Sem título, data ou identificação, não há evento. */
export function normalizeEvent(source: EventSource, raw: RawEvent, opts: NormalizeOptions = {}): NormalizedEvent | null {
  const title = oneLine(raw.title, 240);
  if (!title || !raw.externalId) return null;
  const now = opts.now ?? new Date();

  const place = resolvePlace({ city: raw.city, region: raw.region, country: raw.country });
  const known = raw.timeZone && isTimeZone(raw.timeZone) ? raw.timeZone : (place.timeZone ?? timeZoneOfCountry(place.countryCode));
  const zone = known ?? opts.defaultTimeZone ?? DEFAULT_TIME_ZONE;
  // Um horário local só faz sentido no fuso em que foi lido; um instante exato não precisa de fuso.
  const timeZone = known ?? ("local" in raw.start ? zone : null);

  const start = resolveTime(raw.start, zone);
  if (!start || start.instant.getTime() > now.getTime() + MAX_AHEAD_MS || start.instant.getUTCFullYear() < 2000) return null;
  let end = resolveTime(raw.end, zone);
  // Início com hora e fim só com data (ou o contrário): fica o que o início diz.
  if (end && end.dateOnly !== start.dateOnly) end = start.dateOnly ? { instant: new Date(Date.UTC(end.instant.getUTCFullYear(), end.instant.getUTCMonth(), end.instant.getUTCDate())), dateOnly: true } : null;
  if (end && end.instant.getTime() < start.instant.getTime()) end = null;
  const timing: EventTiming = { startsAt: start.instant, endsAt: end?.instant ?? null, allDay: start.dateOnly };
  // Data final igual à inicial não acrescenta nada.
  if (timing.endsAt && timing.endsAt.getTime() === timing.startsAt.getTime()) timing.endsAt = null;

  const description = cleanText(raw.description);
  const summary = cleanText(raw.summary);
  const fullText = [summary && !description?.startsWith(summary) ? summary : null, description].filter(Boolean).join("\n\n") || null;
  const venue = oneLine(raw.venue, 200) ?? oneLine(place.venueHint, 200);
  const address = oneLine(raw.address, 300);
  const format = raw.format ?? (opts.asGiven ? null : guessFormat(title, [raw.city, venue, address].filter(Boolean).join(" ")));
  const url = raw.url ? safeUrl(stripTracking(raw.url)) : null;

  const facts = [summary, description, raw.priceText, raw.audience, raw.requirements].filter(Boolean).join("\n");
  const [min, max] = [price(raw.priceMin), price(raw.priceMax)];
  const stated = min === null && max === null ? detectPrice(raw.priceText) : null;
  const freeInText = opts.asGiven ? null : (detectFree(raw.priceText) ?? detectFree(facts));
  const isFree = raw.isFree ?? (min === 0 && (max === null || max === 0) ? true : (min ?? 0) > 0 || (max ?? 0) > 0 || (stated && stated.min > 0) ? false : freeInText);
  const tags = [...new Set((raw.tags ?? []).map((t) => oneLine(t, 60)).filter((t): t is string => Boolean(t)))].slice(0, 20);
  const organizer = oneLine(raw.organizer, 200);

  const base: Omit<NormalizedEvent, Derived> = {
    source,
    externalId: raw.externalId.slice(0, 300),
    feedKey: opts.feedKey ?? null,
    seriesKey: raw.seriesId ? `${source}:${raw.seriesId}`.slice(0, 300) : null,
    title,
    description: truncate(fullText, EVENT_DESCRIPTION_MAX),
    url,
    sourceUrl: safeUrl(raw.sourceUrl),
    registrationUrl: safeUrl(raw.registrationUrl),
    registrationDeadline: resolveDeadline(raw.registrationDeadline, zone),
    cfpUrl: safeUrl(raw.cfpUrl),
    cfpEndsAt: resolveDeadline(raw.cfpEndsAt, zone),
    ...timing,
    timeZone,
    format,
    venue: venue && place.city && normalizeText(venue) === normalizeText(place.city) ? null : venue,
    address,
    city: place.city,
    cityKey: place.cityKey,
    region: place.region,
    countryCode: place.countryCode,
    latitude: inRange(raw.latitude, 90),
    longitude: inRange(raw.longitude, 180),
    isFree,
    priceMin: min ?? (stated?.min || null),
    priceMax: max,
    priceCurrency: raw.priceCurrency?.toUpperCase().slice(0, 3) || (stated?.currency ?? null),
    priceText: oneLine(raw.priceText, 240),
    organizer,
    audience: oneLine(raw.audience, 320) ?? (opts.asGiven ? null : detectAudience(fullText)),
    requirements: oneLine(raw.requirements, 320) ?? (opts.asGiven ? null : detectRequirements(fullText)),
    minAge: inRange(raw.minAge, 99) || (opts.asGiven ? null : detectMinAge([title, facts].join("\n"))),
    maxAge: inRange(raw.maxAge, 120) || null,
    language: raw.language ?? (fullText && fullText.length > 200 ? detectLanguage(fullText) : null),
    categories: opts.categories ?? classifyEvent({ title, summary, description, organizer, tags, hints: raw.categories }),
    tags,
    status: (raw.status && raw.status !== "SCHEDULED" ? raw.status : opts.asGiven ? null : statusInTitle(title)) ?? "SCHEDULED",
    soldOut: raw.soldOut ?? false,
  };
  return finishEvent(base, { tentative: raw.tentative, needsCheck: opts.needsCheck });
}
