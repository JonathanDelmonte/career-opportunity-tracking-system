import "server-only";
import { cache } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { MARKET_COUNTRIES } from "./countries";
import type { DatasetKey } from "./datasets";
import type { IndicatorKey } from "./indicators";
import { isoWeek, periodYear } from "./periods";
import type { CountryFacts } from "./ranking";
import type { Fact } from "./types";

/**
 * Leitura dos números de mercado. As séries mudam poucas vezes por semana e são as mesmas para todos:
 * cada consulta fica na memória do servidor até alguma fonte mudar, para poupar o tráfego do banco.
 */

export interface FactFilter {
  indicators: readonly IndicatorKey[];
  countries?: readonly string[];
  occupations?: readonly string[];
  segments?: readonly string[];
  /** Começo do recorte ("tech:"). */
  segmentPrefix?: string;
  datasets?: readonly DatasetKey[];
  /** Só períodos a partir deste. */
  since?: string;
}

const MAX_CACHED = 200;
const memory = new Map<string, Promise<Fact[]>>();
let known: { version: string; at: number } | null = null;
const VERSION_TTL_MS = 30_000;

/** Muda quando alguma fonte muda de números. */
const dataVersion = cache(async (): Promise<string> => {
  if (known && Date.now() - known.at < VERSION_TTL_MS) return known.version;
  const { _max, _count } = await prisma.marketDataset.aggregate({ _max: { changedAt: true }, _count: { _all: true } });
  const version = `${_count._all}:${_max.changedAt?.getTime() ?? 0}`;
  if (known?.version !== version) memory.clear();
  known = { version, at: Date.now() };
  return version;
});

/** Para os testes, que trocam os números entre um caso e outro. */
export function forgetFacts(): void {
  memory.clear();
  known = null;
}

export async function findFacts(filter: FactFilter): Promise<Fact[]> {
  const key = `${await dataVersion()}|${JSON.stringify(filter)}`;
  const cached = memory.get(key);
  if (cached) return cached;
  const where: Prisma.MarketObservationWhereInput = {
    indicator: { in: [...filter.indicators] },
    ...(filter.countries ? { country: { in: [...filter.countries] } } : {}),
    ...(filter.occupations ? { occupation: { in: [...filter.occupations] } } : {}),
    ...(filter.segments ? { segment: { in: [...filter.segments] } } : filter.segmentPrefix ? { segment: { startsWith: filter.segmentPrefix } } : {}),
    ...(filter.datasets ? { dataset: { in: [...filter.datasets] } } : {}),
    ...(filter.since ? { period: { gte: filter.since } } : {}),
  };
  const read = prisma.marketObservation.findMany({ where, orderBy: [{ period: "asc" }, { country: "asc" }, { segment: "asc" }] });
  if (memory.size >= MAX_CACHED) memory.delete(memory.keys().next().value!);
  memory.set(key, read);
  // Uma falha não fica guardada.
  read.catch(() => memory.delete(key));
  return read;
}

/** O mais recente de cada grupo. Espera a lista em ordem de período. */
export function latestBy(facts: readonly Fact[], key: (f: Fact) => string): Map<string, Fact> {
  return new Map(facts.map((f) => [key(f), f]));
}

export const groupBy = (facts: readonly Fact[], key: (f: Fact) => string): Map<string, Fact[]> => {
  const groups = new Map<string, Fact[]>();
  for (const f of facts) {
    const k = key(f);
    const group = groups.get(k);
    if (group) group.push(f);
    else groups.set(k, [f]);
  }
  return groups;
};

/** Anos entre o começo e o fim do período em que o crescimento é medido. */
const GROWTH_YEARS = 3;
/** Preço, câmbio e desemprego mais velhos que isso não descrevem o país de hoje. */
const MAX_AGE_YEARS = 3;

/** Trecho de três anos mais recente sem quebra de série no meio. */
export function growthWindow(series: readonly Fact[]): { from: Fact; to: Fact } | null {
  const byYear = new Map(series.map((f) => [periodYear(f.period), f]));
  for (const to of [...series].reverse()) {
    const end = periodYear(to.period);
    const from = byYear.get(end - GROWTH_YEARS);
    if (!from) continue;
    const broken = series.some((f) => f.flag === "break" && periodYear(f.period) > end - GROWTH_YEARS && periodYear(f.period) <= end);
    if (!broken) return { from, to };
  }
  return null;
}

/**
 * Os números de cada país que entram no ranking e nas comparações. `young`: usa o desemprego de 15 a 24
 * anos, que costuma ser bem maior que o geral.
 */
export async function countryFacts(now: Date, opts: { young?: boolean } = {}): Promise<CountryFacts[]> {
  const oldest = String(now.getUTCFullYear() - MAX_AGE_YEARS);
  const eightWeeksAgo = isoWeek(new Date(now.getTime() - 8 * 7 * 86_400_000));
  const [pay, prices, taxes, jobs, unemployment, english] = await Promise.all([
    findFacts({ indicators: ["salary.survey_usd"], occupations: [""], segments: ["p50"] }),
    findFacts({ indicators: ["price.ppp", "price.fx"], since: oldest }),
    findFacts({ indicators: ["tax.net_rate", "tax.gross_wage"], since: oldest }),
    findFacts({ indicators: ["tech.employed", "labour.employed"], segments: ["professionals", ""] }),
    findFacts({ indicators: [opts.young ? "labour.unemployment_youth" : "labour.unemployment"], since: oldest }),
    findFacts({ indicators: ["farol.share"], occupations: [""], segments: ["ad:en"], since: eightWeeksAgo }),
  ]);
  const byCountry = (facts: readonly Fact[], indicator?: IndicatorKey) => groupBy(indicator ? facts.filter((f) => f.indicator === indicator) : facts, (f) => f.country);
  const [payOf, ppp, fx, rates, wages, tech, employed, idle, ads] = [
    byCountry(pay), byCountry(prices, "price.ppp"), byCountry(prices, "price.fx"), byCountry(taxes, "tax.net_rate"), byCountry(taxes, "tax.gross_wage"),
    byCountry(jobs, "tech.employed"), byCountry(jobs, "labour.employed"), byCountry(unemployment), byCountry(english),
  ];
  return MARKET_COUNTRIES.map((country): CountryFacts => {
    const { code } = country;
    // Preço e câmbio do mesmo ano: com inflação alta, misturar anos distorce tudo.
    const parity = [...(ppp.get(code) ?? [])].reverse().find((p) => fx.get(code)?.some((f) => f.period === p.period)) ?? null;
    const taxYear = rates.get(code)?.at(-1)?.period;
    const series = tech.get(code) ?? [];
    const techEmployed = [...series].reverse().find((f) => employed.get(code)?.some((e) => e.period === f.period)) ?? null;
    return {
      country,
      pay: payOf.get(code)?.at(-1) ?? null,
      ppp: parity,
      fx: parity ? fx.get(code)!.find((f) => f.period === parity.period)! : null,
      taxRates: (rates.get(code) ?? []).filter((f) => f.period === taxYear),
      taxWages: (wages.get(code) ?? []).filter((f) => f.period === taxYear),
      techEmployed,
      employed: techEmployed ? employed.get(code)!.find((e) => e.period === techEmployed.period)! : null,
      growth: growthWindow(series),
      unemployment: idle.get(code)?.at(-1) ?? null,
      englishAds: ads.get(code)?.at(-1) ?? null,
    };
  });
}
