import { prisma } from "@/lib/db";
import { decryptField, encryptField, isEncryptedWithPreviousKey } from "@/lib/crypto";
import { isLegacyRecoveryHash, totpSecretContext } from "@/modules/auth/totp";
import { storage } from "@/modules/documents/storage";
import { piiContext } from "@/modules/profiles/aggregate";
import { credentialContext } from "@/modules/search/credential-context";
import { aiCredentialContext } from "@/modules/ai/credential-context";
import { agendaContext } from "@/modules/events/crypto-context";
import { pushDeviceContext, telegramChatContext, telegramTokenContext } from "@/modules/notifications/crypto-context";
import { oauthAppContext, oauthTokenContext } from "@/modules/oauth/crypto-context";
import { replyContext } from "@/modules/replies/crypto-context";
import { answerContext, emailDraftContext, senderSecretContext, submissionAnswersContext, submissionEmailContext } from "@/modules/applications/crypto-context";
import { platformSecretContext } from "./secret-context";

/**
 * Rotação da MASTER_KEY — recriptografa com a chave atual tudo o que ainda está com a anterior.
 *
 * Inventário do que é criptografado (manter atualizado ao criar novos campos *Enc):
 *  - PersonalInformation: contactEmailEnc, phoneEnc, addressEnc, guardianContactEnc
 *  - User: totpSecretEnc
 *  - SourceCredential: secretEnc (chaves de API das fontes de vagas e de eventos)
 *  - AiCredential: secretEnc (chaves de API dos provedores de IA)
 *  - Application: emailDraftEnc; ApplicationAnswer: answerEnc
 *  - ApplicationSubmission: emailEnc, answersEnc
 *  - EmailSender: secretEnc (assinatura do script de envio)
 *  - CompanyReply: contentEnc (respostas das empresas reconhecidas no e-mail)
 *  - EventAgenda: urlEnc (endereço de calendário .ics)
 *  - PushDevice: subscriptionEnc; TelegramLink: tokenEnc, chatEnc (avisos fora do Farol)
 *  - OAuthApp: secretEnc; OAuthGrant: refreshTokenEnc, accessTokenEnc (contas ligadas por OAuth)
 *  - PlatformSecret: valueEnc (chaves que assinam os avisos)
 *  - Arquivos de Document e de ApplicationFile no armazenamento
 *
 * Idempotente: pode rodar quantas vezes for preciso. Só remova MASTER_KEY_PREVIOUS depois de
 * um relatório sem pendências.
 */

const PII_FIELDS = ["contactEmail", "phone", "address", "guardianContact"] as const;
type PiiColumn = `${(typeof PII_FIELDS)[number]}Enc`;

export interface RotationReport {
  dryRun: boolean;
  /** Campos criptografados no banco: total, ainda com a chave anterior, recriptografados agora. */
  fields: { total: number; pending: number; reencrypted: number };
  files: { total: number; pending: number; reencrypted: number; failed: string[] };
  /** Contas com códigos de recuperação no formato antigo (atrelado à chave): gerar novos antes de remover a chave anterior. */
  legacyRecoveryCodeAccounts: number;
}

