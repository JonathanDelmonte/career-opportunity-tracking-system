import { parseCsvLine } from "@/lib/csv";
import type { IndicatorKey, PostingSector } from "../indicators";
import type { DatasetReading, Observation } from "../types";
import { fetchLines } from "./http";

/** Indeed Hiring Lab: arquivos CSV diários, públicos, reunidos em médias mensais. */

const RAW = "https://raw.githubusercontent.com/hiring-lab";
/** Países com o índice por área. */
export const INDEED_COUNTRIES = ["US", "GB", "CA", "DE", "FR", "AU"] as const;
export const sectorsUrl = (country: string) => `${RAW}/job_postings_tracker/master/${country}/job_postings_by_sector_${country}.csv`;
export const REMOTE_URL = `${RAW}/remote-tracker/main/remote_postings.csv`;
export const REMOTE_SECTOR_URL = `${RAW}/remote-tracker/main/remote_postings_sector.csv`;
export const AI_URL = `${RAW}/ai-tracker/main/AI_posting.csv`;

const SECTORS: Record<string, PostingSector> = {
  "Software Development": "software",
  "Data & Analytics": "data",
  "IT Systems & Solutions": "systems",
  "IT Infrastructure, Operations & Support": "support",
};
const REMOTE_SECTORS: Record<string, PostingSector> = { techsoftware: "software", techinfo: "systems", techhelp: "support" };

/** Um mês entra quando tem quase todos os dias: o mês corrente enganaria a tendência. */
const MIN_DAYS = 25;

type Lines = AsyncIterable<string> | Iterable<string>;

/** Média mensal de séries diárias. */
class MonthlyMean {
  private readonly sums = new Map<string, { sum: number; days: number }>();
  lastDay = "";

  add(series: string, date: string, value: number): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(value)) return;
    const key = `${series}|${date.slice(0, 7)}`;
    const entry = this.sums.get(key) ?? { sum: 0, days: 0 };
    entry.sum += value;
    entry.days++;
    this.sums.set(key, entry);
    if (date > this.lastDay) this.lastDay = date;
  }

  observations(indicator: IndicatorKey): Observation[] {
    return [...this.sums].flatMap(([key, { sum, days }]): Observation[] => {
      if (days < MIN_DAYS) return [];
      const [country, segment, period] = key.split("|") as [string, string, string];
      return [{ indicator, country, segment, period, value: Math.round((sum / days) * 100) / 100 }];
    });
  }
}

/** Colunas do cabeçalho pelo nome: uma coluna nova não quebra a leitura. */
async function* records(lines: Lines, columns: readonly string[]): AsyncGenerator<string[]> {
  let positions: number[] | null = null;
  for await (const line of lines) {
    const fields = parseCsvLine(line);
    if (!positions) {
      positions = columns.map((c) => fields.indexOf(c));
      if (positions.some((p) => p < 0)) return;
      continue;
    }
    yield positions.map((p) => fields[p] ?? "");
  }
}

export async function parseSectors(files: Lines[]): Promise<DatasetReading> {
  const mean = new MonthlyMean();
  for (const lines of files)
    for await (const [date, country, index, variable, name] of records(lines, ["date", "jobcountry", "indeed_job_postings_index", "variable", "display_name"])) {
      const sector = SECTORS[name!];
      if (sector && variable === "total postings") mean.add(`${country}|${sector}`, date!, Number(index));
    }
  return { observations: mean.observations("postings.index"), releasedAt: mean.lastDay || null };
}

export async function readSectors(): Promise<DatasetReading> {
  const readings: DatasetReading[] = [];
  // Dois arquivos por vez: são cerca de 12 MB cada.
  for (let i = 0; i < INDEED_COUNTRIES.length; i += 2)
    readings.push(...(await Promise.all(INDEED_COUNTRIES.slice(i, i + 2).map((c) => parseSectors([fetchLines(sectorsUrl(c), "Indeed Hiring Lab")])))));
  return { observations: readings.flatMap((r) => r.observations), releasedAt: readings.map((r) => r.releasedAt ?? "").sort().at(-1) || null };
}

export async function parseRemote(all: Lines, bySector: Lines): Promise<DatasetReading> {
  const mean = new MonthlyMean();
  for await (const [date, country, share] of records(all, ["date", "jobcountry", "remote_share_postings"])) mean.add(`${country}|all`, date!, Number(share));
  for await (const [date, country, name, share] of records(bySector, ["date", "jobcountry", "normtitlecategory_consistent", "remote_share_postings"])) {
    const sector = REMOTE_SECTORS[name!];
    if (sector) mean.add(`${country}|${sector}`, date!, Number(share));
  }
  return { observations: mean.observations("postings.remote_share"), releasedAt: mean.lastDay || null };
}

export const readRemote = (): Promise<DatasetReading> => parseRemote(fetchLines(REMOTE_URL, "Indeed Hiring Lab"), fetchLines(REMOTE_SECTOR_URL, "Indeed Hiring Lab"));

export async function parseAi(lines: Lines): Promise<DatasetReading> {
  const mean = new MonthlyMean();
  for await (const [date, country, share] of records(lines, ["date", "jobcountry", "AI_share_postings"])) mean.add(`${country}|all`, date!, Number(share));
  return { observations: mean.observations("postings.ai_share"), releasedAt: mean.lastDay || null };
}

export const readAi = (): Promise<DatasetReading> => parseAi(fetchLines(AI_URL, "Indeed Hiring Lab"));
