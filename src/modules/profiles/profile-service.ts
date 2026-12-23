import { z } from "zod";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { encryptOptional } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { notify } from "@/modules/notifications/service";
import { storage } from "@/modules/documents/storage";
import { deletePrivateFeeds } from "@/modules/events/private-feeds";
import { giveBackAll } from "@/modules/oauth/tokens";
import { defaultResumeConfig } from "@/modules/resumes/config";
import { MAIN_RESUME_TITLE } from "@/modules/resumes/naming";
import { assertProfileOwner } from "./access";
import { piiContext } from "./aggregate";
import { labelFromName } from "./naming";
import { createProfileSchema, guardianSchema, personalSchema, preferencesSchema, profileSettingsSchema } from "./schemas";

export const MAX_PROFILES_PER_USER = 10;
export const GUARDIAN_CONSENT_VERSION = "2026-12";

export class ProfileLimitError extends Error {}

export async function createProfile(userId: string, input: z.output<typeof createProfileSchema>, meta: RequestMeta) {
  const count = await prisma.profile.count({ where: { userId } });
  if (count >= MAX_PROFILES_PER_USER) throw new ProfileLimitError(`Limite de ${MAX_PROFILES_PER_USER} perfis por conta.`);

  const profile = await prisma.$transaction(async (tx) => {
    const p = await tx.profile.create({
      data: {
        userId,
        label: input.label,
        relation: input.relation,
        personal: {
          create: {
            fullName: input.fullName,
            birthDate: input.birthDate,
            countryOfResidence: input.countryOfResidence,
            state: input.state,
            city: input.city,
          },
        },
        preferences: { create: {} },
        nationalities: { create: input.nationalities.map((countryCode, i) => ({ countryCode, isPrimary: i === 0 })) },
      },
    });
    await tx.resume.create({
      data: {
        profileId: p.id,
        title: MAIN_RESUME_TITLE,
        kind: "MASTER",
        language: "pt-BR",
        template: "PROFESSIONAL",
        config: defaultResumeConfig(),
      },
    });
    await tx.user.update({ where: { id: userId }, data: { activeProfileId: p.id } });
    return p;
  });

  await audit({ action: "profile.create", userId, profileId: profile.id, entityType: "profile", entityId: profile.id, ...meta });
  return profile;
}

export async function updatePersonal(
  userId: string,
  profileId: string,
  input: z.output<typeof personalSchema>,
  meta: RequestMeta,
) {
  const profile = await assertProfileOwner(userId, profileId);
  const { contactEmail, phone, address, translations, ...plain } = input;
  const data = {
    ...plain,
    contactEmailEnc: encryptOptional(contactEmail, piiContext(profileId, "contactEmail")),
    phoneEnc: encryptOptional(phone, piiContext(profileId, "phone")),
    addressEnc: encryptOptional(address, piiContext(profileId, "address")),
  };
  const previous = await prisma.personalInformation.findUnique({ where: { profileId }, select: { fullName: true } });
  // Quem nunca deu um apelido ao perfil vê o nome corrigido também no menu.
  const label = previous && profile.label === labelFromName(previous.fullName) ? labelFromName(input.fullName) : profile.label;
  await prisma.$transaction([
    prisma.personalInformation.upsert({
      where: { profileId },
      create: { profileId, ...data, translations: translations ?? Prisma.DbNull },
      update: { ...data, translations: translations ?? Prisma.DbNull },
    }),
    prisma.profile.update({ where: { id: profileId }, data: { label } }),
  ]);
  await audit({ action: "profile.update", userId, profileId, entityType: "personal", ...meta });
}

/**
 * Registra o responsável legal e a autorização para o tratamento dos dados do adolescente
 * (LGPD art. 14 e ECA). Gera um registro de consentimento versionado e auditável.
 */
