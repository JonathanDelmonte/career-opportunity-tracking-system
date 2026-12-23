import { parseCsv } from "@/lib/csv";
import { fetchText } from "@/modules/sources/http";
import type { TechGroup } from "../indicators";
import { technologyFromSource } from "../technologies";
import { WORLD, type DatasetReading, type Observation } from "../types";

/** Pesquisa do Stack Overflow, nas tabelas que o DataHub reúne a partir dos resultados publicados (ODbL). */

const BASE = "https://datahub.io/core/developer-survey/_r/-/data";
/** Uso por ano, desde que cada pergunta existe. */
const SERIES: Record<string, { group: TechGroup; question: string }> = {
  "languages-over-time": { group: "language", question: "Languages" },
  "databases-over-time": { group: "database", question: "Databases" },
  "web-frameworks-over-time": { group: "framework", question: "WebFramework" },
};
const RESULTS = "results-2026";
const RESULTS_YEAR = "2026";
/** Anos mostrados na tendência. Antes de 2021 as opções da pergunta eram outras. */
const FIRST_YEAR = "2021";

export const surveyUrls = () => [...Object.keys(SERIES), RESULTS].map((name) => `${BASE}/${name}.csv`);

export function parseSurvey(files: Record<string, string>): DatasetReading {
  const results = parseCsv(files[RESULTS] ?? "").filter((r) => r.group_type === "all");
  const answered = new Map(results.map((r) => [r.question_id!, Number(r.group_respondents)]));
  const observations: Observation[] = [];
  const add = (group: TechGroup, answer: string, period: string, share: string, sample?: number) => {
    const name = technologyFromSource(answer);
    if (name && Number(share) > 0) observations.push({ indicator: "tech.usage", country: WORLD, segment: `${group}:${name}`, period, value: Number(share), sample });
  };
  for (const [file, { group, question }] of Object.entries(SERIES))
    for (const row of parseCsv(files[file] ?? "")) if (row.year! >= FIRST_YEAR) add(group, row.technology!, row.year!, row.share_pct!, row.year === RESULTS_YEAR ? answered.get(question) : undefined);
  for (const row of results) if (row.question_id === "CloudPlat") add("cloud", row.response!, RESULTS_YEAR, row.share_pct!, answered.get("CloudPlat"));
  return { observations, releasedAt: null };
}

export async function readSurvey(): Promise<DatasetReading> {
  const names = [...Object.keys(SERIES), RESULTS];
  const texts = await Promise.all(names.map((name) => fetchText(`${BASE}/${name}.csv`, "Stack Overflow", { headers: { accept: "text/csv, */*" }, timeoutMs: 40_000 })));
  return parseSurvey(Object.fromEntries(names.map((name, i) => [name, texts[i]!.text])));
}
