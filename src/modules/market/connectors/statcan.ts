import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { OCCUPATIONS } from "../occupations";
import type { DatasetReading, Observation, ObservationFlag } from "../types";

/**
 * Statistics Canada (Web Data Service, sem chave): vagas e salário oferecido por profissão (tabela
 * 14-10-0444, trimestral) e pessoas ocupadas em tecnologia (14-10-0416, anual).
 */

const VACANCY_TABLE = 14100444;
const URL = "https://www150.statcan.gc.ca/t1/wds/rest/getDataFromCubePidCoordAndLatestNPeriods";
/** Nove trimestres: o atual, o mesmo de um ano e o de dois anos antes. */
const PERIODS = 9;

/** NOC 2021 → posição na tabela. */
const MEMBER: Record<string, number> = {
  "20012": 377,
  "21211": 392,
  "21220": 393,
  "21221": 394,
  "21223": 396,
  "21232": 399,
  "21233": 400,
  "21234": 401,
  "21311": 405,
  "22220": 426,
  "22221": 427,
  "22222": 428,
};
const OCCUPATION_OF = new Map(OCCUPATIONS.flatMap((o) => (o.ca && MEMBER[o.ca] ? [[MEMBER[o.ca]!, o.slug] as const] : [])));
const VACANCIES = 1;
const OFFERED_WAGE = 5;

type StatcanResponse = { status: string; object: { coordinate: string; vectorDataPoint: { refPer: string; value: number | null; statusCode: number; releaseTime: string }[] } }[];

export const statcanBody = () =>
  JSON.stringify([...OCCUPATION_OF.keys()].flatMap((member) => [VACANCIES, OFFERED_WAGE].map((statistic) => ({ productId: VACANCY_TABLE, coordinate: `1.${member}.${statistic}.0.0.0.0.0.0.0`, latestN: PERIODS }))));

/** Notas de qualidade do Statistics Canada: 7 = usar com cuidado, 8 = não publicável. */
const flagOf = (code: number): ObservationFlag | undefined => (code === 7 ? "unreliable" : undefined);

export function parseStatcan(data: StatcanResponse): DatasetReading {
  const observations: Observation[] = [];
  let releasedAt: string | null = null;
  for (const { status, object } of data) {
    if (status !== "SUCCESS") continue;
    const [, member, statistic] = object.coordinate.split(".").map(Number);
    const occupation = OCCUPATION_OF.get(member!);
    if (!occupation) continue;
    for (const point of object.vectorDataPoint) {
      if (point.value === null || point.statusCode === 8) continue;
      const released = point.releaseTime.slice(0, 10);
      if (!releasedAt || released > releasedAt) releasedAt = released;
      const period = `${point.refPer.slice(0, 4)}-Q${Math.ceil(Number(point.refPer.slice(5, 7)) / 3)}`;
      observations.push({
        ...(statistic === VACANCIES ? { indicator: "vacancies.occupation" } : { indicator: "salary.offered_hour", currency: "CAD" }),
        country: "CA",
        occupation,
        period,
        value: point.value,
        flag: flagOf(point.statusCode),
      });
    }
  }
  return { observations, releasedAt };
}

async function query(body: string): Promise<StatcanResponse> {
  const data = await fetchJson<StatcanResponse>(URL, "Statistics Canada", { method: "POST", headers: { "content-type": "application/json" }, body, retry: true });
  if (!Array.isArray(data)) throw new SourceError("Statistics Canada: resposta em formato inesperado.", "invalid_response");
  return data;
}

export const readStatcan = async (): Promise<DatasetReading> => parseStatcan(await query(statcanBody()));

const EMPLOYMENT_TABLE = 14100416;
/** Canadá, pessoas ocupadas, por grupo da NOC: 212 (o que reúne tecnologia) e todas as ocupações. */
const GROUPS: Record<string, Pick<Observation, "indicator" | "segment">> = {
  "1.2.17.1.0.0.0.0.0.0": { indicator: "tech.employed", segment: "professionals" },
  "1.2.1.1.0.0.0.0.0.0": { indicator: "labour.employed" },
};
const YEARS = 9;

export const statcanEmploymentBody = () => JSON.stringify(Object.keys(GROUPS).map((coordinate) => ({ productId: EMPLOYMENT_TABLE, coordinate, latestN: YEARS })));

export function parseStatcanEmployment(data: StatcanResponse): DatasetReading {
  const observations = data.flatMap(({ status, object }): Observation[] => {
    const group = status === "SUCCESS" ? GROUPS[object.coordinate] : undefined;
    // A fonte publica em milhares.
    return group ? object.vectorDataPoint.flatMap((p) => (p.value === null ? [] : [{ ...group, country: "CA", period: p.refPer.slice(0, 4), value: Math.round(p.value * 1000) }])) : [];
  });
  return { observations, releasedAt: data[0]?.object.vectorDataPoint.map((p) => p.releaseTime.slice(0, 10)).sort().at(-1) ?? null };
}

export const readStatcanEmployment = async (): Promise<DatasetReading> => parseStatcanEmployment(await query(statcanEmploymentBody()));
