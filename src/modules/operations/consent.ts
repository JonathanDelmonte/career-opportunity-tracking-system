import "server-only";
import { prisma } from "@/lib/db";
import { calculateAge } from "@/lib/dates";
import type { OperationKind } from "@/generated/prisma/enums";
import { audit, type RequestMeta } from "@/modules/audit/audit";

/**
 * Consentimento para buscas automáticas (LGPD, art. 7º, I; art. 14 para menores).
 * É por perfil: autorizar as buscas do próprio perfil não autoriza as de um familiar.
 * Vagas e eventos têm autorizações separadas, porque fazem coisas diferentes com os dados.
 * Revogar pausa na hora todas as buscas automáticas daquele tipo no perfil.
 */

interface SearchConsent {
  kind: string;
  /** Muda quando o que a busca automática faz com os dados mudar; aí a pessoa autoriza de novo. */
  version: string;
  /** O texto que a pessoa lê e aceita (o mesmo fica registrado no consentimento). */
  terms: string;
}

const JOB_TERMS =
  "Autorizo o Farol a executar automaticamente, a cada 30 minutos, as operações de busca ativas deste perfil: consultar as fontes escolhidas com as palavras-chave e os locais da operação (nenhum dado pessoal é enviado às fontes) e comparar as vagas com idade, país de residência, formação, cidadanias, autorizações de trabalho e idiomas do perfil, só dentro do Farol. Posso revogar quando quiser em Configurações › Privacidade, o que pausa as buscas automáticas do perfil.";

const EVENT_TERMS =
  "Autorizo o Farol a executar automaticamente as operações de eventos ativas deste perfil, na frequência que eu escolher em cada uma: consultar as fontes de eventos com os assuntos, as palavras, os lugares e o período da operação (nenhum dado pessoal é enviado às fontes), guardar o que combina e me avisar do que é novo. Nas operações em que eu marcar a busca na web, o texto da busca vai para a Tavily com a minha chave, gasta os meus créditos e, com a IA autorizada neste perfil, ela lê as páginas encontradas. Posso revogar quando quiser em Configurações › Privacidade, o que pausa as operações de eventos do perfil.";

export const SEARCH_CONSENTS: Record<OperationKind, SearchConsent> = {
  JOBS: { kind: "automated_search", version: "2026-12", terms: JOB_TERMS },
  EVENTS: { kind: "automated_event_search", version: "2026-12", terms: EVENT_TERMS },
};

export async function hasAutomatedSearchConsent(userId: string, profileId: string, operation: OperationKind = "JOBS"): Promise<boolean> {
  const { kind, version } = SEARCH_CONSENTS[operation];
  const c = await prisma.consent.findFirst({ where: { userId, profileId, kind, version, revokedAt: null }, select: { id: true } });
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

export async function grantAutomatedSearch(userId: string, profileId: string, meta: RequestMeta, operation: OperationKind = "JOBS"): Promise<void> {
  if (await hasAutomatedSearchConsent(userId, profileId, operation)) return;
  const { kind, version, terms } = SEARCH_CONSENTS[operation];
  await prisma.consent.create({ data: { userId, profileId, kind, version, metadata: { terms } } });
  await audit({ action: "consent.automated_search.grant", userId, profileId, metadata: { kind, version }, ...meta });
}

/** Revoga e pausa as buscas automáticas daquele tipo no perfil (as operações continuam salvas). */
export async function revokeAutomatedSearch(userId: string, profileId: string, meta: RequestMeta, operation: OperationKind = "JOBS"): Promise<number> {
  const { kind } = SEARCH_CONSENTS[operation];
  const [, paused] = await prisma.$transaction([
    prisma.consent.updateMany({ where: { userId, profileId, kind, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.searchOperation.updateMany({ where: { profileId, profile: { userId }, kind: operation, autoRun: true }, data: { autoRun: false } }),
  ]);
  await audit({ action: "consent.automated_search.revoke", userId, profileId, metadata: { kind, pausedOperations: paused.count }, ...meta });
  return paused.count;
}
