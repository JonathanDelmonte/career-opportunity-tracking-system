import { findBrazilState } from "@/lib/brazil";
import { fetchText } from "@/modules/sources/http";
import { countryFromName } from "@/modules/sources/location";
import { SourceError } from "@/modules/sources/types";
import { normalizeText, tidyText } from "@/modules/sources/text";
import { parseCalendar, type IcsCalendar, type IcsEvent } from "../ical/parse";
import { findCity, isMajorCity, lumaCity } from "../places";
import type { RawEvent } from "../types";
import type { EventFeedData } from "./shared";

/** Agendas iCalendar públicas: cidades do Luma e grupos do Meetup, mais a leitura genérica de um .ics. */

const CALENDAR = { accept: "text/calendar, text/plain;q=0.5" };

/** Janela lida de cada agenda: do que ainda não acabou até um ano à frente. */
export function calendarWindow(now: Date) {
  return { from: now, until: new Date(now.getTime() + 370 * 86_400_000) };
}

const occurrenceId = (e: IcsEvent) => (e.recurrenceId ? `${e.uid}@${e.recurrenceId}` : e.uid);

// ───────────────────────────── Luma ─────────────────────────────

export const LUMA_GROUP_URL = (id: string) => `https://api2.luma.com/ics/get?entity=discover&id=discplace-${id}`;

/**
 * A descrição do Luma é "Get up-to-date information at: <link>", um bloco "Address:" e o texto do evento,
 * que termina em "Hosted by ...". Os nomes de quem organiza podem ser de pessoas: essa linha não é guardada.
 */
