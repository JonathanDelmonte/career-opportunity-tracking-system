import { parsePhone, type PhoneParts } from "@/lib/phone";
import { deriveWorkRights, type WorkRightsSummary } from "@/modules/eligibility/work-rights";
import type { ProfileAggregate } from "@/modules/profiles/aggregate";

/**
 * Dados do perfil usados para preencher formulários. É só o que as perguntas comuns pedem: nada de
 * responsável legal, documentos ou observações internas.
 */
export interface FormFacts {
  fullName: string | null;
  firstName: string | null;
  lastName: string | null;
  preferredName: string | null;
  email: string | null;
  phone: PhoneParts | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  linkedin: string | null;
  github: string | null;
  portfolio: string | null;
  website: string | null;
  birthDate: Date | null;
  age: number | null;
  isMinor: boolean;
  nationalities: string[];
  workRights: WorkRightsSummary;
  salary: { min: number | null; max: number | null; currency: string; period: "HOUR" | "MONTH" | "YEAR" } | null;
  availableFrom: Date | null;
  openToRelocation: boolean;
  relocationCountries: string[];
  languages: { code: string; level: string }[];
  experiences: {
    type: string;
    title: string;
    organization: string;
    startDate: Date;
    endDate: Date | null;
    isCurrent: boolean;
    technologies: string[];
  }[];
  currentTitle: string | null;
  currentCompany: string | null;
}

const PAID = new Set(["EMPLOYMENT", "INTERNSHIP", "APPRENTICESHIP", "FREELANCE"]);

export function splitName(fullName: string): { first: string; last: string | null } {
  const parts = fullName.trim().split(/\s+/);
  return { first: parts[0] ?? "", last: parts.length > 1 ? parts.slice(1).join(" ") : null };
}

export function formFacts(p: ProfileAggregate): FormFacts {
  const per = p.personal;
  const name = per ? splitName(per.fullName) : null;
  const paid = p.experiences.filter((e) => PAID.has(e.type));
  // Emprego atual; sem um, o mais recente (os formulários pedem "atual ou último").
  const current = paid.find((e) => e.isCurrent) ?? paid[0] ?? null;
  const pref = p.preferences;
  return {
    fullName: per?.fullName ?? null,
    firstName: name?.first ?? null,
    lastName: name?.last ?? null,
    preferredName: per?.preferredName ?? null,
    email: per?.contactEmail ?? null,
    phone: parsePhone(per?.phone, per?.countryOfResidence),
    address: per?.address ?? null,
    city: per?.city ?? null,
    state: per?.state ?? null,
    country: per?.countryOfResidence ?? null,
    linkedin: per?.linkedinUrl ?? null,
    github: per?.githubUrl ?? null,
    portfolio: per?.portfolioUrl ?? null,
    website: per?.websiteUrl ?? null,
    birthDate: per?.birthDate ?? null,
    age: p.age,
    isMinor: p.isMinor,
    nationalities: p.nationalities.map((n) => n.countryCode),
    workRights: deriveWorkRights(p.nationalities, p.workAuthorizations),
    salary:
      pref && (pref.salaryMin || pref.salaryMax)
        ? { min: pref.salaryMin, max: pref.salaryMax, currency: pref.salaryCurrency ?? "BRL", period: pref.salaryPeriod ?? "MONTH" }
        : null,
    availableFrom: pref?.availableFrom ?? null,
    openToRelocation: pref?.openToRelocation ?? false,
    relocationCountries: pref?.relocationCountries ?? [],
    languages: p.languages.map((l) => ({ code: l.language, level: l.level })),
    experiences: p.experiences.map((e) => ({
      type: e.type,
      title: e.title,
      organization: e.organization,
      startDate: e.startDate,
      endDate: e.endDate,
      isCurrent: e.isCurrent,
      technologies: e.technologies,
    })),
    currentTitle: current?.title ?? null,
    currentCompany: current?.organization ?? null,
  };
}
