import { EEA_NON_EU, EU_MEMBERS, SWITZERLAND } from "@/lib/countries";
import { fetchJson } from "@/modules/sources/http";
import { marketCountry } from "../countries";
import type { IndicatorKey } from "../indicators";
import { EU, type DatasetReading, type Observation } from "../types";
import { cells, eurostatFlag, fromGeo, toGeo, type JsonStat } from "./jsonstat";

/** Eurostat (API de disseminação, sem chave). Cada função lê uma ou duas tabelas pequenas, já filtradas. */

const BASE = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";
const EUROPE = [EU, ...EU_MEMBERS, ...EEA_NON_EU.filter((c) => marketCountry(c)), SWITZERLAND];

export function eurostatUrl(table: string, filters: Record<string, string | readonly string[]>, places: readonly string[] = EUROPE): string {
  const q = new URLSearchParams({ format: "JSON", lang: "en" });
  for (const [dim, value] of Object.entries(filters)) for (const v of typeof value === "string" ? [value] : value) q.append(dim, v);
  for (const place of places) q.append("geo", toGeo(place));
  return `${BASE}/${table}?${q}`;
}

const day = (updated: string | undefined) => updated?.slice(0, 10) ?? null;
const latest = (...dates: (string | null)[]) => dates.reduce((a, b) => (!a || (b && b > a) ? b : a), null);

/** Anos ou trimestres recentes, a partir da data da leitura. */
const since = (now: Date, years: number) => String(now.getUTCFullYear() - years);

// ───────────────────────────── Especialistas em tecnologia ─────────────────────────────

export const ictUrls = (now: Date) => ({
  share: eurostatUrl("isoc_sks_itspt", { unit: "PC_EMP", sinceTimePeriod: since(now, 8) }),
  persons: eurostatUrl("isoc_sks_itspt", { unit: "THS_PER", sinceTimePeriod: since(now, 8) }),
});

export function parseIct(share: JsonStat, persons: JsonStat): DatasetReading {
  const observations: Observation[] = [];
  for (const { at, value, status } of cells(share)) observations.push({ indicator: "tech.share", country: fromGeo(at.geo!), period: at.time!, value, flag: eurostatFlag(status) });
  for (const { at, value, status } of cells(persons))
    observations.push({ indicator: "tech.employed", segment: "broad", country: fromGeo(at.geo!), period: at.time!, value: Math.round(value * 1000), flag: eurostatFlag(status) });
  return { observations, releasedAt: latest(day(share.updated), day(persons.updated)) };
}

export async function readIct(now: Date): Promise<DatasetReading> {
  const urls = ictUrls(now);
  const [share, persons] = await Promise.all([fetchJson<JsonStat>(urls.share, "Eurostat"), fetchJson<JsonStat>(urls.persons, "Eurostat")]);
  return parseIct(share, persons);
}

// ───────────────────────────── Anúncios de vagas on-line ─────────────────────────────

export const adsUrls = (now: Date) => ({
  share: eurostatUrl("isoc_sk_oja1", { sinceTimePeriod: `${since(now, 2)}-Q1` }),
  change: eurostatUrl("isoc_sk_oja3", { sinceTimePeriod: `${since(now, 2)}-Q1` }),
});

export function parseAds(share: JsonStat, change: JsonStat): DatasetReading {
  const read = (data: JsonStat, indicator: IndicatorKey): Observation[] =>
    [...cells(data)].map(({ at, value, status }) => ({ indicator, country: fromGeo(at.geo!), period: at.time!, value, flag: eurostatFlag(status) }));
  return { observations: [...read(share, "ads.tech_share"), ...read(change, "ads.tech_change")], releasedAt: latest(day(share.updated), day(change.updated)) };
}

export async function readAds(now: Date): Promise<DatasetReading> {
  const urls = adsUrls(now);
  const [share, change] = await Promise.all([fetchJson<JsonStat>(urls.share, "Eurostat"), fetchJson<JsonStat>(urls.change, "Eurostat")]);
  return parseAds(share, change);
}

// ───────────────────────────── Vagas abertas no setor ─────────────────────────────

