import { TRANSLATION_LANGS } from "@/lib/languages";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import { evaluateAllCategories, priorityCategoriesForAge, type EligibilityInput } from "@/modules/eligibility/minors";
import type { ProfileAggregate } from "./aggregate";

const HIGHER_LEVELS = new Set(["TECNOLOGO", "GRADUACAO", "POS_GRADUACAO", "MESTRADO", "DOUTORADO"]);
const SECONDARY_DONE = new Set(["MEDIO", "TECNICO", ...HIGHER_LEVELS]);

/** Entrada do motor de elegibilidade a partir dos dados reais do perfil (nunca do texto de vagas). */
export function eligibilityInputFor(p: ProfileAggregate, countryCode?: string): EligibilityInput {
  const regular = p.educations.filter((e) => e.level !== "CURSO_LIVRE" && e.level !== "OUTRO");
  const enrolled = regular.length ? regular.some((e) => e.status === "IN_PROGRESS") : null;
  const completedHighSchool = p.educations.some(
    (e) => (SECONDARY_DONE.has(e.level) && e.status === "COMPLETED") || (HIGHER_LEVELS.has(e.level) && e.status === "IN_PROGRESS"),
  );
  return {
    age: p.age,
    countryCode: countryCode ?? p.personal?.countryOfResidence ?? "BR",
    enrolled,
    completedHighSchool,
  };
}

export function eligibilityFor(p: ProfileAggregate, countryCode?: string) {
  const input = eligibilityInputFor(p, countryCode);
  return { input, results: evaluateAllCategories(input), priorities: priorityCategoriesForAge(p.age) };
}

export function workRightsFor(p: ProfileAggregate) {
  return deriveWorkRights(
    p.nationalities.map((n) => ({ countryCode: n.countryCode })),
    p.workAuthorizations.map((w) => ({ countryCode: w.countryCode, basis: w.basis, validUntil: w.validUntil, restrictions: w.restrictions })),
  );
}

/** Idiomas de tradução disponíveis (todos menos o idioma-base do perfil). */
export function translationLangsFor(p: { primaryLanguage: string }): string[] {
  return TRANSLATION_LANGS.filter((l) => l !== p.primaryLanguage);
}
