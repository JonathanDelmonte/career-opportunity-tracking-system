import "server-only";
import { countryName } from "@/lib/countries";
import type { SearchOperation } from "@/generated/prisma/client";
import type { ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { ADZUNA_COUNTRIES, adzunaCountry, searchAdzuna } from "@/modules/sources/connectors/adzuna";
import { searchHimalayas } from "@/modules/sources/connectors/himalayas";
import { searchJobicy } from "@/modules/sources/connectors/jobicy";
import { searchJobTech } from "@/modules/sources/connectors/jobtech";
import { joobleHostCountry, searchJooble } from "@/modules/sources/connectors/jooble";
import { expandScope } from "@/modules/sources/location";
import { SOURCE_INFO } from "@/modules/sources/registry";
import type { KeyedSource, QuerySource, RawPosting } from "@/modules/sources/types";
import { loadCredential } from "./credentials";

/**
 * O que cada fonte de consulta vai perguntar numa execução: combina palavras-chave, países e cidades da
 * operação, dentro da cota da fonte. Uma fonte nova entra aqui, no registro e no conector dela.
 */

export interface PlannedQuery {
  run: () => Promise<RawPosting[]>;
  describe: string;
}

export interface QueryPlan {
  queries: PlannedQuery[];
  /** Posição do rodízio para a próxima execução. */
  next: number;
  /** Cota diária usada: da pessoa, quando há chave dela, ou da instalação. */
  scope: string;
  limit: number;
  /** Fonte da chave da pessoa usada nas consultas, se houver. */
  credential: KeyedSource | null;
}

/** Fonte que fica de fora desta execução, com o motivo que aparece no histórico. */
export interface NoQuery {
  status: "not_configured" | "skipped" | "up_to_date";
  message: string;
}

export interface PlanInput {
  op: SearchOperation;
  userId: string;
  eligibility: ProfileEligibilityContext;
  cursor: number;
  manual: boolean;
  now: Date;
}

/** Consultas por execução. O rodízio cobre as demais combinações nas execuções seguintes. */
const PER_RUN: Record<QuerySource, number> = { himalayas: 3, jobicy: 2, jobtech: 3, adzuna: 4, jooble: 3 };

function rotate<T>(list: T[], cursor: number, count: number): { picked: T[]; next: number } {
  if (!list.length) return { picked: [], next: 0 };
  const picked = Array.from({ length: Math.min(count, list.length) }, (_, i) => list[(cursor + i) % list.length]!);
  return { picked, next: (cursor + picked.length) % list.length };
}

/** Rodízio de combinações, cada uma com a sua consulta. */
function plan<T>(source: QuerySource, combos: T[], cursor: number, quota: Omit<QueryPlan, "queries" | "next">, toQuery: (combo: T) => PlannedQuery): QueryPlan {
  const { picked, next } = rotate(combos, cursor, PER_RUN[source]);
  return { ...quota, queries: picked.map(toQuery), next };
}

/** Cota da instalação, para fontes sem chave. */
const shared = (source: QuerySource) => ({ scope: `${source}:global`, limit: SOURCE_INFO[source].dailyLimit!, credential: null });
const own = (source: KeyedSource, userId: string, limit: number) => ({ scope: `${source}:${userId}`, limit, credential: source });
const noKey = (source: QuerySource, name: string): NoQuery => ({ status: "not_configured", message: `Cadastre a chave gratuita ${name} em Configurações › Integrações.` });

/** Países da operação, sem os deixados de fora. Se ela aceita qualquer um, `any`. */
function wantedCountries(op: SearchOperation, any: string[] = []): string[] {
  const excluded = expandScope(op.excludedCountries);
  return (op.countries.length ? op.countries : any).filter((country) => !excluded.has(country));
}

const PLANNERS: Record<QuerySource, (input: PlanInput) => Promise<QueryPlan | NoQuery>> = {
  himalayas: async ({ op, userId, cursor }) => {
    const cred = await loadCredential(userId, "himalayas");
    const quota = cred ? own("himalayas", userId, cred.dailyLimit) : shared("himalayas");
    return plan("himalayas", op.keywords, cursor, quota, (keyword) => ({ describe: keyword, run: () => searchHimalayas({ keyword }, cred?.secret.apiKey ?? null) }));
  },

  jobicy: async ({ op, cursor, manual, now }) => {
    // A documentação pede para evitar a virada da hora, quando a maioria dos programas consulta.
    if (!manual && now.getUTCMinutes() < 5) return { status: "up_to_date", message: "A fonte pede para não ser consultada na virada da hora: fica para a próxima rodada." };
    return plan("jobicy", op.keywords, cursor, shared("jobicy"), (keyword) => ({ describe: keyword, run: () => searchJobicy(keyword) }));
  },

  jobtech: async ({ op, cursor }) => {
    if (!wantedCountries(op).includes("SE")) return { status: "skipped", message: "Esta fonte só tem vagas na Suécia, que não está nos países desta operação." };
    return plan("jobtech", op.keywords, cursor, shared("jobtech"), (keyword) => ({ describe: keyword, run: () => searchJobTech({ keyword, maxDaysOld: op.maxAgeDays }) }));
  },

  adzuna: async ({ op, userId, eligibility, cursor }) => {
    const cred = await loadCredential(userId, "adzuna");
    if (!cred) return noKey("adzuna", "da Adzuna");
    const wanted = wantedCountries(op, [eligibility.residence ?? "BR"]);
    if (!wanted.length) return { status: "skipped", message: "A Adzuna pesquisa um país por vez: escolha os países desta operação." };
    const countries = wanted.map(adzunaCountry).filter((c): c is string => c !== null);
    if (!countries.length) return { status: "skipped", message: `A Adzuna não atende ${wanted.map((c) => countryName(c)).join(", ")}.` };
    const combos = op.keywords.flatMap((keyword) => countries.map((country) => ({ keyword, country })));
    return plan("adzuna", combos, cursor, own("adzuna", userId, cred.dailyLimit), (c) => ({
      describe: `${c.keyword} (${ADZUNA_COUNTRIES[c.country]!.iso})`,
      run: () => searchAdzuna({ ...c, where: op.cities.length === 1 ? op.cities[0] : null, maxDaysOld: op.maxAgeDays }, cred.secret),
    }));
  },

  jooble: async ({ op, userId, cursor }) => {
    const cred = await loadCredential(userId, "jooble");
    if (!cred) return noKey("jooble", "do Jooble");
    const host = cred.settings.host!;
    const hostCountry = joobleHostCountry(host);
    if (hostCountry && !wantedCountries(op, [hostCountry]).includes(hostCountry))
      return { status: "skipped", message: `Sua chave do Jooble é de ${host} (${countryName(hostCountry)}), país que esta operação não inclui.` };
    const locations = op.cities.length ? op.cities : [hostCountry ? countryName(hostCountry) : ""];
    const combos = op.keywords.flatMap((keyword) => locations.map((location) => ({ keyword, location })));
    return plan("jooble", combos, cursor, own("jooble", userId, cred.dailyLimit), (c) => ({
      describe: `${c.keyword}${c.location ? ` — ${c.location}` : ""}`,
      run: () => searchJooble(c, { apiKey: cred.secret.apiKey, host }),
    }));
  },
};

export const planQueries = (source: QuerySource, input: PlanInput): Promise<QueryPlan | NoQuery> => PLANNERS[source](input);
