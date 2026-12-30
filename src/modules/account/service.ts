import "server-only";
import { prisma } from "@/lib/db";
import { JsonList, JsonObject, jsonRows } from "@/lib/json-stream";
import { logger } from "@/lib/logger";
import { exportApplications } from "@/modules/applications/export";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { verifyPassword } from "@/modules/auth/password";
import { exportEvents } from "@/modules/events/export";
import { deletePrivateFeeds } from "@/modules/events/private-feeds";
import { storage } from "@/modules/documents/storage";
import { giveBackAll } from "@/modules/oauth/tokens";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";

export const ACCOUNT_DELETE_CONFIRMATION = "EXCLUIR";

/**
 * Exportação completa dos dados da conta (LGPD art. 18, II e V — acesso e portabilidade).
 * Dados criptografados são exportados já descriptografados, pois pertencem ao titular.
 * Arquivos enviados não entram no JSON (são listados com hash); cada um pode ser baixado em Documentos.
 * O documento é escrito aos poucos (`jsonStream`): cada lista só é lida do banco quando chega a vez dela.
 */
export async function exportAccountData(userId: string, meta: RequestMeta): Promise<JsonObject> {
  const [user, profiles] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true, name: true, role: true, createdAt: true, lastLoginAt: true, totpEnabledAt: true } }),
    prisma.profile.findMany({ where: { userId }, select: { id: true }, orderBy: { createdAt: "asc" } }),
  ]);
  await audit({ action: "account.export", userId, ...meta });
  return new JsonObject({
    format: "farol-export/1",
    exportedAt: new Date().toISOString(),
    notice:
      "Exportação gerada a pedido do titular. Senha, segredo do autenticador, códigos de recuperação, chaves de API das fontes e dos provedores de IA, tokens dos alertas por e-mail, das respostas das empresas e da extensão, o segredo do envio pelo Gmail, os endereços da assinatura do calendário e das agendas .ics, os endereços dos aparelhos que recebem avisos, o token e a conversa do Telegram e as chaves e autorizações das contas do Google e da Microsoft não são exportados. Os arquivos devem ser baixados um a um em Documentos e em cada candidatura.",
    account: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      twoFactorEnabled: Boolean(user.totpEnabledAt),
    },
    // Só o estado das chaves de API: o segredo criptografado nunca sai do banco.
    sourceCredentials: () => prisma.sourceCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, omit: { id: true, userId: true, secretEnc: true } }),
    aiCredentials: () => prisma.aiCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, omit: { id: true, userId: true, secretEnc: true } }),
    aiSettings: () => prisma.aiSettings.findUnique({ where: { userId }, omit: { userId: true } }),
    aiTasks: jsonRows(
      () => prisma.aiTask.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, take: 5_000, select: { id: true } }),
      (ids) => prisma.aiTask.findMany({ where: { id: { in: ids } }, omit: { userId: true, leaseUntil: true } }),
      200,
    ),
    aiCalls: () => prisma.aiCall.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, take: 20_000, omit: { userId: true, reservedMicroUsd: true } }),
    consents: () => prisma.consent.findMany({ where: { userId }, orderBy: { grantedAt: "asc" } }),
    profiles: new JsonList(async function* () {
      for (const { id } of profiles) yield [await exportProfile(userId, id)];
    }),
    notifications: () =>
      prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        omit: { userId: true, dedupeKey: true },
        include: { deliveries: { select: { channel: true, digest: true, status: true, error: true, sentAt: true } } },
      }),
    notices: new JsonObject({
      settings: () => prisma.noticeSettings.findUnique({ where: { userId }, omit: { userId: true } }),
      // Sem o endereço e as chaves de entrega: com eles, outra pessoa mandaria avisos para o aparelho.
      devices: () => prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { label: true, service: true, createdAt: true, lastSentAt: true, lastError: true } }),
      telegram: () => prisma.telegramLink.findUnique({ where: { userId }, select: { botUsername: true, status: true, createdAt: true, lastSentAt: true, lastError: true } }),
    }),
    auditLog: () =>
      prisma.auditLog.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 5_000,
        select: { action: true, profileId: true, entityType: true, entityId: true, metadata: true, ipAddress: true, userAgent: true, createdAt: true },
      }),
  });
}

