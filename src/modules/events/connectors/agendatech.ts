import { isValidDateParts } from "@/lib/dates";
import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { normalizeText } from "@/modules/sources/text";
import type { RawEvent } from "../types";
import { numberRepeated, pagePath, type EventFeedData } from "./shared";

/**
 * Agenda Tech Brasil: eventos de tecnologia no Brasil, mantidos pela comunidade num repositório público.
 * O repositório não tem licença: guardamos só os fatos (nome, data, lugar e link), com o crédito.
 */

const URL_DB = "https://raw.githubusercontent.com/agenda-tech-brasil/agenda-tech-brasil/main/src/db/database.json";
const SITE = "https://github.com/agenda-tech-brasil/agenda-tech-brasil";

const MONTHS = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export interface AgendaTechDb {
  eventos?: {
    ano?: number;
    meses?: { mes?: string; eventos?: { nome?: string; data?: string[]; url?: string; cidade?: string; uf?: string; tipo?: string }[] }[];
  }[];
}

const pad = (n: number) => String(n).padStart(2, "0");

export function parseAgendaTech(db: AgendaTechDb, today: string): RawEvent[] {
  const items = (db.eventos ?? []).flatMap((year) =>
    (year.meses ?? []).flatMap((month) => {
      const m = MONTHS.indexOf(normalizeText(month.mes)) + 1;
      return (month.eventos ?? []).flatMap((entry) => {
        // A lista tem dias que não existem ("31 de novembro"): sem um dia válido, não há data.
        const days = (entry.data ?? []).map(Number).filter((d) => isValidDateParts(year.ano ?? 0, m, d)).sort((a, b) => a - b);
        if (!entry.nome || !m || !year.ano || days.length === 0) return [];
        const iso = (d: number) => `${year.ano}-${pad(m)}-${pad(d)}`;
        const [day, last] = [iso(days[0]!), iso(days[days.length - 1]!)];
        return [{ externalId: `${year.ano}|${entry.url ? pagePath(entry.url) : ""}|${normalizeText(entry.nome)}|${normalizeText(entry.cidade)}`, day, last, entry }];
      });
    }),
  );
  const upcoming = numberRepeated(items).filter((item) => item.last >= today);
  return upcoming.map(({ externalId, day, last, entry }) => {
    const kind = normalizeText(entry.tipo);
    const online = kind === "online";
    return {
      externalId,
      title: entry.nome!,
      url: entry.url || null,
      sourceUrl: SITE,
      start: { date: day },
      end: last !== day ? { date: last } : null,
      city: online ? null : entry.cidade || null,
      region: online ? null : entry.uf || null,
      country: online ? null : "BR",
      format: online ? "ONLINE" : kind === "hibrido" ? "HYBRID" : kind === "presencial" ? "ONSITE" : null,
      language: "pt",
      categories: ["TECHNOLOGY"],
    } satisfies RawEvent;
  });
}

export async function fetchAgendaTech(now = new Date()): Promise<EventFeedData> {
  const db = await fetchJson<AgendaTechDb>(URL_DB, "Agenda Tech Brasil", { maxBytes: 5 * 1024 * 1024 });
  if (!Array.isArray(db?.eventos) || db.eventos.length === 0) throw new SourceError("Agenda Tech Brasil: resposta em formato inesperado.", "invalid_response");
  return { events: parseAgendaTech(db, now.toISOString().slice(0, 10)), complete: true };
}
