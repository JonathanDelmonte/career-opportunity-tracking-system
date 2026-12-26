import type { ContractType, SalaryPeriod, WorkMode } from "@/generated/prisma/enums";
import { UNKNOWN_AREA } from "@/modules/sources/areas";
import { expandScope } from "@/modules/sources/location";
import { monthlyValue } from "@/modules/sources/salary";
import { normalizeText } from "@/modules/sources/text";
import { placeFilters, type PlaceFilter } from "./places";

/**
 * Filtro das buscas de vagas. Regra geral: informação ausente na vaga não elimina a vaga
 * (ex.: contrato não informado), exceto local e modalidade quando a pessoa restringiu países ou
 * pediu só trabalho remoto: aí "não identificado" não passa, para não encher a lista de ruído.
 * Quem muda uma regra aqui muda também `postingWhere` (filter.ts), a tradução delas para o banco.
 */

/** Campos da vaga usados no filtro e na elegibilidade (sem a descrição, salvo quando necessária). */
export interface PostingForMatch {
  id: string;
  canonicalId: string | null;
  source: string;
  title: string;
  company: string | null;
  tags: string[];
  description?: string | null;
  locationText: string | null;
  countryCodes: string[];
  remoteScope: string[];
  workMode: WorkMode | null;
  contractType: ContractType | null;
  seniority: string | null;
  category: string | null;
  area: string | null;
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
  schooling: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  visaSponsorship: boolean | null;
  postedAt: Date | null;
  expiresAt: Date | null;
  closedAt: Date | null;
}

export const POSTING_MATCH_SELECT = {
  id: true,
  canonicalId: true,
  source: true,
  title: true,
  company: true,
  tags: true,
  locationText: true,
  countryCodes: true,
  remoteScope: true,
  workMode: true,
  contractType: true,
  seniority: true,
  category: true,
  area: true,
  language: true,
  requiredLanguages: true,
  restrictions: true,
  schooling: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  visaSponsorship: true,
  postedAt: true,
  expiresAt: true,
  closedAt: true,
} as const;

export interface SearchCriteria {
  keywords: string[];
  excludedKeywords: string[];
  searchDescription: boolean;
  areas: string[];
  /** Países ou regiões ("EUROPE"). */
  countries: string[];
  /** Países ou regiões onde a pessoa não quer trabalhar. */
  excludedCountries: string[];
  /** Cidades ou estados do Brasil. Não valem para as remotas. */
  cities: string[];
  workModes: WorkMode[];
  contractTypes: ContractType[];
  seniorities: string[];
  languages: string[];
  salaryMin: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  maxAgeDays: number | null;
}

export interface PreparedCriteria extends SearchCriteria {
  keywordTokens: string[][];
  excludedTokens: string[][];
  places: PlaceFilter[];
  countrySet: Set<string>;
  excludedSet: Set<string>;
}

export function prepareCriteria(c: SearchCriteria): PreparedCriteria {
  const excludedSet = expandScope(c.excludedCountries);
  // "Europa" com o Reino Unido deixado de fora: vale a exclusão.
  const countrySet = new Set([...expandScope(c.countries)].filter((country) => !excludedSet.has(country)));
  const tokens = (list: string[]) => list.map((k) => normalizeText(k).split(" ").filter(Boolean)).filter((t) => t.length > 0);
  return {
    ...c,
    keywordTokens: tokens(c.keywords),
    excludedTokens: tokens(c.excludedKeywords),
    places: placeFilters(c.cities, countrySet),
    countrySet,
    excludedSet,
  };
}

function hasAllWords(text: string, words: string[]): boolean {
  const padded = ` ${text} `;
  return words.every((w) => padded.includes(` ${w} `));
}

export type MatchOutcome = { matched: true } | { matched: false; reason: string };

export interface MatchOptions {
  /** Busca sem palavras-chave: o anúncio precisa dizer a área, o contrato e o nível pedidos; "não informado" não passa. */
  explicit?: boolean;
}