/** Seção K da NACE 2.1: telecomunicações, programação, consultoria e serviços de informação. */
export const vacanciesUrl = (now: Date) => eurostatUrl("jvs_q_r21", { nace_r2_1: "K", s_adj: "NSA", indic_em: ["JOBVAC", "JVR"], sinceTimePeriod: `${since(now, 2)}-Q1` });

export function parseVacancies(data: JsonStat): DatasetReading {
  // Alguns países só publicam empresas com 10 empregados ou mais: vale o total quando existe.
  const best = new Map<string, Observation & { total: boolean }>();
  for (const { at, value, status } of cells(data)) {
    const indicator: IndicatorKey = at.indic_em === "JVR" ? "vacancies.tech_rate" : "vacancies.tech_sector";
    const total = at.sizeclas === "TOTAL";
    const key = `${indicator}|${at.geo}|${at.time}`;
    if (best.has(key) && !total) continue;
    best.set(key, { indicator, country: fromGeo(at.geo!), period: at.time!, value, flag: eurostatFlag(status), total });
  }
  return { observations: [...best.values()].map(({ total: _total, ...o }) => o), releasedAt: day(data.updated) };
}

export const readVacancies = async (now: Date): Promise<DatasetReading> => parseVacancies(await fetchJson<JsonStat>(vacanciesUrl(now), "Eurostat"));

// ───────────────────────────── Salários do setor (pesquisa de 2022) ─────────────────────────────

export const earningsUrl = () => eurostatUrl("earn_ses22_49", { sex: "T", isco08: ["OC2", "OC3"], nace_r2: "J", sizeclas: "GE10", indic_se: "ERN", unit: "EUR" });

export function parseEarnings(data: JsonStat): DatasetReading {
  const observations = [...cells(data)].map(
    ({ at, value, status }): Observation => ({
      indicator: "salary.sector_year",
      segment: at.isco08 === "OC2" ? "professionals" : "technicians",
      country: fromGeo(at.geo!),
      period: at.time!,
      value,
      currency: "EUR",
      flag: eurostatFlag(status),
    }),
  );
  return { observations, releasedAt: day(data.updated) };
}

export const readEarnings = async (): Promise<DatasetReading> => parseEarnings(await fetchJson<JsonStat>(earningsUrl(), "Eurostat"));

// ───────────────────────────── Imposto nos países da UE fora da OCDE ─────────────────────────────

export const EU_NOT_OECD = ["BG", "CY", "HR", "MT", "RO"] as const;
const CASES: Record<string, string> = { P1_NCH_AW67: "aw67", P1_NCH_AW100: "aw100", P1_NCH_AW167: "aw167" };

export const taxUrls = (now: Date) => ({
  rate: eurostatUrl("earn_nt_taxrate", { ecase: Object.keys(CASES), sinceTimePeriod: since(now, 3) }, EU_NOT_OECD),
  gross: eurostatUrl("earn_nt_net", { ecase: Object.keys(CASES), estruct: "GRS", currency: "EUR", sinceTimePeriod: since(now, 3) }, EU_NOT_OECD),
});

export function parseTax(rate: JsonStat, gross: JsonStat): DatasetReading {
  const observations: Observation[] = [];
  for (const { at, value, status } of cells(rate))
    if (CASES[at.ecase!]) observations.push({ indicator: "tax.net_rate", segment: CASES[at.ecase!], country: fromGeo(at.geo!), period: at.time!, value, flag: eurostatFlag(status) });
  for (const { at, value, status } of cells(gross))
    if (CASES[at.ecase!]) observations.push({ indicator: "tax.gross_wage", segment: CASES[at.ecase!], country: fromGeo(at.geo!), period: at.time!, value, currency: "EUR", flag: eurostatFlag(status) });
  return { observations, releasedAt: latest(day(rate.updated), day(gross.updated)) };
}

export async function readTax(now: Date): Promise<DatasetReading> {
  const urls = taxUrls(now);
  const [rate, gross] = await Promise.all([fetchJson<JsonStat>(urls.rate, "Eurostat"), fetchJson<JsonStat>(urls.gross, "Eurostat")]);
  return parseTax(rate, gross);
}
