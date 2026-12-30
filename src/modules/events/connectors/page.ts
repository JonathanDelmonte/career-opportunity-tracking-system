import { findBrazilState } from "@/lib/brazil";
import { isObj, jsonLdBlocks, list, metaContent, pageTitle, text, typesOf, walk, type Json, type Obj } from "@/lib/jsonld";
import { isValidDateParts } from "@/lib/dates";
import { htmlToText, normalizeText, oneLine, safeUrl } from "@/modules/sources/text";
import { parseAmount } from "../facts";
import { findCity } from "../places";
import type { EventTime, RawEvent } from "../types";
import { parseSebraeEvent } from "./sebrae";
import { pagePath } from "./shared";

/**
 * Leitura da página de um evento cujo link a pessoa colou: dados estruturados (schema.org/Event), que as
 * plataformas publicam para os buscadores; na Sympla e nas lojas do Sebrae, que não os publicam, os dados
 * que a própria página traz em campos. Sem nenhum dos dois, sobra o título, e a pessoa completa o resto.
 */

export interface EventPage {
  from: "jsonld" | "embedded" | "meta";
  title: string;
  start: EventTime | null;
  data: Omit<RawEvent, "externalId" | "title" | "start">;
  /** Quantos eventos a página descreve. */
  found: number;
}

/**
 * Plataformas cujos termos não permitem reproduzir o conteúdo ou a leitura automática: a página é aberta
 * uma vez, quando a pessoa cola o link; ficam só os fatos (nome, data, lugar, preço), sem a descrição,
 * e não há conferência diária.
 */
const FACTS_ONLY: { pattern: RegExp; name: string }[] = [
  { pattern: /(^|\.)even3\.com(\.br)?$/, name: "Even3" },
  { pattern: /(^|\.)doity\.com\.br$/, name: "Doity" },
  { pattern: /(^|\.)eventbrite\.[a-z.]+$/, name: "Eventbrite" },
  { pattern: /(^|\.)sympla\.com(\.br)?$/, name: "Sympla" },
  { pattern: /(^|\.)(luma\.com|lu\.ma)$/, name: "Luma" },
  { pattern: /(^|\.)meetup\.com$/, name: "Meetup" },
];

export function factsOnlySite(host: string): string | null {
  const h = host.toLowerCase();
  return FACTS_ONLY.find((s) => s.pattern.test(h))?.name ?? null;
}

// ───────────────────────────── Datas ─────────────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Lê as datas como as plataformas as escrevem, inclusive com erro de formato:
 * "2027-01-09T09:30:00.000-03:00", "2026-04-15 08:00:00", "2027-09-22-0310:00" (fuso antes da hora) e
 * "2027-01-01T :00.000-03:00" (sem a hora).
 */
export function parseEventTime(value: string | null | undefined): EventTime | null {
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(value ?? "");
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!isValidDateParts(year, month, day)) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  const rest = m[4]!.trim();
  const swapped = /^([+-]\d{2})(\d{2}):(\d{2})$/.exec(rest);
  const usual = /^T?\s*(\d{1,2}):(\d{2})/.exec(rest);
  const [hour, minute] = swapped ? [Number(swapped[2]), Number(swapped[3])] : usual ? [Number(usual[1]), Number(usual[2])] : [NaN, NaN];
  if (!Number.isFinite(hour) || hour > 23 || minute > 59) return { date };
  const zone = swapped ? `${swapped[1]}:00` : /(Z|[+-]\d{2}:?\d{2})$/i.exec(rest.slice(usual?.[0].length ?? 0))?.[1];
  const local = `${date}T${pad(hour)}:${pad(minute)}`;
  if (!zone) return { local };
  const offset = /^z$/i.test(zone) ? "Z" : zone.includes(":") ? zone : `${zone.slice(0, 3)}:${zone.slice(3)}`;
  const at = new Date(`${local}:00${offset}`);
  return Number.isNaN(at.getTime()) ? { local } : { at };
}

