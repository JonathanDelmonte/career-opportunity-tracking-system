import "server-only";
import { countryName } from "@/lib/countries";
import { englishCityName } from "@/modules/events/places";
import { ADZUNA_COUNTRIES, adzunaCountry, searchAdzuna } from "@/modules/sources/connectors/adzuna";
import { searchHimalayas } from "@/modules/sources/connectors/himalayas";
import { searchJobicy } from "@/modules/sources/connectors/jobicy";
import { searchJobTech } from "@/modules/sources/connectors/jobtech";
import { joobleHostCountry, searchJooble } from "@/modules/sources/connectors/jooble";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { normalizeText } from "@/modules/sources/text";
import type { KeyedSource, QuerySource, RawPosting } from "@/modules/sources/types";
import { loadCredential } from "./credentials";
import type { SearchCriteria } from "./matching";
import { jobPlaceLabel, placesOf, wantedCountries, type JobPlace } from "./places";
import { termLanguage } from "./vocabulary";

/**
 * O que cada fonte de consulta tem a perguntar para uma busca: todas as combinações de palavras, países e
 * cidades. Uma operação faz algumas por execução, em rodízio; a pesquisa avulsa começa pelas mais promissoras.
 * Uma fonte nova entra aqui, no registro e no conector dela.
 */

/** O que uma busca pergunta às fontes: serve uma operação ou uma pesquisa avulsa. */
export type QuerySearch = Pick<SearchCriteria, "keywords" | "countries" | "excludedCountries" | "cities" | "maxAgeDays">;

export interface PlannedQuery {
  /** A mesma pergunta (palavras, lugar e prazo) tem sempre o mesmo id. */
  id: string;
  run: () => Promise<RawPosting[]>;
  describe: string;
}

/** Cota diária de uma fonte: da pessoa, quando há chave dela, ou da instalação. */
export interface Quota {
  scope: string;
  limit: number;
  /** Fonte da chave da pessoa usada nas consultas, se houver. */
  credential: KeyedSource | null;
}

export interface QuerySet extends Quota {
  /** Todas as combinações da busca, com as mais promissoras antes. */
  queries: PlannedQuery[];
}

export interface QueryPlan extends QuerySet {
  /** Posição do rodízio para a próxima execução. */
  next: number;
}

/** Fonte que fica de fora, com o motivo que aparece na tela e no histórico. */
export interface NoQuery {
  status: "not_configured" | "skipped" | "up_to_date";
  message: string;
}

export interface QueryInput {
  search: QuerySearch;
  userId: string;
  /** País onde a pessoa mora: vale quando a busca não diz lugar nenhum. */
  residence: string | null;
}

export interface PlanInput extends QueryInput {
  cursor: number;
  manual: boolean;
  now: Date;
}

/** Consultas por rodada. As demais combinações ficam para as rodadas seguintes. */
export const PER_RUN: Record<QuerySource, number> = { himalayas: 3, jobicy: 2, jobtech: 3, adzuna: 4, jooble: 3 };

/** Cota da instalação, para fontes sem chave. */
const shared = (source: QuerySource): Quota => ({ scope: `${source}:global`, limit: SOURCE_INFO[source].dailyLimit!, credential: null });
const own = (source: KeyedSource, userId: string, limit: number): Quota => ({ scope: `${source}:${userId}`, limit, credential: source });
const noKey = (name: string): NoQuery => ({ status: "not_configured", message: `Cadastre a chave gratuita ${name} em Configurações › Integrações.` });
const skipped = (message: string): NoQuery => ({ status: "skipped", message });
const idOf = (...parts: (string | number | null | undefined)[]) => parts.map((p) => (typeof p === "string" ? normalizeText(p) : (p ?? ""))).join("|");

/** Com mais lugares do que isto num país, a pergunta é pelo país inteiro, e o filtro do Farol escolhe. */
const PLACES_PER_COUNTRY = 3;

/**
 * Lugares da busca dentro de um país, escritos por `name`. `null` pergunta pelo país inteiro; a lista vazia quer
 * dizer que as cidades da busca ficam em outros.
 */
function placesIn(search: QuerySearch, country: string | null, name: (p: JobPlace) => string): (string | null)[] {
  const all = placesOf(search.cities);
  const here = all.filter((p) => !country || !p.country || p.country === country);
  if (all.length && !here.length) return [];
  return here.length && here.length <= PLACES_PER_COUNTRY ? here.map(name) : [null];
}

const localName = (p: JobPlace) => (p.country && p.country !== "BR" ? englishCityName(p.name, p.country) : p.name);

const SPEAKS_PORTUGUESE = new Set(["BR", "PT"]);
/** Um nome em português acha pouco num país que fala outra língua: essas combinações ficam para o fim. */
function promising<T extends { keyword: string }>(combos: T[], country: (combo: T) => string | null): T[] {
  const late = (c: T) => termLanguage(c.keyword) === "pt" && !SPEAKS_PORTUGUESE.has(country(c) ?? "");
  return [...combos.filter((c) => !late(c)), ...combos.filter(late)];
}

