import "server-only";
import { prisma } from "@/lib/db";
import { calculateAge } from "@/lib/dates";
import { contextKey, type LanguageLevelCode, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { studiesOf } from "@/modules/eligibility/studies";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import type { Prisma } from "@/generated/prisma/client";

const PROFILE_SELECT = {
  primaryLanguage: true,
  personal: { select: { birthDate: true, countryOfResidence: true } },
  educations: { select: { level: true, status: true } },
  nationalities: { select: { countryCode: true } },
  workAuthorizations: { select: { countryCode: true, basis: true, validUntil: true, restrictions: true } },
  languages: { select: { language: true, level: true } },
} as const satisfies Prisma.ProfileSelect;

/**
 * Entradas da elegibilidade a partir dos dados reais do perfil (sem descriptografar dados pessoais:
 * só data de nascimento, país de residência, formação, cidadanias, autorizações e idiomas).
 */
export async function eligibilityContextFor(profileId: string): Promise<ProfileEligibilityContext> {
  return toContext(await prisma.profile.findUniqueOrThrow({ where: { id: profileId }, select: PROFILE_SELECT }));
}

/** O mesmo, só para perfil desta conta: nulo quando não é. */
export async function ownEligibilityContext(userId: string, profileId: string): Promise<ProfileEligibilityContext | null> {
  const profile = await prisma.profile.findUnique({ where: { id: profileId, userId }, select: PROFILE_SELECT });
  return profile && toContext(profile);
}

function toContext(profile: Prisma.ProfileGetPayload<{ select: typeof PROFILE_SELECT }>): ProfileEligibilityContext {
  const languages: Record<string, LanguageLevelCode> = {};
  const primary = profile.primaryLanguage.slice(0, 2).toLowerCase();
  if (primary) languages[primary] = "NATIVE";
  for (const l of profile.languages) languages[l.language.slice(0, 2).toLowerCase()] = l.level as LanguageLevelCode;

  const base = {
    age: profile.personal?.birthDate ? calculateAge(profile.personal.birthDate) : null,
    studies: studiesOf(profile.educations),
    residence: profile.personal?.countryOfResidence ?? null,
    rights: deriveWorkRights(
      profile.nationalities.map((n) => ({ countryCode: n.countryCode })),
      profile.workAuthorizations.map((w) => ({ countryCode: w.countryCode, basis: w.basis, validUntil: w.validUntil, restrictions: w.restrictions })),
    ),
    languages,
  };
  return { ...base, key: contextKey(base) };
}