async function exportProfile(userId: string, profileId: string): Promise<JsonObject> {
  const { personal, ...rest } = await loadProfileAggregate(userId, profileId);
  const where = { profileId };
  return new JsonObject({
    ...rest,
    personal: personal && Object.fromEntries(Object.entries(personal).filter(([k]) => !k.endsWith("Enc"))),
    resumes: () =>
      prisma.resume.findMany({
        where,
        orderBy: { createdAt: "asc" },
        include: { versions: { orderBy: { number: "asc" }, select: { number: true, label: true, origin: true, createdAt: true, downloadedAt: true, content: true } } },
      }),
    documents: () => prisma.document.findMany({ where, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, name: true, mimeType: true, sizeBytes: true, sha256: true, notes: true, createdAt: true } }),
    operations: () =>
      prisma.searchOperation.findMany({
        where,
        orderBy: { createdAt: "asc" },
        omit: { leaseUntil: true, sourceState: true },
        include: { runs: { orderBy: { startedAt: "desc" }, take: 500, omit: { operationId: true, profileId: true } } },
      }),
    opportunities: jsonRows(
      () => prisma.opportunityMatch.findMany({ where, orderBy: { firstMatchedAt: "asc" }, select: { id: true } }),
      (ids) =>
        prisma.opportunityMatch.findMany({
          where: { id: { in: ids } },
          omit: { profileId: true, eligibilityKey: true },
          include: { opportunity: { omit: { ownerProfileId: true, dedupKey: true, contentHash: true, canonicalId: true, feedKey: true, titleWords: true, tagWords: true, placeWords: true, descriptionWords: true, createdAt: true, updatedAt: true } } },
        }),
      200,
    ),
    // Sem o token (o banco só tem a impressão SHA-256 dele, que também fica de fora).
    alertInbox: () => prisma.emailAlertInbox.findUnique({ where, omit: { id: true, profileId: true, tokenHash: true } }),
    analyses: () => prisma.matchAnalysis.findMany({ where, orderBy: { createdAt: "asc" }, omit: { profileId: true, inputKey: true } }),
    coverLetters: () => prisma.coverLetter.findMany({ where, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
    answers: () => prisma.answerBankEntry.findMany({ where, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
    ...exportApplications(userId, profileId),
    ...exportEvents(profileId),
    marketPreference: () => prisma.marketPreference.findUnique({ where, omit: { profileId: true } }),
    marketReports: () => prisma.marketReport.findMany({ where, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
    noticeChoices: () => prisma.profileNotices.findUnique({ where, select: { choices: true, updatedAt: true } }),
    // Contas do Google e da Microsoft: o estado de cada uma, sem a chave secreta nem os tokens.
    oauthApps: () => prisma.oAuthApp.findMany({ where, orderBy: { provider: "asc" }, select: { provider: true, clientId: true, createdAt: true, updatedAt: true } }),
    externalAccounts: () =>
      prisma.oAuthGrant.findMany({
        where,
        orderBy: { createdAt: "asc" },
        select: {
          provider: true,
          purpose: true,
          scope: true,
          status: true,
          lastError: true,
          createdAt: true,
          calendar: { select: { includeApplications: true, reminders: true, goneAt: true, lastSyncAt: true, lastError: true, createdAt: true, entries: { orderBy: { endsAt: "asc" }, select: { uid: true, state: true, endsAt: true } } } },
        },
      }),
  });
}

export type DeleteAccountResult = { ok: true } | { ok: false; error: string; field?: "password" | "confirmation" };

/**
 * Exclusão definitiva da conta (LGPD art. 18, VI): remove perfis, currículos, documentos e candidaturas
 * (inclusive os arquivos criptografados), operações de busca, vagas encontradas e vagas de canais
 * privados, eventos salvos e privados, agendas, a assinatura do calendário, relatórios de mercado, chaves
 * de API, conexões da extensão e do Gmail, autorizações do Google e da Microsoft, alertas por e-mail, as
 * respostas das empresas reconhecidas, aparelhos e bot dos avisos, sessões, notificações, consentimentos e
 * o histórico de auditoria do titular. Fica apenas um registro anônimo de que uma conta foi excluída.
 */
export async function deleteAccount(userId: string, password: string, confirmation: string, _meta: RequestMeta): Promise<DeleteAccountResult> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, password))) return { ok: false, error: "Senha incorreta.", field: "password" };
  if (confirmation.trim().toUpperCase() !== ACCOUNT_DELETE_CONFIRMATION)
    return { ok: false, error: `Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar.`, field: "confirmation" };

  const [docs, sent] = await Promise.all([
    prisma.document.findMany({ where: { profile: { userId } }, select: { id: true, storageKey: true } }),
    prisma.applicationFile.findMany({ where: { profile: { userId } }, select: { id: true, storageKey: true } }),
  ]);
  const profiles = await prisma.profile.count({ where: { userId } });
  await deletePrivateFeeds({ userId });
  await giveBackAll({ profile: { userId } });
  await prisma.$transaction([prisma.auditLog.deleteMany({ where: { userId } }), prisma.user.delete({ where: { id: userId } })]);
  for (const f of [...docs, ...sent]) {
    await storage()
      .delete(f.storageKey)
      .catch((err) => logger.error({ err, fileId: f.id }, "falha ao remover arquivo na exclusão da conta"));
  }
  // Registro anônimo: sem usuário, IP ou navegador.
  await audit({ action: "account.delete", metadata: { profiles, documents: docs.length } });
  return { ok: true };
}
