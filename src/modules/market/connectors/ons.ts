import { fetchJson } from "@/modules/sources/http";
import type { DatasetReading, Observation } from "../types";

/** ONS, série JP9P: vagas em informação e comunicação no Reino Unido, em milhares, média de três meses. */

export const ONS_URL = "https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/jp9p/lms/data";
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
/** Cinco anos bastam para a tendência. */
const KEEP = 60;

interface OnsResponse {
  description?: { releaseDate?: string };
  months?: { year: string; month: string; value: string }[];
}

export function parseOns(data: OnsResponse): DatasetReading {
  const observations = (data.months ?? []).slice(-KEEP).flatMap((m): Observation[] => {
    const center = MONTHS.indexOf(m.month.toLowerCase());
    const thousands = Number(m.value);
    if (center < 0 || !m.value || !Number.isFinite(thousands)) return [];
    // A fonte marca o mês do meio da média de três. O período do Farol é o último mês dela.
    const last = new Date(Date.UTC(Number(m.year), center + 1, 1));
    return [{ indicator: "vacancies.tech_sector", country: "GB", period: last.toISOString().slice(0, 7), value: thousands * 1000 }];
  });
  return { observations, releasedAt: data.description?.releaseDate?.slice(0, 10) ?? null };
}

export const readOns = async (): Promise<DatasetReading> => parseOns(await fetchJson<OnsResponse>(ONS_URL, "ONS"));
