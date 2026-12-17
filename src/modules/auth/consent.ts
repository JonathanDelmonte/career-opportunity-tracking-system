import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";

/** Versão vigente da política de privacidade (src/app/(public)/privacidade). Mudou? Todos aceitam de novo. */
export const PRIVACY_POLICY_VERSION = "2026-12";

/** A pessoa aceitou a versão vigente da política e não revogou o aceite? */
export async function hasCurrentPrivacyConsent(userId: string): Promise<boolean> {
  const c = await prisma.consent.findFirst({
    where: { userId, kind: "privacy_policy", version: PRIVACY_POLICY_VERSION, revokedAt: null },
    select: { id: true },
  });
  return Boolean(c);
}

/** Registra o aceite feito pela própria pessoa (cadastro ou primeiro acesso de conta criada pelo administrador). */
export async function acceptPrivacyPolicy(userId: string, meta: RequestMeta): Promise<void> {
  if (await hasCurrentPrivacyConsent(userId)) return;
  await prisma.consent.create({ data: { userId, kind: "privacy_policy", version: PRIVACY_POLICY_VERSION } });
  await audit({ action: "consent.privacy_policy.accept", userId, metadata: { version: PRIVACY_POLICY_VERSION }, ...meta });
}
