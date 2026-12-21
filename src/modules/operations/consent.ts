import "server-only";
import { prisma } from "@/lib/db";
import { calculateAge } from "@/lib/dates";
import { audit, type RequestMeta } from "@/modules/audit/audit";

/**
 * Consentimento para buscas automáticas (LGPD, art. 7º, I; art. 14 para menores).
 * É por perfil: autorizar as buscas do próprio perfil não autoriza as de um familiar.
 * Revogar pausa na hora todas as buscas automáticas daquele perfil.
 */

export const AUTOMATED_SEARCH_KIND = "automated_search";
/** Muda quando o que a busca automática faz com os dados mudar; aí a pessoa autoriza de novo. */
export const AUTOMATED_SEARCH_VERSION = "2026-12";

/** O texto que a pessoa lê e aceita (o mesmo fica registrado no consentimento). */
export const AUTOMATED_SEARCH_TERMS =
  "Autorizo o Farol a executar automaticamente, a cada 30 minutos, as operações de busca ativas deste perfil: consultar as fontes escolhidas com as palavras-chave e os locais da operação (nenhum dado pessoal é enviado às fontes) e comparar as vagas com idade, país de residência, formação, cidadanias, autorizações de trabalho e idiomas do perfil, só dentro do Farol. Posso revogar quando quiser em Configurações › Privacidade, o que pausa as buscas automáticas do perfil.";

export async function hasAutomatedSearchConsent(userId: string, profileId: string): Promise<boolean> {
  const c = await prisma.consent.findFirst({
    where: { userId, profileId, kind: AUTOMATED_SEARCH_KIND, version: AUTOMATED_SEARCH_VERSION, revokedAt: null },
    select: { id: true },
  });
  return Boolean(c);
}

/**
 * Menor de idade sem a autorização do responsável registrada no perfil? Então não há busca
 * automática: o tratamento automatizado dos dados de adolescentes exige o melhor interesse
 * e o conhecimento do responsável (LGPD, art. 14).
 */
export async function minorWithoutGuardian(profileId: string): Promise<boolean> {
  const personal = await prisma.personalInformation.findUnique({ where: { profileId }, select: { birthDate: true, guardianConsentAt: true } });
  if (!personal?.birthDate) return false;
  return calculateAge(personal.birthDate) < 18 && !personal.guardianConsentAt;
}

export async function grantAutomatedSearch(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  if (await hasAutomatedSearchConsent(userId, profileId)) return;
  await prisma.consent.create({
    data: { userId, profileId, kind: AUTOMATED_SEARCH_KIND, version: AUTOMATED_SEARCH_VERSION, metadata: { terms: AUTOMATED_SEARCH_TERMS } },
  });
  await audit({ action: "consent.automated_search.grant", userId, profileId, metadata: { version: AUTOMATED_SEARCH_VERSION }, ...meta });
}

/** Revoga e pausa as buscas automáticas do perfil (as operações continuam salvas). */
export async function revokeAutomatedSearch(userId: string, profileId: string, meta: RequestMeta): Promise<number> {
  const now = new Date();
  const [, paused] = await prisma.$transaction([
    prisma.consent.updateMany({ where: { userId, profileId, kind: AUTOMATED_SEARCH_KIND, revokedAt: null }, data: { revokedAt: now } }),
    prisma.searchOperation.updateMany({ where: { profileId, profile: { userId }, autoRun: true }, data: { autoRun: false } }),
  ]);
  await audit({ action: "consent.automated_search.revoke", userId, profileId, metadata: { pausedOperations: paused.count }, ...meta });
  return paused.count;
}
