import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";

/** Versão vigente da política de privacidade (src/app/(public)/privacidade). Mudou? Todos aceitam de novo. */
export const PRIVACY_POLICY_VERSION = "2026-12-22";

/** O que mudou em relação à versão anterior, mostrado a quem já tinha aceitado uma versão antiga. */
export const PRIVACY_POLICY_CHANGES = [
  "Inclui as buscas de vagas, os alertas por e-mail e o registro de vagas por link, com o que cada um envia e recebe.",
  "Inclui o uso de inteligência artificial: só com a sua chave de API e a autorização de cada perfil, enviando apenas dados profissionais, nunca nome, contato, endereço, documentos ou data de nascimento.",
  "Informa que os provedores de IA ficam fora do Brasil (transferência internacional) e por quanto tempo o Farol guarda tarefas e registros de uso da IA.",
  "Inclui a leitura de currículo com IA na importação: quando você pede, o texto do arquivo vai ao provedor sem nome, contato, endereço, cidade, documentos, nascimento e links.",
] as const;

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
