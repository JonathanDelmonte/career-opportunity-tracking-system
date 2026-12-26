import { TRANSLATION_LANGS } from "@/lib/languages";
import { evaluateAllCategories, priorityCategoriesForAge, type EligibilityInput } from "@/modules/eligibility/minors";
import { finishedHighSchool, isEnrolled, studiesOf } from "@/modules/eligibility/studies";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import type { ProfileAggregate } from "./aggregate";

/** Entrada do motor de elegibilidade a partir dos dados reais do perfil (nunca do texto de vagas). */
export function eligibilityInputFor(p: ProfileAggregate, countryCode?: string): EligibilityInput {
  const studies = studiesOf(p.educations);
  return {
    age: p.age,
    countryCode: countryCode ?? p.personal?.countryOfResidence ?? "BR",
    enrolled: isEnrolled(studies),
    completedHighSchool: finishedHighSchool(studies),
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
