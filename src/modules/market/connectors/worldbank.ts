import { fetchJson } from "@/modules/sources/http";
import { MARKET_COUNTRIES, marketCountry } from "../countries";
import type { IndicatorKey } from "../indicators";
import { EU, type DatasetReading, type Observation } from "../types";

/** Banco Mundial, World Development Indicators (API v2, sem chave). */

const SERIES: Record<string, IndicatorKey> = {
  "PA.NUS.PRVT.PP": "price.ppp",
  "PA.NUS.FCRF": "price.fx",
  "SL.UEM.TOTL.ZS": "labour.unemployment",
  "SL.UEM.1524.ZS": "labour.unemployment_youth",
};

/** País de onde vem o câmbio do euro. */
const EURO_REFERENCE = "DE";

type WbResponse = [{ lastupdated?: string; pages?: number }, { country: { id: string }; date: string; value: number | null }[] | null];

export const worldbankUrl = (series: string) =>
  `https://api.worldbank.org/v2/country/${[...MARKET_COUNTRIES.map((c) => c.code), "EUU"].join(";")}/indicator/${series}?format=json&per_page=1000&mrv=6`;

export function parseWorldbank(responses: Record<string, WbResponse>): DatasetReading {
  const observations: Observation[] = [];
  let releasedAt: string | null = null;
  for (const [series, [meta, rows]] of Object.entries(responses)) {
    const indicator = SERIES[series];
    if (!indicator) continue;
    if (meta.lastupdated && (!releasedAt || meta.lastupdated > releasedAt)) releasedAt = meta.lastupdated;
    const euro = new Map((rows ?? []).filter((r) => r.country.id === EURO_REFERENCE && r.value !== null).map((r) => [r.date, r.value!]));
    for (const row of rows ?? []) {
      if (row.country.id === EU && row.value !== null && indicator.startsWith("labour")) observations.push({ indicator, country: EU, period: row.date, value: row.value });
      const country = marketCountry(row.country.id);
      if (!country || row.value === null) continue;
      // Quem entrou no euro há pouco ainda aparece com o câmbio da moeda antiga, mas com os preços já em euro.
      const value = indicator === "price.fx" && country.currency === "EUR" ? euro.get(row.date) : row.value;
      if (value === undefined || value <= 0) continue;
      observations.push({ indicator, country: country.code, period: row.date, value, ...(indicator.startsWith("price") ? { currency: country.currency } : {}) });
    }
  }
  return { observations, releasedAt };
}

export async function readWorldbank(): Promise<DatasetReading> {
  const entries = await Promise.all(Object.keys(SERIES).map(async (s) => [s, await fetchJson<WbResponse>(worldbankUrl(s), "Banco Mundial")] as const));
  return parseWorldbank(Object.fromEntries(entries));
}
