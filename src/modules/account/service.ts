import "server-only";
import { prisma } from "@/lib/db";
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
 */
export async function exportAccountData(userId: string, meta: RequestMeta) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, email: true, name: true, role: true, createdAt: true, lastLoginAt: true, totpEnabledAt: true },
  });
  const profileIds = await prisma.profile.findMany({ where: { userId }, select: { id: true }, orderBy: { createdAt: "asc" } });
  const profiles = [];
  for (const { id } of profileIds) {
    const aggregate = await loadProfileAggregate(userId, id);
    const resumes = await prisma.resume.findMany({
      where: { profileId: id },
      orderBy: { createdAt: "asc" },
      include: { versions: { orderBy: { number: "asc" }, select: { number: true, label: true, origin: true, createdAt: true, content: true } } },
    });
    const documents = await prisma.document.findMany({
      where: { profileId: id },
      orderBy: { createdAt: "asc" },
      select: { id: true, kind: true, name: true, mimeType: true, sizeBytes: true, sha256: true, notes: true, createdAt: true },
    });
    const [operations, opportunities, alertInbox, analyses, coverLetters, answers, applicationData, eventData, marketPreference, marketReports, noticeChoices, oauthApps, externalAccounts] = await Promise.all([
      prisma.searchOperation.findMany({
        where: { profileId: id },
        orderBy: { createdAt: "asc" },
        omit: { leaseUntil: true, sourceState: true },
        include: { runs: { orderBy: { startedAt: "desc" }, take: 500, omit: { operationId: true, profileId: true } } },
      }),
      prisma.opportunityMatch.findMany({
        where: { profileId: id },
        orderBy: { firstMatchedAt: "asc" },
        omit: { profileId: true, eligibilityKey: true },
        include: {
          opportunity: {
            omit: { ownerProfileId: true, dedupKey: true, contentHash: true, canonicalId: true, feedKey: true, createdAt: true, updatedAt: true },
          },
        },
      }),
      // Sem o token (o banco só tem a impressão SHA-256 dele, que também fica de fora).
      prisma.emailAlertInbox.findUnique({ where: { profileId: id }, omit: { id: true, profileId: true, tokenHash: true } }),
      prisma.matchAnalysis.findMany({ where: { profileId: id }, orderBy: { createdAt: "asc" }, omit: { profileId: true, inputKey: true } }),
      prisma.coverLetter.findMany({ where: { profileId: id }, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
      prisma.answerBankEntry.findMany({ where: { profileId: id }, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
      exportApplications(userId, id),
      exportEvents(id),
      prisma.marketPreference.findUnique({ where: { profileId: id }, omit: { profileId: true } }),
      prisma.marketReport.findMany({ where: { profileId: id }, orderBy: { createdAt: "asc" }, omit: { profileId: true } }),
      prisma.profileNotices.findUnique({ where: { profileId: id }, select: { choices: true, updatedAt: true } }),
      // Contas do Google e da Microsoft: o estado de cada uma, sem a chave secreta nem os tokens.
      prisma.oAuthApp.findMany({ where: { profileId: id }, orderBy: { provider: "asc" }, select: { provider: true, clientId: true, createdAt: true, updatedAt: true } }),
      prisma.oAuthGrant.findMany({
        where: { profileId: id },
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
    ]);
    const { personal, ...rest } = aggregate;
    const cleanPersonal = personal
      ? Object.fromEntries(Object.entries(personal).filter(([k]) => !k.endsWith("Enc")))
      : null;
    profiles.push({ ...rest, personal: cleanPersonal, resumes, documents, operations, opportunities, alertInbox, analyses, coverLetters, answers, ...applicationData, ...eventData, marketPreference, marketReports, noticeChoices, oauthApps, externalAccounts });
  }
  const [sourceCredentials, aiCredentials, aiSettings, aiTasks, aiCalls, consents, notifications, noticeSettings, noticeDevices, telegram, auditLog] = await Promise.all([
    // Só o estado das chaves de API: o segredo criptografado nunca sai do banco.
    prisma.sourceCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, omit: { id: true, userId: true, secretEnc: true } }),
    prisma.aiCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, omit: { id: true, userId: true, secretEnc: true } }),
    prisma.aiSettings.findUnique({ where: { userId }, omit: { userId: true } }),
    prisma.aiTask.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, take: 5_000, omit: { userId: true, leaseUntil: true } }),
    prisma.aiCall.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, take: 20_000, omit: { userId: true, reservedMicroUsd: true } }),
    prisma.consent.findMany({ where: { userId }, orderBy: { grantedAt: "asc" } }),
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
      omit: { userId: true, dedupeKey: true },
      include: { deliveries: { select: { channel: true, digest: true, status: true, error: true, sentAt: true } } },
    }),
    prisma.noticeSettings.findUnique({ where: { userId }, omit: { userId: true } }),
    // Sem o endereço e as chaves de entrega: com eles, outra pessoa mandaria avisos para o aparelho.
    prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { label: true, service: true, createdAt: true, lastSentAt: true, lastError: true } }),
    prisma.telegramLink.findUnique({ where: { userId }, select: { botUsername: true, status: true, createdAt: true, lastSentAt: true, lastError: true } }),
    prisma.auditLog.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 5_000,
      select: { action: true, profileId: true, entityType: true, entityId: true, metadata: true, ipAddress: true, userAgent: true, createdAt: true },
    }),
  ]);
  await audit({ action: "account.export", userId, ...meta });
  return {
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
    sourceCredentials,
    aiCredentials,
    aiSettings,
    aiTasks,
    aiCalls,
    consents,
    profiles,
    notifications,
    notices: { settings: noticeSettings, devices: noticeDevices, telegram },
    auditLog,
  };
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
