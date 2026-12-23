import { parseCsvLine } from "@/lib/csv";
import { marketCountry } from "../countries";
import { yearBefore } from "../periods";
import { EU, type DatasetReading, type Observation } from "../types";
import { fetchLines } from "./http";

/** GitHub Innovation Graph: contas que enviaram código por linguagem, país e trimestre (CC0). */

export const LANGUAGES_URL = "https://raw.githubusercontent.com/github/innovationgraph/main/data/languages.csv";
const TOP = 12;
/** O GitHub classifica como programação, mas são arquivos de montagem e de configuração. */
const NOT_LANGUAGES = new Set(["Dockerfile", "Makefile", "CMake", "Batchfile", "Procfile", "HCL", "Nix", "Meson", "Starlark", "M4"]);

export async function parseLanguages(lines: AsyncIterable<string> | Iterable<string>): Promise<DatasetReading> {
  const byQuarter = new Map<string, Map<string, Map<string, number>>>();
  let header: string[] | null = null;
  for await (const line of lines) {
    const fields = parseCsvLine(line);
    if (!header) {
      header = fields;
      continue;
    }
    const [pushers, language, type, place, year, quarter] = fields as [string, string, string, string, string, string];
    if (type !== "programming" || NOT_LANGUAGES.has(language) || (place !== EU && !marketCountry(place))) continue;
    const period = `${year}-Q${quarter}`;
    const countries = byQuarter.get(period) ?? new Map<string, Map<string, number>>();
    const languages = countries.get(place) ?? new Map<string, number>();
    languages.set(language, Number(pushers));
    countries.set(place, languages);
    byQuarter.set(period, countries);
  }
  const latest = [...byQuarter.keys()].sort().at(-1);
  if (!latest) return { observations: [], releasedAt: null };
  // O trimestre mais recente e o mesmo do ano anterior, para mostrar a variação.
  const periods = [yearBefore(latest), latest];
  const observations: Observation[] = [];
  for (const [country, languages] of byQuarter.get(latest)!) {
    const top = [...languages].sort((a, b) => b[1] - a[1]).slice(0, TOP).map(([name]) => name);
    for (const period of periods)
      for (const language of top) {
        const value = byQuarter.get(period)?.get(country)?.get(language);
        if (value) observations.push({ indicator: "code.pushers", country, segment: language, period, value });
      }
  }
  return { observations, releasedAt: null };
}

export const readLanguages = (): Promise<DatasetReading> => parseLanguages(fetchLines(LANGUAGES_URL, "GitHub Innovation Graph"));