const NO = (reason: string): MatchOutcome => ({ matched: false, reason });

/** A vaga atende aos critérios da busca? */
export function matchPosting(p: PostingForMatch, c: PreparedCriteria, now = new Date(), { explicit = false }: MatchOptions = {}): MatchOutcome {
  if (p.closedAt) return NO("encerrada");
  if (p.expiresAt && p.expiresAt < now) return NO("expirada");

  const title = normalizeText(p.title);
  const tags = normalizeText(p.tags.join(" "));
  const description = c.searchDescription ? normalizeText(p.description ?? "") : "";

  if (c.keywordTokens.length) {
    const hit = c.keywordTokens.some((words) => hasAllWords(title, words) || hasAllWords(tags, words) || (description && hasAllWords(description, words)));
    if (!hit) return NO("palavras-chave");
  }
  if (c.excludedTokens.some((words) => hasAllWords(title, words))) return NO("palavra excluída");

  if (c.workModes.length) {
    if (p.workMode) {
      if (!c.workModes.includes(p.workMode)) return NO("modalidade");
    } else if (!c.workModes.includes("ONSITE") && !c.workModes.includes("HYBRID")) {
      return NO("modalidade não informada");
    }
  }

  if (c.countrySet.size) {
    if (p.workMode === "REMOTE") {
      if (p.remoteScope.length && !p.remoteScope.includes("WORLDWIDE")) {
        const scope = expandScope(p.remoteScope);
        if (![...c.countrySet].some((country) => scope.has(country))) return NO("restrição de país da vaga remota");
      }
    } else {
      if (!p.countryCodes.length) return NO("local não identificado");
      if (!p.countryCodes.some((country) => c.countrySet.has(country))) return NO("país");
    }
  }

  if (c.excludedSet.size) {
    // Remota: de onde a empresa aceita quem trabalhe; presencial: onde fica. Sem saber o lugar, a vaga passa.
    const places = p.workMode !== "REMOTE" ? p.countryCodes : p.remoteScope.includes("WORLDWIDE") ? [] : [...expandScope(p.remoteScope)];
    if (places.length && places.every((country) => c.excludedSet.has(country))) return NO("país deixado de fora");
  }

  if (c.places.length && p.workMode !== "REMOTE") {
    const where = normalizeText(p.locationText);
    const inside = ({ names, country }: PlaceFilter) => names.some((name) => hasAllWords(where, name)) && (!country || !p.countryCodes.length || p.countryCodes.includes(country));
    if (!c.places.some(inside)) return NO("cidade");
  }

  const unfit = (value: string | null, wanted: readonly string[]) => wanted.length > 0 && (value ? !wanted.includes(value) : explicit);
  if (unfit(p.area === UNKNOWN_AREA ? null : p.area, c.areas)) return NO("área profissional");
  if (unfit(p.contractType, c.contractTypes)) return NO("tipo de contrato");
  if (unfit(p.seniority, c.seniorities)) return NO("senioridade");
  if (c.languages.length && p.language && !c.languages.includes(p.language)) return NO("idioma do anúncio");

  if (c.maxAgeDays && p.postedAt && p.postedAt.getTime() < now.getTime() - c.maxAgeDays * 86_400_000) return NO("publicada há muito tempo");

  if (c.salaryMin && (p.salaryMax ?? p.salaryMin)) {
    const sameCurrency = !c.salaryCurrency || !p.salaryCurrency || c.salaryCurrency === p.salaryCurrency;
    if (sameCurrency && c.salaryCurrency && p.salaryCurrency) {
      const offered = monthlyValue((p.salaryMax ?? p.salaryMin)!, p.salaryPeriod);
      const wanted = monthlyValue(c.salaryMin, c.salaryPeriod ?? "MONTH");
      if (offered !== null && wanted !== null && offered < wanted) return NO("salário abaixo do mínimo");
    }
  }
  return { matched: true };
}