export async function saveGuardian(userId: string, profileId: string, input: z.output<typeof guardianSchema>, meta: RequestMeta) {
  await assertProfileOwner(userId, profileId);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.personalInformation.update({
      where: { profileId },
      data: {
        guardianName: input.guardianName,
        guardianContactEnc: encryptOptional(input.guardianContact, piiContext(profileId, "guardianContact")),
        guardianConsentAt: now,
      },
    });
    await tx.consent.updateMany({
      where: { userId, profileId, kind: "guardian_authorization", revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.consent.create({
      data: {
        userId,
        profileId,
        kind: "guardian_authorization",
        version: GUARDIAN_CONSENT_VERSION,
        metadata: { guardianName: input.guardianName, ip: meta.ipAddress ?? null },
      },
    });
  });
  await audit({ action: "profile.guardian_consent", userId, profileId, entityType: "personal", metadata: { granted: true }, ...meta });
}

export async function revokeGuardianConsent(userId: string, profileId: string, meta: RequestMeta) {
  await assertProfileOwner(userId, profileId);
  const now = new Date();
  await prisma.$transaction([
    prisma.personalInformation.update({ where: { profileId }, data: { guardianConsentAt: null } }),
    prisma.consent.updateMany({
      where: { userId, profileId, kind: "guardian_authorization", revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  await audit({ action: "profile.guardian_consent", userId, profileId, entityType: "personal", metadata: { granted: false }, ...meta });
}

export async function updatePreferences(
  userId: string,
  profileId: string,
  input: z.output<typeof preferencesSchema>,
  meta: RequestMeta,
) {
  await assertProfileOwner(userId, profileId);
  const data = { ...input, relocationCountries: input.relocationCountries.map((c) => c.toUpperCase()) };
  await prisma.profilePreferences.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
  await audit({ action: "profile.update", userId, profileId, entityType: "preferences", ...meta });
}

export async function updateProfileSettings(
  userId: string,
  profileId: string,
  input: z.output<typeof profileSettingsSchema>,
  meta: RequestMeta,
) {
  await assertProfileOwner(userId, profileId);
  await prisma.profile.update({ where: { id: profileId }, data: input });
  await audit({ action: "profile.update", userId, profileId, entityType: "profile", ...meta });
}

export async function activateProfile(userId: string, profileId: string, meta: RequestMeta) {
  await assertProfileOwner(userId, profileId);
  await prisma.user.update({ where: { id: userId }, data: { activeProfileId: profileId } });
  await audit({ action: "profile.activate", userId, profileId, entityType: "profile", entityId: profileId, ...meta });
}

/** Abrir um perfil já é passar a usá-lo. Diferente da troca pelo menu, não vira registro de atividade. */
export async function followProfile(userId: string, profileId: string) {
  await assertProfileOwner(userId, profileId);
  await prisma.user.update({ where: { id: userId }, data: { activeProfileId: profileId } });
}

/** Exclusão definitiva: arquivos criptografados primeiro, depois o perfil (cascata no banco). */
export async function deleteProfile(userId: string, profileId: string, meta: RequestMeta) {
  const profile = await assertProfileOwner(userId, profileId);
  const [docs, sent] = await Promise.all([
    prisma.document.findMany({ where: { profileId }, select: { storageKey: true } }),
    prisma.applicationFile.findMany({ where: { profileId }, select: { storageKey: true } }),
  ]);
  for (const f of [...docs, ...sent]) {
    try {
      await storage().delete(f.storageKey);
    } catch (err) {
      logger.error({ err, storageKey: f.storageKey }, "falha ao remover arquivo do perfil");
    }
  }
  await deletePrivateFeeds({ id: profileId });
  await giveBackAll({ profileId });
  await prisma.profile.delete({ where: { id: profileId } });
  await audit({
    action: "profile.delete",
    userId,
    profileId,
    entityType: "profile",
    entityId: profileId,
    metadata: { label: profile.label, documents: docs.length },
    ...meta,
  });
  await notify({
    userId,
    kind: "profile",
    title: "Perfil excluído",
    body: `O perfil "${profile.label}" e todos os seus dados, currículos, documentos, candidaturas e eventos foram excluídos definitivamente.`,
  });
}