/** Meia-noite a meia-noite (ou 23:59) quer dizer que a página só informa o dia. */
function dropMidnight(rawStart: string | null, rawEnd: string | null, start: EventTime | null, end: EventTime | null): [EventTime | null, EventTime | null] {
  const clock = (raw: string | null) => /T\s*(\d{2}:\d{2})|\s(\d{2}:\d{2})/.exec(raw ?? "")?.slice(1).find(Boolean) ?? null;
  if (!start || "date" in start || clock(rawStart) !== "00:00") return [start, end];
  const endClock = clock(rawEnd);
  if (endClock && endClock !== "00:00" && endClock !== "23:59") return [start, end];
  return [{ date: rawStart!.trim().slice(0, 10) }, rawEnd ? { date: rawEnd.trim().slice(0, 10) } : null];
}

// ───────────────────────────── schema.org/Event ─────────────────────────────

const EVENT_TYPE = /^(?:[A-Za-z]*Event|Hackathon|Festival|CourseInstance|EventSeries)$/;
const PLACEHOLDER = /^[.\s…-]*$/;
const clean = (v: Json | undefined, max = 200) => {
  const s = oneLine(text(v), max);
  return s && !PLACEHOLDER.test(s) ? s : null;
};

interface PlaceData {
  venue: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** "R. Itapura, 239 - Vila Gomes Cardim, São Paulo - SP, 03310-000" → São Paulo/SP. */
export function brazilCityInAddress(address: string | null): { city: string; region: string } | null {
  for (const m of (address ?? "").matchAll(/(?:^|[,\-–/]\s*)([\p{L}'’ ]{3,40}?)\s*[-–/,]\s*([A-Z]{2})(?=\s*(?:,|$|\d|-|–))/gu)) {
    const city = findCity(m[1]!, { country: "BR", region: m[2]! });
    if (city && city.region === m[2]) return { city: city.name, region: m[2]! };
  }
  return null;
}

function placeOf(node: Json): PlaceData | null {
  if (typeof node === "string") return PLACEHOLDER.test(node) || /^https?:/i.test(node) ? null : { venue: oneLine(node, 200), address: null, city: null, region: null, country: null, latitude: null, longitude: null };
  if (!isObj(node) || typesOf(node).includes("VirtualLocation")) return null;
  const address = isObj(node.address) ? node.address : null;
  const street = address ? clean(address.streetAddress, 300) : clean(node.address, 300);
  const geo = isObj(node.geo) ? node.geo : node;
  const num = (v: Json | undefined) => {
    const n = Number(text(v));
    return text(v) !== null && Number.isFinite(n) && n !== 0 ? n : null;
  };
  let [city, region, country] = [address ? clean(address.addressLocality) : null, address ? clean(address.addressRegion) : null, address ? clean(address.addressCountry) : null];
  // Alguns sites põem o bairro no lugar da cidade; o endereço completo tem "Cidade - UF".
  if ((country === null || /^(br|bra|brasil|brazil)$/i.test(country)) && (!city || !findCity(city, { country: "BR", region }))) {
    const inStreet = brazilCityInAddress(street);
    if (inStreet) [city, region, country] = [inStreet.city, inStreet.region, "BR"];
  }
  return { venue: clean(node.name), address: street, city, region, country, latitude: num(geo.latitude), longitude: num(geo.longitude) };
}

function offersOf(o: Obj): Pick<RawEvent, "priceMin" | "priceMax" | "priceCurrency" | "soldOut" | "registrationUrl"> & { deadline: EventTime | null } {
  const offers = list(o.offers).filter(isObj).flatMap((x) => (list(x.offers).some(isObj) ? list(x.offers).filter(isObj) : [x]));
  const prices = offers.flatMap((x) => [x.lowPrice, x.highPrice, x.price].map((p) => parseAmount(text(p)))).filter((n): n is number => n !== null);
  const availability = offers.map((x) => text(x.availability) ?? "").filter(Boolean);
  const closes = offers.map((x) => text(x.availabilityEnds) ?? text(x.validThrough)).filter((v): v is string => Boolean(v)).sort();
  return {
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    priceCurrency: offers.map((x) => text(x.priceCurrency)).find(Boolean) ?? null,
    soldOut: availability.length > 0 && availability.every((a) => /SoldOut$/i.test(a)),
    registrationUrl: offers.map((x) => safeUrl(text(x.url))).find(Boolean) ?? null,
    deadline: closes.length ? parseEventTime(closes[closes.length - 1]) : null,
  };
}

/** "18-", "18+", "7-9" */
function ageRange(value: string | null): { min: number | null; max: number | null } {
  const m = /^\s*(\d{1,2})\s*(?:\+|-\s*(\d{1,2})?)?\s*$/.exec(value ?? "");
  return { min: m ? Number(m[1]) || null : null, max: m?.[2] ? Number(m[2]) : null };
}

const instantOf = (t: EventTime | null): number | null => (!t ? null : "at" in t ? t.at.getTime() : new Date("date" in t ? `${t.date}T00:00:00Z` : `${t.local}:00Z`).getTime());

function fromJsonLd(o: Obj, factsOnly: boolean): Omit<EventPage, "found"> | null {
  const title = clean(o.name, 240) ?? clean(o.headline, 240);
  if (!title) return null;
  const [rawStart, rawEnd] = [text(o.startDate), text(o.endDate)];
  const [start, end] = dropMidnight(rawStart, rawEnd, parseEventTime(rawStart), parseEventTime(rawEnd));

  const locations = list(o.location);
  const place = locations.map(placeOf).find((p) => p !== null) ?? null;
  const virtual = locations.some((l) => isObj(l) && typesOf(l).includes("VirtualLocation"));
  const mode = text(o.eventAttendanceMode) ?? "";
  const status = list(o.eventStatus).map((s) => text(s) ?? "").join(" ");
  const online = /Online/i.test(mode) || /MovedOnline/i.test(status) || (virtual && !place);
  const format = /Mixed/i.test(mode) || (virtual && place) ? "HYBRID" : online ? "ONLINE" : /Offline/i.test(mode) || place?.city || place?.address ? "ONSITE" : null;

  const { deadline, ...offers } = offersOf(o);
  // Muitas plataformas repetem o fim do evento como fim das vendas: só vale um prazo que acaba antes. Sem a hora, valem os dias escritos na página.
  const early = deadline && start ? ("date" in deadline ? deadline.date < rawStart!.trim().slice(0, 10) : instantOf(deadline)! < instantOf(start)!) : false;

  const organizers = [...new Set(list(o.organizer).map((x) => clean(x, 120)).filter((x): x is string => x !== null))];
  const audience = list(o.audience).map((a) => (isObj(a) ? (clean(a.audienceType) ?? clean(a.name)) : clean(a))).filter(Boolean).join(", ");
  const age = ageRange(text(o.typicalAgeRange));
  const language = text(o.inLanguage)?.slice(0, 2).toLowerCase();
  const free = o.isAccessibleForFree;
  const rawDescription = typeof o.description === "string" ? htmlToText(o.description) : "";

  return {
    from: "jsonld",
    title,
    start,
    data: {
      description: factsOnly ? null : rawDescription || null,
      url: safeUrl(text(o.url)),
      ...offers,
      registrationDeadline: early ? deadline : null,
      end,
      format,
      ...(format === "ONLINE" ? {} : { venue: place?.venue, address: place?.address, city: place?.city, region: place?.region, latitude: place?.latitude, longitude: place?.longitude }),
      country: place?.country ?? null,
      isFree: free === true || free === "true" || /\/True$/i.test(String(free)) ? true : null,
      organizer: organizers.slice(0, 3).join(", ") || null,
      audience: audience || null,
      minAge: age.min,
      maxAge: age.max,
      language: language && /^[a-z]{2}$/.test(language) ? language : null,
      status: /Cancelled|Canceled/i.test(status) ? "CANCELLED" : /Postponed/i.test(status) ? "POSTPONED" : "SCHEDULED",
    },
  };
}

// ───────────────────────────── Dados embutidos da Sympla ─────────────────────────────

function findEmbedded(node: Json, depth = 0): Obj | null {
  if (depth > 12 || node === null || typeof node !== "object") return null;
  if (isObj(node) && typeof node.startDate === "string" && typeof node.name === "string" && isObj(node.eventsAddress ?? undefined)) return node;
  for (const child of Array.isArray(node) ? node : Object.values(node)) {
    const hit = findEmbedded(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function fromSympla(html: string): Omit<EventPage, "found"> | null {
  const body = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!body || body.length > 3_000_000) return null;
  let event: Obj | null = null;
  try {
    event = findEmbedded(JSON.parse(body) as Json);
  } catch {
    return null;
  }
  const title = event ? clean(event.name, 240) : null;
  if (!event || !title) return null;
  const place = isObj(event.eventsAddress) ? event.eventsAddress : {};
  const geo = isObj(place.geolocation) ? place.geolocation : {};
  const city = clean(place.city);
  const online = !city && isObj(event.onlineInfo);
  const street = [clean(place.address), clean(place.addressNum)].filter(Boolean).join(", ");
  const [start, end] = dropMidnight(text(event.startDate), text(event.endDate), parseEventTime(text(event.startDate)), parseEventTime(text(event.endDate)));
  return {
    from: "embedded",
    title,
    start,
    data: {
      end,
      format: online ? "ONLINE" : city ? "ONSITE" : null,
      venue: clean(place.name),
      address: [street, clean(place.neighborhood), [city, clean(place.state)].filter(Boolean).join(" - ")].filter(Boolean).join(", ") || null,
      city,
      region: clean(place.state),
      country: city ? "BR" : null,
      latitude: typeof geo.latitude === "number" ? geo.latitude : null,
      longitude: typeof geo.longitude === "number" ? geo.longitude : null,
      organizer: isObj(event.eventsHost) ? clean(event.eventsHost.name) : null,
      language: "pt",
      status: event.cancelled === true || event.cancelled === 1 ? "CANCELLED" : "SCHEDULED",
    },
  };
}

// ───────────────────────────── Lojas do Sebrae ─────────────────────────────

function fromSebrae(html: string, url: string): Omit<EventPage, "found"> | null {
  const { hostname, pathname } = new URL(url);
  const state = findBrazilState(/^([a-z]{2})\.loja\.sebrae\.com\.br$/.exec(hostname)?.[1])?.code;
  const id = /-ev-(\d+)\/?$/.exec(pathname)?.[1];
  const read = state && id ? parseSebraeEvent(html, { id, url }, state) : null;
  if (!read) return null;
  const { externalId: _id, seriesId: _series, title, start, ...data } = read.event;
  return { from: "embedded", title, start, data };
}

/** Eventos descritos em dados estruturados na página. */
function structuredEvents(html: string, url: string): Omit<EventPage, "found">[] {
  const host = new URL(url).hostname;
  const factsOnly = factsOnlySite(host) !== null;
  const events = jsonLdBlocks(html)
    .flatMap((block) => walk(block))
    .filter((o) => typesOf(o).some((t) => EVENT_TYPE.test(t)))
    .map((o) => fromJsonLd(o, factsOnly))
    .filter((e) => e !== null);
  if (events.length) return events;
  const embedded = /(^|\.)sympla\.com(\.br)?$/.test(host) ? fromSympla(html) : fromSebrae(html, url);
  return embedded ? [embedded] : [];
}

const eventId = (e: Pick<EventPage, "title" | "start">) => `${normalizeText(e.title)}|${instantOf(e.start)}`;
const isUpcoming = (e: Omit<EventPage, "found">, now: Date) => (instantOf(e.data.end ?? e.start) ?? 0) > now.getTime() - 86_400_000;

/** Lê o evento de uma página. `null` quando nem o título dá para saber. */
export function readEventPage(html: string, url: string, now = new Date()): EventPage | null {
  const host = new URL(url).hostname;
  const events = structuredEvents(html, url);
  if (events.length) {
    const path = pagePath(url);
    const best =
      events.find((e) => e.data.url && pagePath(e.data.url) === path && e.start) ??
      events.filter((e) => isUpcoming(e, now)).sort((a, b) => (instantOf(a.start) ?? Infinity) - (instantOf(b.start) ?? Infinity))[0] ??
      events[0]!;
    return { ...best, found: new Set(events.map(eventId)).size };
  }
  const title = oneLine(pageTitle(html), 240);
  if (!title) return null;
  return {
    from: "meta",
    title,
    start: null,
    data: { description: factsOnlySite(host) ? null : (metaContent(html, "og:description") ?? metaContent(html, "description")) },
    found: 0,
  };
}

/** Todos os eventos futuros que a página descreve em dados estruturados (uma agenda traz vários). */
export function readEventList(html: string, url: string, now = new Date(), max = 20): EventPage[] {
  const seen = new Set<string>();
  const events = structuredEvents(html, url).filter((e) => e.start && isUpcoming(e, now) && !seen.has(eventId(e)) && seen.add(eventId(e)));
  return events
    .sort((a, b) => (instantOf(a.start) ?? 0) - (instantOf(b.start) ?? 0))
    .slice(0, max)
    .map((e) => ({ ...e, found: events.length }));
}
