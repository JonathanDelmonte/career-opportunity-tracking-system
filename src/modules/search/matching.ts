import type { ContractType, SalaryPeriod, WorkMode } from "@/generated/prisma/enums";
import { expandScope } from "@/modules/sources/location";
import { monthlyValue } from "@/modules/sources/salary";
import { normalizeText } from "@/modules/sources/text";

/**
 * Filtro das operações. Regra geral: informação ausente na vaga não elimina a vaga
 * (ex.: contrato não informado), exceto local e modalidade quando a pessoa restringiu países ou
 * pediu só trabalho remoto — aí "não identificado" não passa, para não encher a lista de ruído.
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
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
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
  language: true,
  requiredLanguages: true,
  restrictions: true,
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
  countries: string[];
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
  cityKeys: string[];
  countrySet: Set<string>;
}

export function prepareCriteria(c: SearchCriteria): PreparedCriteria {
  const tokens = (list: string[]) => list.map((k) => normalizeText(k).split(" ").filter(Boolean)).filter((t) => t.length > 0);
  return {
    ...c,
    keywordTokens: tokens(c.keywords),
    excludedTokens: tokens(c.excludedKeywords),
    cityKeys: c.cities.map(normalizeText).filter(Boolean),
    countrySet: new Set(c.countries),
  };
}

function hasAllWords(text: string, words: string[]): boolean {
  const padded = ` ${text} `;
  return words.every((w) => padded.includes(` ${w} `));
}

export type MatchOutcome = { matched: true } | { matched: false; reason: string };

const NO = (reason: string): MatchOutcome => ({ matched: false, reason });

/** A vaga atende aos critérios da operação? */
export function matchPosting(p: PostingForMatch, c: PreparedCriteria, now = new Date()): MatchOutcome {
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

  if (c.cityKeys.length && p.workMode !== "REMOTE") {
    const where = normalizeText(p.locationText ?? "");
    if (!c.cityKeys.some((city) => hasAllWords(where, city.split(" ")))) return NO("cidade");
  }

  if (c.contractTypes.length && p.contractType && !c.contractTypes.includes(p.contractType)) return NO("tipo de contrato");
  if (c.seniorities.length && p.seniority && !c.seniorities.includes(p.seniority)) return NO("senioridade");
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
