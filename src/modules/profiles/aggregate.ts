import { prisma } from "@/lib/db";
import { decryptOptional } from "@/lib/crypto";
import { calculateAge } from "@/lib/dates";
import { NotFoundError } from "./access";

export function piiContext(profileId: string, field: "contactEmail" | "phone" | "address" | "guardianContact"): string {
  return `PersonalInformation.${field}:${profileId}`;
}

/** Carrega o perfil completo, com dados pessoais descriptografados, idade calculada e coleções ordenadas. */
export async function loadProfileAggregate(userId: string, profileId: string) {
  const profile = await prisma.profile.findFirst({
    where: { id: profileId, userId },
    include: {
      personal: true,
      preferences: true,
      nationalities: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      workAuthorizations: { orderBy: { createdAt: "asc" } },
      educations: { orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: { sort: "desc", nulls: "last" } }] },
      experiences: {
        orderBy: [{ isCurrent: "desc" }, { startDate: "desc" }],
        include: { skills: { select: { id: true, name: true } } },
      },
      // Ordem de cadastro: é a ordem em que a pessoa listou (e a que o currículo usa por padrão).
      skills: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { _count: { select: { experiences: true, projects: true, certifications: true } } },
      },
      languages: { orderBy: [{ level: "desc" }, { language: "asc" }] },
      projects: {
        orderBy: [{ isOngoing: "desc" }, { startDate: { sort: "desc", nulls: "last" } }],
        include: { skills: { select: { id: true, name: true } } },
      },
      certifications: {
        orderBy: [{ issueDate: { sort: "desc", nulls: "last" } }],
        include: { skills: { select: { id: true, name: true } } },
      },
      instructions: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!profile) throw new NotFoundError("Perfil não encontrado");

  const p = profile.personal;
  const personal = p
    ? {
        ...p,
        contactEmail: decryptOptional(p.contactEmailEnc, piiContext(profileId, "contactEmail")),
        phone: decryptOptional(p.phoneEnc, piiContext(profileId, "phone")),
        address: decryptOptional(p.addressEnc, piiContext(profileId, "address")),
        guardianContact: decryptOptional(p.guardianContactEnc, piiContext(profileId, "guardianContact")),
      }
    : null;
  const age = p?.birthDate ? calculateAge(p.birthDate) : null;

  return { ...profile, personal, age, isMinor: age !== null && age < 18 };
}

export type ProfileAggregate = Awaited<ReturnType<typeof loadProfileAggregate>>;
