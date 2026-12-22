import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField, randomToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { ruleProblem } from "../automation";
import { GUARDIAN_MESSAGE, grantApplicationConsent, hasApplicationConsent, minorWithoutGuardian, revokeApplicationConsent } from "../consent";
import { senderSecretContext, submissionEmailContext } from "../crypto-context";
import { ApplicationError } from "../errors";
import { readApplicationFile } from "../files";
import { cancelQueued } from "../queue";
import type { EmailDraft } from "../service";
import { claimSend, completeSend, failSend, releaseSend } from "../submissions";
import { callEmailScript, cleanScriptUrl, type EmailAttachment } from "./client";
import { emailScript } from "./script";

/** Envio de candidaturas por e-mail pelo Gmail da pessoa, por um script que ela instala na própria conta. */

const SETUPS_PER_HOUR = 10;
const TESTS_PER_HOUR = 20;

export const getEmailSender = (profileId: string) => prisma.emailSender.findUnique({ where: { profileId } });

async function recentActions(userId: string, action: "email_sender.save" | "email_sender.test"): Promise<number> {
  return prisma.auditLog.count({ where: { userId, action, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
}

/**
 * Prepara (ou troca) o script do perfil. O segredo aparece só agora, dentro do texto do script; o script
 * anterior deixa de ser usado.
 */
export async function createEmailSender(userId: string, profileId: string, opts: { consent: boolean }, meta: RequestMeta): Promise<string> {
  if (await minorWithoutGuardian(profileId)) throw new ApplicationError(GUARDIAN_MESSAGE, "consent");
  if ((await recentActions(userId, "email_sender.save")) >= SETUPS_PER_HOUR) throw new ApplicationError("Muitas trocas de script na última hora. Tente de novo mais tarde.");
  if (!(await hasApplicationConsent(userId, profileId, "email_sending"))) {
    if (!opts.consent) throw new ApplicationError("Para continuar, marque a autorização de envio.", "consent");
    await grantApplicationConsent(userId, profileId, "email_sending", meta);
  }
  const secret = randomToken(32);
  const data = { secretEnc: encryptField(secret, senderSecretContext(profileId)), url: null, status: "pending", lastError: null, verifiedAt: null, remainingQuota: null };
  await prisma.emailSender.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
  await audit({ action: "email_sender.save", userId, profileId, entityType: "emailSender", entityId: profileId, metadata: { step: "script" }, ...meta });
  return emailScript(secret);
}

/** Salva o endereço da implantação e confere se é mesmo o script do Farol. */
export async function connectEmailSender(userId: string, profileId: string, rawUrl: string, meta: RequestMeta): Promise<{ remaining: number | null }> {
  const sender = await getEmailSender(profileId);
  if (!sender) throw new ApplicationError("Gere o script primeiro.");
  const url = cleanScriptUrl(rawUrl);
  if (!url) throw new ApplicationError("Cole o endereço do App da Web, que começa com https://script.google.com/ e termina em /exec.");
  if ((await recentActions(userId, "email_sender.test")) >= TESTS_PER_HOUR) throw new ApplicationError("Muitas tentativas na última hora. Tente de novo mais tarde.");
  const result = await callEmailScript(url, decryptField(sender.secretEnc, senderSecretContext(profileId)), { action: "check" });
  const ok = result.kind === "ok";
  await prisma.emailSender.update({
    where: { profileId },
    data: { url, status: ok ? "ok" : "error", lastError: ok ? null : result.message.slice(0, 400), verifiedAt: ok ? new Date() : null, remainingQuota: ok ? result.remaining : null },
  });
  await audit({ action: "email_sender.test", userId, profileId, entityType: "emailSender", entityId: profileId, metadata: { ok }, ...meta });
  if (!ok) throw new ApplicationError(result.message);
  return { remaining: result.remaining };
}

/** Manda um e-mail de teste para o e-mail de contato da própria pessoa. */
export async function sendTestEmail(userId: string, profileId: string, meta: RequestMeta): Promise<string> {
  const sender = await getEmailSender(profileId);
  if (!sender?.url || sender.status !== "ok") throw new ApplicationError("Conecte o script antes de testar.");
  const profile = await loadProfileAggregate(userId, profileId);
  const to = profile.personal?.contactEmail;
  if (!to) throw new ApplicationError("Preencha o e-mail de contato em Perfil › Dados pessoais para receber o teste.");
  if ((await recentActions(userId, "email_sender.test")) >= TESTS_PER_HOUR) throw new ApplicationError("Muitas tentativas na última hora. Tente de novo mais tarde.");
  await audit({ action: "email_sender.test", userId, profileId, entityType: "emailSender", entityId: profileId, metadata: { message: true }, ...meta });
  const result = await callEmailScript(sender.url, decryptField(sender.secretEnc, senderSecretContext(profileId)), {
    action: "send",
    id: `teste-${randomToken(9)}`,
    to,
    subject: "Farol: teste de envio",
    body: "Este é um teste. Se você recebeu esta mensagem, o Farol já consegue enviar pelo seu Gmail as candidaturas que você aprovar.",
    fromName: profile.personal?.fullName ?? null,
    replyTo: null,
    attachments: [],
  });
  if (result.kind !== "ok") throw new ApplicationError(result.message);
  await prisma.emailSender.update({ where: { profileId }, data: { remainingQuota: result.remaining, verifiedAt: new Date() } });
  return to;
}

/** Desliga: apaga o segredo, revoga a autorização e cancela os e-mails que ainda não saíram. */
export async function removeEmailSender(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  await revokeApplicationConsent(userId, profileId, "email_sending", meta);
  await audit({ action: "email_sender.delete", userId, profileId, entityType: "emailSender", entityId: profileId, ...meta });
}

// ───── Fila ─────

export type EmailOutcome = "sent" | "failed" | "uncertain" | "waiting" | "skipped";

const NOT_CONNECTED = "O envio pelo Gmail não está conectado. Confira em Configurações › Envio pelo Gmail.";

/** Por que este e-mail não pode mais sair, mesmo aprovado. Nulo quando pode. */
async function withdrawn(userId: string, send: { applicationId: string; profileId: string; approvedBy: string }, now: Date): Promise<string | null> {
  if (await minorWithoutGuardian(send.profileId)) return GUARDIAN_MESSAGE;
  if (!(await hasApplicationConsent(userId, send.profileId, "email_sending"))) return "A autorização de envio por e-mail foi revogada.";
  return send.approvedBy === "RULE" ? ruleProblem(userId, { id: send.applicationId, profileId: send.profileId }, now) : null;
}

/** Envia um e-mail aprovado, se couber nos limites agora. */
export async function processEmail(submissionId: string, meta: RequestMeta, now = new Date()): Promise<EmailOutcome> {
  const base = await prisma.applicationSubmission.findUnique({ where: { id: submissionId }, select: { applicationId: true, profileId: true, approvedBy: true, status: true, method: true, profile: { select: { userId: true } } } });
  if (!base || base.status !== "QUEUED" || base.method !== "EMAIL") return "skipped";
  const { profileId } = base;
  const { userId } = base.profile;
  const reason = await withdrawn(userId, base, now);
  if (reason) {
    await cancelQueued(prisma, { id: submissionId }, reason);
    return "skipped";
  }
  const sender = await getEmailSender(profileId);
  if (!sender?.url || sender.status !== "ok") {
    // Script trocado ou com defeito: a aprovação continua valendo e o e-mail espera a conexão voltar.
    await prisma.applicationSubmission.updateMany({ where: { id: submissionId, status: "QUEUED" }, data: { error: NOT_CONNECTED } });
    return "waiting";
  }
  const claim = await claimSend(submissionId, now);
  if (!claim.ok) return claim.reason === "limits" ? "waiting" : "skipped";
  const { submission } = claim;
  const app = submission.application;
  const actor = base.approvedBy === "RULE" ? "AUTOMATION" : "FAROL";
  // Até o pedido ir para o Google, uma falha quer dizer que nada saiu; depois, só a pessoa pode conferir.
  let asked = false;
  try {
    const draft = submission.emailEnc ? (JSON.parse(decryptField(submission.emailEnc, submissionEmailContext(app.id))) as EmailDraft) : null;
    if (!draft || !submission.resumeFileId) {
      await failSend(userId, submission.id, "FAILED", "O e-mail aprovado está incompleto. Aprove de novo.", actor);
      return "failed";
    }
    const attachments: EmailAttachment[] = [];
    for (const id of [submission.resumeFileId, submission.letterFileId]) {
      if (!id) continue;
      const { file, data } = await readApplicationFile(userId, id);
      attachments.push({ name: file.name, mimeType: file.mimeType, data });
    }
    const profile = await loadProfileAggregate(userId, profileId);
    const secret = decryptField(sender.secretEnc, senderSecretContext(profileId));
    asked = true;
    const result = await callEmailScript(sender.url, secret, {
      action: "send",
      id: submission.id,
      to: draft.to,
      subject: draft.subject,
      body: draft.body,
      fromName: profile.personal?.fullName ?? null,
      replyTo: profile.personal?.contactEmail ?? null,
      attachments,
    });
    switch (result.kind) {
      case "ok":
        await completeSend(userId, submission.id, { evidence: "mail_service" }, { actor, summary: "E-mail enviado pelo seu Gmail, com o currículo em anexo.", notifyPerson: true }, meta);
        await prisma.emailSender.updateMany({ where: { profileId }, data: { sentCount: { increment: 1 }, lastSentAt: new Date(), remainingQuota: result.remaining, lastError: null } });
        return "sent";
      case "quota": {
        await releaseSend(submission.id, result.message);
        await prisma.applicationSubmission.updateMany({ where: { id: submission.id, status: "QUEUED" }, data: { notBefore: new Date(now.getTime() + 12 * 3_600_000) } });
        await prisma.emailSender.updateMany({ where: { profileId }, data: { remainingQuota: 0, lastError: result.message } });
        return "waiting";
      }
      case "refused":
        await failSend(userId, submission.id, "FAILED", result.message, actor);
        await prisma.emailSender.updateMany({ where: { profileId }, data: { lastError: result.message.slice(0, 400) } });
        return "failed";
      case "unknown":
        await failSend(userId, submission.id, "UNCERTAIN", `${result.message} Confira a pasta Enviados do seu Gmail.`, actor);
        return "uncertain";
    }
  } catch (err) {
    logger.error({ err, submissionId }, "falha inesperada ao enviar e-mail de candidatura");
    if (!asked) {
      await failSend(userId, submissionId, "FAILED", "Houve uma falha ao montar o e-mail e nada foi enviado. Aprove de novo.", actor);
      return "failed";
    }
    await failSend(userId, submissionId, "UNCERTAIN", "Houve uma falha inesperada durante o envio. Confira a pasta Enviados do seu Gmail.", actor);
    return "uncertain";
  }
}

/**
 * E-mails aprovados cuja hora chegou, um de cada vez. Quando só falta o intervalo entre envios, espera nesta
 * mesma execução, enquanto houver tempo.
 */
export async function sendDueEmails(opts: { deadline: number; meta: RequestMeta; profileId?: string }): Promise<Record<EmailOutcome, number>> {
  const counts: Record<EmailOutcome, number> = { sent: 0, failed: 0, uncertain: 0, waiting: 0, skipped: 0 };
  const queued = { method: "EMAIL", status: "QUEUED", ...(opts.profileId ? { profileId: opts.profileId } : {}) } as const;
  // Sem horário previsto (perfil em pausa): não adianta tentar de novo nesta rodada.
  const held: string[] = [];
  const lastStart = opts.deadline - 60_000;
  while (Date.now() < lastStart) {
    const now = new Date();
    const next = await prisma.applicationSubmission.findFirst({
      where: { ...queued, id: { notIn: held }, OR: [{ notBefore: null }, { notBefore: { lte: now } }] },
      orderBy: { approvedAt: "asc" },
      select: { id: true },
    });
    if (next) {
      const outcome = await processEmail(next.id, opts.meta, now);
      counts[outcome]++;
      if (outcome !== "waiting" && outcome !== "skipped") continue;
      const after = await prisma.applicationSubmission.findUnique({ where: { id: next.id }, select: { status: true, notBefore: true } });
      if (after?.status === "QUEUED" && (!after.notBefore || after.notBefore <= now)) held.push(next.id);
      continue;
    }
    const soon = await prisma.applicationSubmission.findFirst({ where: { ...queued, id: { notIn: held }, notBefore: { gt: now, lt: new Date(lastStart) } }, orderBy: { notBefore: "asc" }, select: { notBefore: true } });
    if (!soon) break;
    await new Promise((r) => setTimeout(r, soon.notBefore!.getTime() - now.getTime() + 250));
  }
  return counts;
}