export function readLumaDescription(description: string | null): { url: string | null; address: string[]; hidden: boolean; text: string | null } {
  const raw = tidyText(description ?? "");
  const url = /https:\/\/(?:luma\.com|lu\.ma)\/[^\s]+/.exec(raw)?.[0] ?? null;
  const block = /(?:^|\n)Address:\n([\s\S]*?)(?:\n\n|$)/.exec(raw);
  const lines = (block?.[1] ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const hidden = lines.length === 0 || /check event page/i.test(lines[0]!);
  const text = raw
    .replace(/^Get up-to-date information at:[^\n]*\n*/i, "")
    .replace(/(?:^|\n)Address:\n[\s\S]*?(?:\n\n|$)/, "\n")
    .replace(/\n+Hosted by [^\n]*$/i, "")
    .trim();
  return { url, address: hidden ? [] : lines, hidden, text: text || null };
}

const ONLINE_PLACE = /\b(online|virtual|zoom|google meet|teams)\b/i;

export function lumaEvents(calendar: IcsCalendar, slug: string): RawEvent[] {
  const place = lumaCity(slug);
  return calendar.events.flatMap((e) => {
    const info = readLumaDescription(e.description);
    if (!e.summary || !info.url) return [];
    const venue = info.address[0] ?? null;
    // A agenda é da cidade; um endereço em outro município conhecido ("Barueri, SP") diz melhor onde é.
    const cityLine = info.address.slice(1).reverse().map((l) => l.split(",")[0]!.trim()).find((name) => findCity(name, { country: place?.country }));
    const location = e.location && !/^https?:/i.test(e.location) ? e.location : null;
    const online = !location && venue !== null && ONLINE_PLACE.test(venue);
    return [
      {
        externalId: occurrenceId(e),
        title: e.summary,
        description: info.text,
        url: info.url,
        sourceUrl: info.url,
        registrationUrl: info.url,
        start: e.start,
        end: e.end,
        timeZone: place?.timeZone ?? e.timeZone,
        format: online ? "ONLINE" : "ONSITE",
        venue,
        address: location,
        city: cityLine ?? place?.name ?? null,
        country: place?.country ?? null,
        latitude: location ? e.latitude : null,
        longitude: location ? e.longitude : null,
        status: e.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
        // O Luma marca todos como provisórios (STATUS:TENTATIVE); não quer dizer nada sobre a data.
      } satisfies RawEvent,
    ];
  });
}

export async function fetchLumaCity(slug: string, now = new Date()): Promise<EventFeedData> {
  const place = lumaCity(slug);
  if (!place) throw new SourceError("Luma: cidade sem agenda pública.", "not_found");
  const { text } = await fetchText(LUMA_GROUP_URL(place.id), `Luma (${place.name})`, { headers: CALENDAR, maxBytes: 5 * 1024 * 1024 });
  const calendar = parseCalendar(text, calendarWindow(now));
  // A lista da cidade é uma seleção do Luma: um evento que sai dela não foi, por isso, cancelado.
  return { events: lumaEvents(calendar, slug), complete: calendar.truncated === 0 };
}

// ───────────────────────────── Meetup ─────────────────────────────

const GROUP = /^[a-z0-9][a-z0-9-]{1,99}$/i;

/** "https://www.meetup.com/pt-BR/wpsampa/events/123" → "wpsampa". */
export function meetupGroup(input: string): string | null {
  const text = input.trim();
  const m = /^(?:https?:\/\/)?(?:www\.)?meetup\.com\/(?:[a-z]{2}(?:-[A-Za-z]{2})?\/)?([^/?#]+)/i.exec(text);
  const group = m ? m[1]! : /^[a-z0-9-]+$/i.test(text) ? text : null;
  if (!group || !GROUP.test(group) || /^(find|topics|cities|about|lp|pro|login|register|home|apps|blog|help|events)$/i.test(group)) return null;
  return group.toLowerCase();
}

export const MEETUP_ICAL_URL = (group: string) => `https://www.meetup.com/${group}/events/ical/`;

export function meetupEvents(calendar: IcsCalendar, group: string): RawEvent[] {
  return calendar.events.flatMap((e) => {
    if (!e.summary || !e.url) return [];
    // A primeira linha da descrição repete o nome do grupo.
    const text = tidyText(e.description ?? "").replace(/\*\*/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");
    const name = calendar.name ?? group;
    const body = text.startsWith(name) ? text.slice(name.length).trim() : text;
    const location = e.location && !/^https?:/i.test(e.location) ? e.location : null;
    const online = location ? ONLINE_PLACE.test(location) : /\bonline event\b|\bevento online\b/i.test(text);
    const place = online ? null : placeInAddress(location);
    return [
      {
        externalId: occurrenceId(e),
        title: e.summary,
        description: body || null,
        url: e.url,
        sourceUrl: e.url,
        registrationUrl: e.url,
        start: e.start,
        end: e.end,
        timeZone: e.timeZone,
        format: online ? "ONLINE" : location ? "ONSITE" : null,
        venue: place?.venue?.replace(/\s*\([^)]*\)\s*$/, "") ?? null,
        address: place?.address ?? null,
        city: place?.city ?? null,
        country: place?.country ?? null,
        organizer: name,
        tags: [],
        status: e.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
        tentative: e.status === "TENTATIVE",
        seriesId: e.recurring ? e.uid : null,
      } satisfies RawEvent,
    ];
  });
}

/** Nome de país ou o código em minúsculas do Meetup ("br"). "CA" pode ser a Califórnia: não conta. */
const countryPart = (s: string | undefined) => (s && (s.length > 2 || /^[a-z]{2}$/.test(s)) ? countryFromName(s) : null);

/**
 * Separa o local, a cidade e o país de um endereço escrito numa linha só: "Biblioteca X, Rua Y, 10, São Paulo, br",
 * "Lisboa, Portugal". A primeira parte costuma ser o nome do local; só é a cidade quando o resto é o estado ou o país.
 */
export function placeInAddress(address: string | null): { venue: string | null; address: string | null; city: string | null; country: string | null } | null {
  const parts = address?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  if (!address || parts.length === 0) return null;
  const country = countryPart(parts.at(-1));
  for (let i = parts.length - 1; i >= 0; i--) {
    const name = parts[i]!.replace(/\b\d{4,5}(-\d{3})?\b/g, "").replace(/\s+-\s+[A-Z]{2}$/, "").trim();
    if (normalizeText(name).length < 3 || !(findCity(name, { country }) ?? findCity(name))) continue;
    const rest = parts.slice(1);
    const onlyCity = i === 0 && (rest.length ? rest.every((s) => findBrazilState(s) || countryPart(s)) : isMajorCity(name));
    if (i === 0 && !onlyCity) break;
    const state = findBrazilState(parts[i + 1])?.code;
    const city = [parts[i]!.replace(/\b\d{5}-\d{3}\b/g, "").trim(), state].filter(Boolean).join(", ");
    return { venue: onlyCity ? null : parts[0]!, address: onlyCity ? null : address, city, country };
  }
  return { venue: parts[0]!, address, city: null, country };
}

export async function fetchMeetupGroup(group: string, now = new Date()): Promise<EventFeedData & { name: string | null }> {
  const { text } = await fetchText(MEETUP_ICAL_URL(group), `Meetup (${group})`, { headers: CALENDAR, maxBytes: 5 * 1024 * 1024 });
  const calendar = parseCalendar(text, calendarWindow(now));
  return { events: meetupEvents(calendar, group), complete: calendar.truncated === 0, name: calendar.name };
}

// ───────────────────────────── Um .ics qualquer ─────────────────────────────

const FIRST_LINK = /https?:\/\/[^\s<>"')\]]+/;

/** Eventos de uma agenda da própria pessoa. O link vem do campo URL ou do primeiro endereço na descrição. */
export function calendarEvents(calendar: IcsCalendar, idPrefix: string, defaultTimeZone: string): RawEvent[] {
  return calendar.events.flatMap((e) => {
    if (!e.summary) return [];
    const location = e.location?.trim() || null;
    const locationUrl = location && /^https?:\/\/\S+$/i.test(location) ? location : null;
    const online = Boolean(locationUrl) || (location !== null && ONLINE_PLACE.test(location));
    const place = online ? null : placeInAddress(location);
    return [
      {
        externalId: `${idPrefix}:${occurrenceId(e)}`,
        title: e.summary,
        description: e.description,
        url: e.url ?? locationUrl ?? FIRST_LINK.exec(e.description ?? "")?.[0] ?? null,
        start: e.start,
        end: e.end,
        timeZone: e.timeZone ?? ("local" in e.start ? defaultTimeZone : null),
        format: online ? "ONLINE" : location ? "ONSITE" : null,
        venue: place?.venue ?? null,
        address: place?.address ?? null,
        city: place?.city ?? null,
        country: place?.country ?? null,
        latitude: e.latitude,
        longitude: e.longitude,
        organizer: e.organizer,
        tags: e.categories,
        status: e.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
        tentative: e.status === "TENTATIVE",
        seriesId: e.recurring ? `${idPrefix}:${e.uid}` : null,
      } satisfies RawEvent,
    ];
  });
}