const SETS: Record<QuerySource, (input: QueryInput) => Promise<QuerySet | NoQuery>> = {
  himalayas: async ({ search, userId }) => {
    const cred = await loadCredential(userId, "himalayas");
    const quota = cred ? own("himalayas", userId, cred.dailyLimit) : shared("himalayas");
    const combos = promising(search.keywords.map((keyword) => ({ keyword })), () => null);
    return { ...quota, queries: combos.map(({ keyword }) => ({ id: idOf(keyword), describe: keyword, run: () => searchHimalayas({ keyword }, cred?.secret.apiKey ?? null) })) };
  },

  jobicy: async ({ search }) => {
    const combos = promising(search.keywords.map((keyword) => ({ keyword })), () => null);
    return { ...shared("jobicy"), queries: combos.map(({ keyword }) => ({ id: idOf(keyword), describe: keyword, run: () => searchJobicy(keyword) })) };
  },

  jobtech: async ({ search }) => {
    if (!wantedCountries(search).includes("SE")) return skipped("Esta fonte só tem vagas na Suécia, que não está nos países desta busca.");
    const combos = promising(search.keywords.map((keyword) => ({ keyword })), () => "SE");
    const maxDaysOld = search.maxAgeDays;
    return { ...shared("jobtech"), queries: combos.map(({ keyword }) => ({ id: idOf(keyword, maxDaysOld), describe: keyword, run: () => searchJobTech({ keyword, maxDaysOld }) })) };
  },

  adzuna: async ({ search, userId, residence }) => {
    const cred = await loadCredential(userId, "adzuna");
    if (!cred) return noKey("da Adzuna");
    const wanted = wantedCountries(search, [residence ?? "BR"]);
    if (!wanted.length) return skipped("A Adzuna pesquisa um país por vez: escolha os países desta busca.");
    const served = wanted.flatMap((iso) => ((country) => (country ? [{ iso, country }] : []))(adzunaCountry(iso)));
    if (!served.length) return skipped(wanted.length > 6 ? "A Adzuna não atende os países desta busca." : `A Adzuna não atende ${wanted.map((c) => countryName(c)).join(", ")}.`);
    const combos = search.keywords.flatMap((keyword) => served.flatMap((at) => placesIn(search, at.iso, localName).map((where) => ({ keyword, ...at, where }))));
    if (search.keywords.length && !combos.length) return skipped("As cidades desta busca ficam fora dos países que a Adzuna atende.");
    const maxDaysOld = search.maxAgeDays;
    return {
      ...own("adzuna", userId, cred.dailyLimit),
      queries: promising(combos, (c) => c.iso).map(({ keyword, country, where }) => ({
        id: idOf(keyword, country, where, maxDaysOld),
        describe: `${keyword} (${where ? `${where}, ` : ""}${ADZUNA_COUNTRIES[country]!.iso})`,
        run: () => searchAdzuna({ keyword, country, where, maxDaysOld }, cred.secret),
      })),
    };
  },

  jooble: async ({ search, userId }) => {
    const cred = await loadCredential(userId, "jooble");
    if (!cred) return noKey("do Jooble");
    const host = cred.settings.host!;
    const hostCountry = joobleHostCountry(host);
    const places = placesIn(search, hostCountry, (p) => (p.country === "BR" ? jobPlaceLabel(p) : localName(p)));
    if (!places.length || (hostCountry && !wantedCountries(search, [hostCountry]).includes(hostCountry)))
      return skipped(`Sua chave do Jooble é de ${host}${hostCountry ? ` (${countryName(hostCountry)}), país que esta busca não inclui` : ""}.`);
    const combos = search.keywords.flatMap((keyword) => places.map((place) => ({ keyword, location: place ?? (hostCountry ? countryName(hostCountry) : "") })));
    return {
      ...own("jooble", userId, cred.dailyLimit),
      queries: promising(combos, () => hostCountry).map(({ keyword, location }) => ({
        id: idOf(host, keyword, location),
        describe: `${keyword}${location ? ` — ${location}` : ""}`,
        run: () => searchJooble({ keyword, location }, { apiKey: cred.secret.apiKey, host }),
      })),
    };
  },
};

/** Todas as consultas que uma fonte tem para uma busca. */
export const allQueries = (source: QuerySource, input: QueryInput): Promise<QuerySet | NoQuery> => SETS[source](input);

/** As consultas de uma execução: um pedaço da lista, que anda a cada vez. */
export async function planQueries(source: QuerySource, input: PlanInput): Promise<QueryPlan | NoQuery> {
  // A documentação do Jobicy pede para evitar a virada da hora, quando a maioria dos programas consulta.
  if (source === "jobicy" && !input.manual && input.now.getUTCMinutes() < 5)
    return { status: "up_to_date", message: "A fonte pede para não ser consultada na virada da hora: fica para a próxima rodada." };
  const set = await allQueries(source, input);
  if ("status" in set) return set;
  const { queries } = set;
  const picked = Array.from({ length: Math.min(PER_RUN[source], queries.length) }, (_, i) => queries[(input.cursor + i) % queries.length]!);
  return { ...set, queries: picked, next: queries.length ? (input.cursor + picked.length) % queries.length : 0 };
}
