import { fetchJson } from "@/modules/sources/http";
import type { IndicatorKey } from "../indicators";
import { OCCUPATIONS } from "../occupations";
import type { DatasetReading, Observation } from "../types";

/** IBGE, Censo 2022: pessoas ocupadas e rendimento por ocupação (API de agregados, sem chave). */

const TABLE = 10283;
const YEAR = "2022";
/** Variáveis da tabela: pessoas, rendimento médio e rendimento mediano. */
const VARIABLES: Record<string, { indicator: IndicatorKey; segment?: string }> = {
  "13535": { indicator: "jobs.employed" },
  "13536": { indicator: "salary.month", segment: "mean" },
  "13537": { indicator: "salary.month", segment: "p50" },
};

/** Código da COD → número da categoria no SIDRA. */
const CATEGORY: Record<string, string> = {
  "1.3.3": "15994",
  "2.1.5.2": "16036",
  "2.1.6.6": "16044",
  "2.5.1.1": "16102",
  "2.5.1.2": "16103",
  "2.5.1.3": "16104",
  "2.5.2.1": "16108",
  "2.5.2.2": "16109",
  "2.5.2.9": "16111",
  "3.5.1.2": "16243",
};
/** Todos os profissionais de tecnologia (grupo 2.5). */
const ALL_TECH = "16100";

const OCCUPATION_OF = new Map(OCCUPATIONS.flatMap((o) => (o.br && CATEGORY[o.br] ? [[CATEGORY[o.br]!, o.slug] as const] : [])));

type IbgeResponse = { id: string; resultados: { classificacoes: { id: string; categoria: Record<string, string> }[]; series: { serie: Record<string, string> }[] }[] }[];

export const ibgeUrl = () =>
  `https://servicodados.ibge.gov.br/api/v3/agregados/${TABLE}/periodos/${YEAR}/variaveis/${Object.keys(VARIABLES).join("%7C")}` +
  `?localidades=N1[all]&classificacao=2[6794]%7C86[95251]%7C12397[${[ALL_TECH, ...OCCUPATION_OF.keys()].join(",")}]`;

export function parseIbge(data: IbgeResponse): DatasetReading {
  const observations: Observation[] = [];
  for (const variable of data) {
    const target = VARIABLES[variable.id];
    if (!target) continue;
    for (const result of variable.resultados) {
      const category = Object.keys(result.classificacoes.find((c) => c.id === "12397")?.categoria ?? {})[0];
      const value = Number(result.series[0]?.serie[YEAR]);
      // "-", ".." e "X" são ausência de dado ou sigilo.
      if (!category || !Number.isFinite(value) || value <= 0) continue;
      const occupation = OCCUPATION_OF.get(category);
      if (!occupation && category !== ALL_TECH) continue;
      observations.push({ ...target, country: "BR", occupation, period: YEAR, value, ...(target.indicator === "salary.month" ? { currency: "BRL" } : {}) });
    }
  }
  return { observations, releasedAt: null };
}

export const readIbge = async (): Promise<DatasetReading> => parseIbge(await fetchJson<IbgeResponse>(ibgeUrl(), "IBGE"));
