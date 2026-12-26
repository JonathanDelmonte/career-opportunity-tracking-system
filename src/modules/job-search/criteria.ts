import { placeCodeLabel } from "@/modules/events/place-codes";
import { AD_LANGUAGES, KEYWORDS_MAX } from "@/modules/operations/options";
import { CONTRACT_TYPE_LABELS, WORK_MODE_LABELS } from "@/modules/profiles/labels";
import type { SearchCriteria } from "@/modules/search/matching";
import { areaWords, interleave, termLanguage } from "@/modules/search/vocabulary";
import { areaLabel } from "@/modules/sources/areas";
import { SENIORITY_LABELS, type Seniority } from "@/modules/sources/classify";

/** O que uma pesquisa avulsa procura: o mesmo que uma operação, menos o salário, que poucos anúncios informam. */
export type JobSearch = Omit<SearchCriteria, "salaryMin" | "salaryCurrency" | "salaryPeriod">;
export type ContractType = keyof typeof CONTRACT_TYPE_LABELS;

export const EMPTY_SEARCH: JobSearch = {
  keywords: [],
  excludedKeywords: [],
  searchDescription: false,
  areas: [],
  countries: [],
  excludedCountries: [],
  cities: [],
  workModes: [],
  contractTypes: [],
  seniorities: [],
  languages: [],
  maxAgeDays: null,
};

export const toCriteria = (search: JobSearch): SearchCriteria => ({ ...search, salaryMin: null, salaryCurrency: null, salaryPeriod: null });

/** Diz o que procurar. Só com lugar, data ou idioma, não há o que perguntar às fontes. */
export const hasSubject = (s: JobSearch) => s.keywords.length + s.areas.length + s.contractTypes.length + s.seniorities.length > 0;
export const isBlank = (s: JobSearch) => !hasSubject(s) && !s.maxAgeDays && s.countries.length + s.excludedCountries.length + s.cities.length + s.workModes.length + s.excludedKeywords.length + s.languages.length === 0;

/** Contratos que também são um nível. */
export const LEVEL_OF: Partial<Record<ContractType, Seniority>> = { INTERNSHIP: "INTERN", APPRENTICESHIP: "APPRENTICE", TRAINEE: "TRAINEE" };

/** Como cada nível ou contrato aparece nos títulos, em português e em inglês. "%" é a vaga. */
const LEVEL_TITLES: Partial<Record<string, [pt: string, en: string]>> = {
  INTERN: ["estágio %", "% intern"],
  APPRENTICE: ["jovem aprendiz %", "% apprentice"],
  TRAINEE: ["trainee %", "% trainee"],
  JUNIOR: ["% júnior", "junior %"],
  MID: ["% pleno", "%"],
  SENIOR: ["% sênior", "senior %"],
  FREELANCE: ["% freelance", "freelance %"],
  TEMPORARY: ["% temporário", "temporary %"],
  VOLUNTEER: ["% voluntário", "volunteer %"],
};

/**
 * As palavras que vão às fontes. Elas devolvem só o começo de cada resultado, então o nível pedido vai junto; e
 * uma busca só por área ou por contrato vira os nomes mais comuns deles.
 */
export function sourceWords(s: JobSearch): string[] {
  const subjects = s.keywords.length ? s.keywords : interleave(s.areas.map((a) => [...areaWords(a)]));
  const levels = [...new Set([...s.contractTypes.map((c) => LEVEL_OF[c] ?? c), ...s.seniorities])].flatMap((level) => (LEVEL_TITLES[level] ? [LEVEL_TITLES[level]] : []));
  if (!levels.length) return subjects;
  const titled = (subject: string) => {
    const language = subject ? termLanguage(subject) : null;
    return levels.flatMap(([pt, en]) => (language === "pt" ? [pt] : language === "en" ? [en] : [pt, en]).map((title) => title.replace("%", subject).trim()));
  };
  return interleave([(subjects.length ? subjects : [""]).flatMap(titled)]).slice(0, KEYWORDS_MAX);
}

const levelLabel = (level: string) => SENIORITY_LABELS[level as Seniority] ?? level;

/** Um filtro em vigor, com a pesquisa sem ele. */
export interface JobFilter {
  label: string;
  without: JobSearch;
}

/** O que a pesquisa pede, filtro por filtro. "Estágio" como contrato e como nível aparece uma vez só. */
export function searchFilters(s: JobSearch): JobFilter[] {
  const drop = <K extends keyof JobSearch>(key: K, value: string): JobSearch => ({ ...s, [key]: (s[key] as string[]).filter((x) => x !== value) });
  const list = <K extends "keywords" | "excludedKeywords" | "areas" | "cities" | "countries" | "excludedCountries" | "workModes" | "languages">(key: K, label: (value: JobSearch[K][number]) => string): JobFilter[] =>
    (s[key] as JobSearch[K][number][]).map((x) => ({ label: label(x), without: drop(key, x) }));
  const kinds = new Map<string, JobSearch>();
  for (const x of s.contractTypes) kinds.set(CONTRACT_TYPE_LABELS[x], drop("contractTypes", x));
  for (const x of s.seniorities) {
    const contract = kinds.get(levelLabel(x));
    kinds.set(levelLabel(x), contract ? { ...contract, seniorities: s.seniorities.filter((y) => y !== x) } : drop("seniorities", x));
  }
  return [
    // As demais palavras costumam ser a primeira em outra língua ou escritas de outro jeito.
    ...(s.keywords.length > 3 ? [{ label: `${s.keywords[0]} e termos parecidos`, without: { ...s, keywords: [], searchDescription: false } }] : list("keywords", (x) => `“${x}”`)),
    ...(s.searchDescription ? [{ label: "Também na descrição", without: { ...s, searchDescription: false } }] : []),
    ...list("areas", areaLabel),
    ...[...kinds].map(([label, without]) => ({ label, without })),
    ...list("cities", (x) => x),
    ...list("countries", placeCodeLabel),
    ...list("workModes", (x) => WORK_MODE_LABELS[x]),
    ...(s.maxAgeDays ? [{ label: s.maxAgeDays === 1 ? "Publicadas desde ontem" : `Publicadas há até ${s.maxAgeDays} dias`, without: { ...s, maxAgeDays: null } }] : []),
    ...list("languages", (x) => `Anúncio em ${AD_LANGUAGES.find((l) => l.value === x)?.label.toLowerCase() ?? x}`),
    ...list("excludedCountries", (x) => `Fora: ${placeCodeLabel(x)}`),
    ...list("excludedKeywords", (x) => `Sem “${x}”`),
  ];
}

/** "Estágio · Marketing e comunicação · Curitiba": nome sugerido para a operação que nasce de uma pesquisa. */
export function searchTitle(s: JobSearch): string {
  const some = (items: string[]) => (items.length > 2 ? `${items.slice(0, 2).join(", ")} e mais ${items.length - 2}` : items.join(", "));
  const kinds = [...new Set([...s.contractTypes.map((x) => CONTRACT_TYPE_LABELS[x]), ...s.seniorities.map(levelLabel)])];
  const parts = [
    some(kinds),
    s.keywords[0] ?? some(s.areas.map(areaLabel)),
    some([...s.cities, ...s.countries.map(placeCodeLabel)]),
    s.workModes.length === 1 ? WORK_MODE_LABELS[s.workModes[0]!].toLowerCase() : "",
  ].filter(Boolean);
  return parts.join(" · ").replace(/^./, (x) => x.toUpperCase());
}
