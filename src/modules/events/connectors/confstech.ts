import { mapLimit } from "@/lib/map-limit";
import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { normalizeText } from "@/modules/sources/text";
import type { EventCategory } from "../categories";
import type { RawEvent } from "../types";
import { numberRepeated, pagePath, type EventFeedData } from "./shared";

/**
 * confs.tech: conferências de tecnologia no mundo todo, mantidas pela comunidade (licença MIT).
 * Um arquivo JSON por ano e assunto, no repositório público do projeto.
 */

const BASE = "https://raw.githubusercontent.com/tech-conferences/conference-data/main/conferences";

/** Assuntos com arquivo em 2026 ou 2027. Um assunto sem arquivo no ano responde 404, o que é normal. */
export const CONFSTECH_TOPICS: Record<string, { tags: string[]; categories: EventCategory[] }> = {
  accessibility: { tags: ["accessibility"], categories: ["DESIGN"] },
  android: { tags: ["android"], categories: ["SOFTWARE"] },
  api: { tags: ["api"], categories: ["SOFTWARE"] },
  clojure: { tags: ["clojure"], categories: ["SOFTWARE"] },
  cpp: { tags: ["c++"], categories: ["SOFTWARE"] },
  css: { tags: ["css"], categories: ["SOFTWARE"] },
  data: { tags: ["data"], categories: [] },
  devops: { tags: ["devops"], categories: ["SOFTWARE"] },
  dotnet: { tags: ["dotnet"], categories: ["SOFTWARE"] },
  general: { tags: [], categories: [] },
  golang: { tags: ["golang"], categories: ["SOFTWARE"] },
  graphql: { tags: ["graphql"], categories: ["SOFTWARE"] },
  groovy: { tags: ["groovy"], categories: ["SOFTWARE"] },
  haskell: { tags: ["haskell"], categories: ["SOFTWARE"] },
  ios: { tags: ["ios"], categories: ["SOFTWARE"] },
  iot: { tags: ["iot"], categories: [] },
  java: { tags: ["java"], categories: ["SOFTWARE"] },
  javascript: { tags: ["javascript"], categories: ["SOFTWARE"] },
  kotlin: { tags: ["kotlin"], categories: ["SOFTWARE"] },
  leadership: { tags: ["leadership"], categories: ["BUSINESS"] },
  networking: { tags: ["redes de computadores"], categories: [] },
  opensource: { tags: ["open source"], categories: ["SOFTWARE"] },
  performance: { tags: ["performance"], categories: ["SOFTWARE"] },
  php: { tags: ["php"], categories: ["SOFTWARE"] },
  product: { tags: ["product management"], categories: ["BUSINESS"] },
  python: { tags: ["python"], categories: ["SOFTWARE"] },
  rust: { tags: ["rust"], categories: ["SOFTWARE"] },
  security: { tags: ["cybersecurity"], categories: [] },
  sre: { tags: ["sre"], categories: ["SOFTWARE"] },
  "tech-comm": { tags: ["technical communication"], categories: [] },
  testing: { tags: ["software testing"], categories: ["SOFTWARE"] },
  typescript: { tags: ["typescript"], categories: ["SOFTWARE"] },
  ux: { tags: ["ux"], categories: ["DESIGN"] },
};

export interface ConfsTechEntry {
  name?: string;
  url?: string;
  startDate?: string;
  endDate?: string;
  city?: string;
  country?: string;
  online?: boolean;
  locales?: string;
  cfpUrl?: string;
  cfpEndDate?: string;
}

const utcDay = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null);

/** Junta os arquivos de cada assunto: a mesma conferência costuma aparecer em mais de um. */
export function parseConfsTech(files: { year: number; topic: string; entries: ConfsTechEntry[] }[], today: string): RawEvent[] {
  const byKey = new Map<string, { externalId: string; day: string; entry: ConfsTechEntry; tags: Set<string>; categories: Set<EventCategory> }>();
  for (const { year, topic, entries } of files) {
    const info = CONFSTECH_TOPICS[topic] ?? { tags: [topic], categories: [] };
    for (const entry of entries) {
      if (!entry?.name || !entry.url || !utcDay(entry.startDate)) continue;
      const externalId = `${year}|${pagePath(entry.url)}|${normalizeText(entry.name)}|${normalizeText(entry.city)}`;
      const key = `${externalId}|${entry.startDate}`;
      const item = byKey.get(key) ?? { externalId, day: entry.startDate!, entry, tags: new Set<string>(), categories: new Set<EventCategory>() };
      for (const t of info.tags) item.tags.add(t);
      for (const c of info.categories) item.categories.add(c);
      byKey.set(key, item);
    }
  }
  const upcoming = numberRepeated([...byKey.values()]).filter(({ entry }) => (entry.endDate ?? entry.startDate!) >= today);
  return upcoming.map(({ externalId, entry, tags, categories }) => ({
    externalId,
    title: entry.name!,
    url: entry.url,
    sourceUrl: "https://confs.tech/",
    start: { date: entry.startDate! },
    end: entry.endDate ? { date: entry.endDate } : null,
    city: entry.city ?? null,
    country: entry.country ?? null,
    // `online: true` com cidade quer dizer que há transmissão além do encontro presencial.
    format: entry.city ? (entry.online ? "HYBRID" : "ONSITE") : entry.online ? "ONLINE" : null,
    // "EN,DE": vários idiomas; só um idioma vira o idioma do evento.
    language: entry.locales && /^[A-Za-z]{2}$/.test(entry.locales) ? entry.locales.toLowerCase() : null,
    cfpUrl: entry.cfpUrl ?? null,
    cfpEndsAt: entry.cfpEndDate ? { date: entry.cfpEndDate } : null,
    tags: [...tags],
    categories: ["TECHNOLOGY", "CONFERENCE", ...categories],
  }));
}

export async function fetchConfsTech(now = new Date()): Promise<EventFeedData> {
  const year = now.getUTCFullYear();
  const jobs = [year, year + 1].flatMap((y) => Object.keys(CONFSTECH_TOPICS).map((topic) => ({ year: y, topic })));
  let failed = 0;
  let lastError: unknown;
  const files = await mapLimit(jobs, 6, async ({ year: y, topic }) => {
    try {
      const entries = await fetchJson<ConfsTechEntry[]>(`${BASE}/${y}/${topic}.json`, "confs.tech", { maxBytes: 3 * 1024 * 1024 });
      return { year: y, topic, entries: Array.isArray(entries) ? entries : [] };
    } catch (err) {
      if (!(err instanceof SourceError && err.kind === "not_found")) {
        failed++;
        lastError = err;
      }
      return { year: y, topic, entries: [] as ConfsTechEntry[] };
    }
  });
  const read = files.filter((f) => f.entries.length > 0);
  if (read.length === 0) throw lastError ?? new SourceError("confs.tech: nenhuma lista de conferências encontrada.", "invalid_response");
  return { events: parseConfsTech(read, now.toISOString().slice(0, 10)), complete: failed === 0 };
}
