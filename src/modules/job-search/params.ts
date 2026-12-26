import { flag, many, one, pageNumber, slugsFor, withParams, type SearchParams } from "@/lib/search-params";
import { isPlaceCode, STATE_CODE } from "@/modules/events/place-codes";
import { AD_LANGUAGE_CODES, CITIES_MAX, COUNTRIES_MAX, EXCLUDED_MAX, KEYWORDS_MAX } from "@/modules/operations/options";
import { CONTRACT_TYPES, WORK_MODES } from "@/modules/profiles/labels";
import { AREA_LABELS, AREAS, type Area } from "@/modules/sources/areas";
import { SENIORITIES, type Seniority } from "@/modules/sources/classify";
import { normalizeText } from "@/modules/sources/text";
import type { WorkMode } from "@/generated/prisma/enums";
import { EMPTY_SEARCH, type ContractType, type JobSearch } from "./criteria";

/** A pesquisa avulsa no endereço da página. Nada dela fica guardado no Farol. */

export interface JobView {
  criteria: JobSearch;
  /** A frase como foi escrita. */
  phrase: string;
  /** Incluir as vagas que não informam o contrato, o nível ou a área pedidos. */
  uninformed: boolean;
  page: number;
}

export const JOB_SEARCH_PATH = "/oportunidades/pesquisa";
export const PHRASE_MAX = 300;

/** "Finanças e contabilidade" → "financas". */
const areaSlugs = slugsFor(Object.fromEntries(AREAS.map((area) => [area, normalizeText(AREA_LABELS[area]).split(" ")[0]!])) as Record<Area, string>);
const contractSlugs = slugsFor<ContractType>({
  CLT: "clt",
  PJ: "pj",
  INTERNSHIP: "estagio",
  APPRENTICESHIP: "jovem-aprendiz",
  TRAINEE: "trainee",
  TEMPORARY: "temporario",
  FREELANCE: "freelance",
  VOLUNTEER: "voluntariado",
  FIXED_TERM: "prazo-determinado",
  PERMANENT: "efetivo",
});
const levelSlugs = slugsFor<Seniority>({ INTERN: "estagio", APPRENTICE: "aprendiz", TRAINEE: "trainee", JUNIOR: "junior", MID: "pleno", SENIOR: "senior", LEAD: "lideranca" });
const modeSlugs = slugsFor<WorkMode>({ ONSITE: "presencial", HYBRID: "hibrido", REMOTE: "remoto" });
/** Os valores que os campos do formulário enviam. */
export const JOB_SLUGS = { area: areaSlugs.slug, contract: contractSlugs.slug, level: levelSlugs.slug, mode: modeSlugs.slug };

export function parseJobParams(sp: SearchParams): JobView {
  /** Na ordem da lista do Farol, qualquer que seja a do endereço. */
  const pick = <K extends string>(key: string, all: readonly K[], fromSlug: (slug: string) => K | undefined): K[] => {
    const chosen = new Set(many(sp, key, 30).map(fromSlug));
    return all.filter((value) => chosen.has(value));
  };
  const countries = (key: string) => [...new Set(many(sp, key, COUNTRIES_MAX, 14).map((c) => c.toUpperCase()))].filter((c) => isPlaceCode(c) && !STATE_CODE.test(c));
  const days = Number(one(sp, "dias"));
  return {
    criteria: {
      keywords: many(sp, "palavras", KEYWORDS_MAX),
      excludedKeywords: many(sp, "sem", EXCLUDED_MAX),
      searchDescription: flag(sp, "descricao"),
      areas: pick("area", AREAS, areaSlugs.fromSlug),
      countries: countries("pais"),
      excludedCountries: countries("fora"),
      cities: many(sp, "cidade", CITIES_MAX),
      workModes: pick("modo", WORK_MODES, modeSlugs.fromSlug),
      contractTypes: pick("tipo", CONTRACT_TYPES, contractSlugs.fromSlug),
      seniorities: pick("nivel", SENIORITIES, levelSlugs.fromSlug),
      languages: many(sp, "idioma", 10).filter((l) => AD_LANGUAGE_CODES.includes(l)),
      maxAgeDays: Number.isInteger(days) && days >= 1 && days <= 365 ? days : null,
    },
    phrase: one(sp, "q").slice(0, PHRASE_MAX),
    uninformed: flag(sp, "todas"),
    page: pageNumber(sp),
  };
}

/** Endereço de uma pesquisa. O que está vazio fica de fora. */
export function jobSearchHref(view: Partial<Omit<JobView, "criteria">> & { criteria?: Partial<JobSearch> }, path = JOB_SEARCH_PATH): string {
  const c = { ...EMPTY_SEARCH, ...view.criteria };
  const params = new URLSearchParams();
  const put = (key: string, values: readonly string[]) => values.length && params.set(key, values.join(";"));
  if (view.phrase) params.set("q", view.phrase);
  put("palavras", c.keywords);
  put("sem", c.excludedKeywords);
  if (c.searchDescription) params.set("descricao", "1");
  put("area", AREAS.filter((a) => c.areas.includes(a)).map(areaSlugs.slug));
  put("tipo", c.contractTypes.map(contractSlugs.slug));
  put("nivel", SENIORITIES.filter((l) => c.seniorities.includes(l)).map(levelSlugs.slug));
  put("modo", c.workModes.map(modeSlugs.slug));
  put("cidade", c.cities);
  put("pais", c.countries);
  put("fora", c.excludedCountries);
  put("idioma", c.languages);
  if (c.maxAgeDays) params.set("dias", String(c.maxAgeDays));
  if (view.uninformed) params.set("todas", "1");
  if (view.page && view.page > 1) params.set("p", String(view.page));
  return withParams(path, params);
}
