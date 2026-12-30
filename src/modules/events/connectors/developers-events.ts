import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { normalizeText } from "@/modules/sources/text";
import type { RawEvent } from "../types";
import { numberRepeated, pagePath, type EventFeedData } from "./shared";

/**
 * developers.events: encontros e conferências de desenvolvimento no mundo todo, mantidos pela comunidade.
 * Dados sob licença CC BY-NC 4.0: exigem o crédito e não permitem uso comercial.
 */

const URL_ALL = "https://developers.events/all-events.json";

export interface DevEventsEntry {
  name?: string;
  date?: number[];
  hyperlink?: string;
  location?: string;
  city?: string;
  country?: string;
  cfp?: { link?: string; untilDate?: number };
  status?: string;
  tags?: { key?: string; value?: string }[];
}

const LANGUAGES: Record<string, string> = {
  english: "en", portuguese: "pt", spanish: "es", french: "fr", italian: "it", german: "de", dutch: "nl", czech: "cs", polish: "pl",
  norwegian: "no", swedish: "sv", danish: "da", finnish: "fi", greek: "el", croatian: "hr", serbian: "sr", arabic: "ar", chinese: "zh",
  japanese: "ja", korean: "ko", turkish: "tr", ukrainian: "uk", romanian: "ro", hungarian: "hu", catalan: "ca",
};

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function parseDevelopersEvents(entries: DevEventsEntry[], today: string): RawEvent[] {
  const items = entries.flatMap((entry) => {
    const dates = (entry?.date ?? []).filter((d) => Number.isFinite(d) && d > 0).sort((a, b) => a - b);
    if (!entry?.name || !entry.hyperlink || dates.length === 0) return [];
    const [day, last] = [dayOf(dates[0]!), dayOf(dates[dates.length - 1]!)];
    const externalId = `${day.slice(0, 4)}|${pagePath(entry.hyperlink)}|${normalizeText(entry.name)}|${normalizeText(entry.city)}`;
    return [{ externalId, day, last, entry }];
  });
  const upcoming = numberRepeated(items).filter((item) => item.last >= today);
  return upcoming.map(({ externalId, day, last, entry }) => {
    const online = /^online$/i.test(entry.city?.trim() ?? "") || /^online$/i.test(entry.country?.trim() ?? "");
    const alsoOnline = !online && /\bonline\b/i.test(entry.location ?? "");
    const language = (entry.tags ?? []).filter((t) => t.key === "language").map((t) => LANGUAGES[t.value ?? ""]).filter(Boolean);
    return {
      externalId,
      title: entry.name!,
      url: entry.hyperlink,
      sourceUrl: "https://developers.events/",
      start: { date: day },
      end: last !== day ? { date: last } : null,
      city: online ? null : (entry.city ?? null),
      country: online ? null : (entry.country ?? null),
      format: online ? "ONLINE" : alsoOnline ? "HYBRID" : entry.city ? "ONSITE" : null,
      language: language.length === 1 ? language[0]! : null,
      cfpUrl: entry.cfp?.link ?? null,
      // O último dia, marcado com a meia-noite UTC dele.
      cfpEndsAt: entry.cfp?.untilDate ? { date: dayOf(entry.cfp.untilDate) } : null,
      tags: (entry.tags ?? []).filter((t) => t.key !== "language" && t.value).map((t) => t.value!),
      // O projeto é uma agenda de conferências ("Developers Conferences Agenda").
      categories: ["TECHNOLOGY", "CONFERENCE"],
      status: /cancel/i.test(entry.status ?? "") ? "CANCELLED" : "SCHEDULED",
    } satisfies RawEvent;
  });
}

export async function fetchDevelopersEvents(now = new Date()): Promise<EventFeedData> {
  const entries = await fetchJson<DevEventsEntry[]>(URL_ALL, "developers.events", { timeoutMs: 40_000 });
  if (!Array.isArray(entries) || entries.length === 0) throw new SourceError("developers.events: resposta em formato inesperado.", "invalid_response");
  return { events: parseDevelopersEvents(entries, now.toISOString().slice(0, 10)), complete: true };
}