export async function reencryptWithCurrentKey({ dryRun }: { dryRun: boolean }): Promise<RotationReport> {
  const report: RotationReport = {
    dryRun,
    fields: { total: 0, pending: 0, reencrypted: 0 },
    files: { total: 0, pending: 0, reencrypted: 0, failed: [] },
    legacyRecoveryCodeAccounts: 0,
  };

  const personal = await prisma.personalInformation.findMany({
    select: { profileId: true, contactEmailEnc: true, phoneEnc: true, addressEnc: true, guardianContactEnc: true },
  });
  for (const row of personal) {
    const data: Partial<Record<PiiColumn, string>> = {};
    for (const field of PII_FIELDS) {
      const column: PiiColumn = `${field}Enc`;
      const value = row[column];
      if (!value) continue;
      report.fields.total++;
      if (!isEncryptedWithPreviousKey(value)) continue;
      report.fields.pending++;
      const context = piiContext(row.profileId, field);
      data[column] = encryptField(decryptField(value, context), context);
    }
    const changed = Object.keys(data).length;
    if (!dryRun && changed > 0) {
      await prisma.personalInformation.update({ where: { profileId: row.profileId }, data });
      report.fields.reencrypted += changed;
    }
  }

  const users = await prisma.user.findMany({ select: { id: true, totpSecretEnc: true, totpRecoveryCodes: true } });
  for (const user of users) {
    if (user.totpRecoveryCodes.some(isLegacyRecoveryHash)) report.legacyRecoveryCodeAccounts++;
    if (!user.totpSecretEnc) continue;
    report.fields.total++;
    if (!isEncryptedWithPreviousKey(user.totpSecretEnc)) continue;
    report.fields.pending++;
    const context = totpSecretContext(user.id);
    const value = encryptField(decryptField(user.totpSecretEnc, context), context);
    if (!dryRun) {
      await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: value } });
      report.fields.reencrypted++;
    }
  }

  const rotate = async (value: string | null, context: string, save: (next: string) => Promise<unknown>) => {
    if (!value) return;
    report.fields.total++;
    if (!isEncryptedWithPreviousKey(value)) return;
    report.fields.pending++;
    const next = encryptField(decryptField(value, context), context);
    if (dryRun) return;
    await save(next);
    report.fields.reencrypted++;
  };

  for (const c of await prisma.sourceCredential.findMany({ select: { id: true, userId: true, source: true, secretEnc: true } }))
    await rotate(c.secretEnc, credentialContext(c.userId, c.source), (secretEnc) => prisma.sourceCredential.update({ where: { id: c.id }, data: { secretEnc } }));

  for (const c of await prisma.aiCredential.findMany({ select: { id: true, userId: true, provider: true, secretEnc: true } }))
    await rotate(c.secretEnc, aiCredentialContext(c.userId, c.provider), (secretEnc) => prisma.aiCredential.update({ where: { id: c.id }, data: { secretEnc } }));

  for (const a of await prisma.application.findMany({ where: { emailDraftEnc: { not: null } }, select: { id: true, emailDraftEnc: true } }))
    await rotate(a.emailDraftEnc, emailDraftContext(a.id), (emailDraftEnc) => prisma.application.update({ where: { id: a.id }, data: { emailDraftEnc } }));

  for (const a of await prisma.applicationAnswer.findMany({ where: { answerEnc: { not: null } }, select: { id: true, applicationId: true, key: true, answerEnc: true } }))
    await rotate(a.answerEnc, answerContext(a.applicationId, a.key), (answerEnc) => prisma.applicationAnswer.update({ where: { id: a.id }, data: { answerEnc } }));

  const submissions = await prisma.applicationSubmission.findMany({
    where: { OR: [{ emailEnc: { not: null } }, { answersEnc: { not: null } }] },
    select: { id: true, applicationId: true, emailEnc: true, answersEnc: true },
  });
  for (const s of submissions) {
    await rotate(s.emailEnc, submissionEmailContext(s.applicationId), (emailEnc) => prisma.applicationSubmission.update({ where: { id: s.id }, data: { emailEnc } }));
    await rotate(s.answersEnc, submissionAnswersContext(s.applicationId), (answersEnc) => prisma.applicationSubmission.update({ where: { id: s.id }, data: { answersEnc } }));
  }

  for (const e of await prisma.emailSender.findMany({ select: { profileId: true, secretEnc: true } }))
    await rotate(e.secretEnc, senderSecretContext(e.profileId), (secretEnc) => prisma.emailSender.update({ where: { profileId: e.profileId }, data: { secretEnc } }));

  for (const r of await prisma.companyReply.findMany({ where: { contentEnc: { not: null } }, select: { id: true, profileId: true, messageKey: true, contentEnc: true } }))
    // Quem descarta a mensagem no meio da rotação apaga o conteúdo: ele não pode voltar.
    await rotate(r.contentEnc, replyContext(r.profileId, r.messageKey), (contentEnc) => prisma.companyReply.updateMany({ where: { id: r.id, contentEnc: r.contentEnc }, data: { contentEnc } }));

  for (const a of await prisma.eventAgenda.findMany({ where: { urlEnc: { not: null } }, select: { id: true, urlEnc: true } }))
    await rotate(a.urlEnc, agendaContext(a.id), (urlEnc) => prisma.eventAgenda.update({ where: { id: a.id }, data: { urlEnc } }));

  for (const d of await prisma.pushDevice.findMany({ select: { id: true, userId: true, subscriptionEnc: true } }))
    await rotate(d.subscriptionEnc, pushDeviceContext(d.userId), (subscriptionEnc) => prisma.pushDevice.update({ where: { id: d.id }, data: { subscriptionEnc } }));

  for (const t of await prisma.telegramLink.findMany({ select: { userId: true, tokenEnc: true, chatEnc: true } })) {
    await rotate(t.tokenEnc, telegramTokenContext(t.userId), (tokenEnc) => prisma.telegramLink.update({ where: { userId: t.userId }, data: { tokenEnc } }));
    await rotate(t.chatEnc, telegramChatContext(t.userId), (chatEnc) => prisma.telegramLink.update({ where: { userId: t.userId }, data: { chatEnc } }));
  }

  for (const a of await prisma.oAuthApp.findMany({ select: { id: true, profileId: true, provider: true, secretEnc: true } }))
    await rotate(a.secretEnc, oauthAppContext(a.profileId, a.provider), (secretEnc) => prisma.oAuthApp.update({ where: { id: a.id }, data: { secretEnc } }));

  for (const g of await prisma.oAuthGrant.findMany({ select: { id: true, profileId: true, provider: true, purpose: true, refreshTokenEnc: true, accessTokenEnc: true } })) {
    // O Farol pode renovar a autorização no meio da rotação: só troca o que foi lido aqui.
    await rotate(g.refreshTokenEnc, oauthTokenContext(g, "refresh"), (refreshTokenEnc) => prisma.oAuthGrant.updateMany({ where: { id: g.id, refreshTokenEnc: g.refreshTokenEnc }, data: { refreshTokenEnc } }));
    await rotate(g.accessTokenEnc, oauthTokenContext(g, "access"), (accessTokenEnc) => prisma.oAuthGrant.updateMany({ where: { id: g.id, accessTokenEnc: g.accessTokenEnc }, data: { accessTokenEnc } }));
  }

  for (const s of await prisma.platformSecret.findMany({ select: { key: true, valueEnc: true } }))
    await rotate(s.valueEnc, platformSecretContext(s.key), (valueEnc) => prisma.platformSecret.update({ where: { key: s.key }, data: { valueEnc } }));

  const files = [
    ...(await prisma.document.findMany({ select: { id: true, storageKey: true } })),
    ...(await prisma.applicationFile.findMany({ select: { id: true, storageKey: true } })),
  ];
  for (const doc of files) {
    report.files.total++;
    try {
      if (!(await storage().needsRewrap(doc.storageKey))) continue;
      report.files.pending++;
      if (!dryRun) {
        await storage().rewrap(doc.storageKey);
        report.files.reencrypted++;
      }
    } catch {
      report.files.failed.push(doc.id);
    }
  }

  return report;
}
