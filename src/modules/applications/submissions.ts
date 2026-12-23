import "server-only";
import { prisma } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { notify } from "@/modules/notifications/service";
import type { Application, ApplicationSubmission, SubmissionStatus } from "@/generated/prisma/client";
import { summarizeAnswers } from "./answers";
import { platformOf } from "./channel";
import { GUARDIAN_MESSAGE, hasApplicationConsent, minorWithoutGuardian } from "./consent";
import { submissionAnswersContext, submissionEmailContext } from "./crypto-context";
import { loadEmailDraft } from "./email/draft";
import { ApplicationError } from "./errors";
import { addEvent, type Actor, type Db } from "./events";
import { freezeDocuments } from "./freeze";
import { checkLimits, type LimitCheck } from "./limits";
import { lockSending, unresolvedMessage, unresolvedSend } from "./queue";
import { markSent, ownedApplication, type SubmittedAnswer } from "./service";
import { applicationSettings, clearSendErrors, recentSends, registerSendError, toLimitSettings } from "./settings";
import { isPreparing } from "./stages";

/**
 * Envios: aprovação pela pessoa, fila, reserva dentro dos limites e registro do que saiu. Cada envio
 * guarda os documentos como estavam na aprovação. Um envio nunca é repetido sozinho quando não se sabe
 * se saiu: fica como "incerto" até a pessoa conferir.
 */

/** Tempo que uma reserva de envio vale; depois disso, o envio fica incerto. */
const LEASE_MS = 10 * 60_000;

export interface ApprovalResult {
  approved: { id: string; submissionId: string; method: "EXTENSION" | "EMAIL" }[];
  refused: { id: string; title: string; reason: string }[];
}

const LEFT_PREPARATION = "Já saiu da preparação.";

/** Por que esta candidatura ainda não pode ser aprovada. Nulo quando pode. */
export async function approvalProblem(userId: string, app: Application): Promise<string | null> {
  if (!isPreparing(app.stage)) return LEFT_PREPARATION;
  const open = await unresolvedSend(prisma, app.id);
  if (open) return unresolvedMessage(open);
  if (!app.resumeId) return "Escolha o currículo.";
  const answers = await prisma.applicationAnswer.findMany({ where: { applicationId: app.id }, select: { status: true, required: true } });
  const { missing } = summarizeAnswers(answers as Parameters<typeof summarizeAnswers>[0]);
  if (missing) return missing === 1 ? "Falta 1 resposta sua." : `Faltam ${missing} respostas suas.`;
  if (app.channel === "EMAIL") {
    const draft = await loadEmailDraft(userId, app);
    if (!draft?.to || !draft.subject || !draft.body) return "Confira o e-mail: destinatário, assunto e texto.";
    const sender = await prisma.emailSender.findUnique({ where: { profileId: app.profileId }, select: { status: true } });
    if (!sender || sender.status !== "ok") return "Conecte o seu Gmail para o Farol enviar, ou envie por conta própria e marque “Já enviei”.";
    return null;
  }
  if (platformOf(app.applyUrl ?? app.jobUrl).fill === "copy") return "Este site não permite preenchimento automático: abra a vaga, use os textos prontos e marque “Já enviei”.";
  return null;
}

/** Aprova uma ou várias candidaturas de uma vez. As que não puderem ir ficam de fora, com o motivo. */
export async function approveApplications(userId: string, applicationIds: readonly string[], meta: RequestMeta, opts: { approvedBy?: "PERSON" | "RULE" } = {}): Promise<ApprovalResult> {
  const approvedBy = opts.approvedBy ?? "PERSON";
  const result: ApprovalResult = { approved: [], refused: [] };
  for (const id of [...new Set(applicationIds)].slice(0, 100)) {
    const app = await ownedApplication(userId, id);
    const refuse = (reason: string) => result.refused.push({ id: app.id, title: app.title, reason });
    if (await minorWithoutGuardian(app.profileId)) {
      refuse(GUARDIAN_MESSAGE);
      continue;
    }
    const problem = await approvalProblem(userId, app);
    if (problem) {
      refuse(problem);
      continue;
    }
    const method = app.channel === "EMAIL" ? "EMAIL" : "EXTENSION";
    if (method === "EMAIL" && !(await hasApplicationConsent(userId, app.profileId, "email_sending"))) {
      refuse("Autorize o envio pelo seu Gmail em Configurações › Envio pelo Gmail.");
      continue;
    }
    try {
      // No e-mail, a carta é o próprio texto da mensagem.
      const docs = await freezeDocuments(userId, method === "EMAIL" ? { ...app, coverLetterId: null } : app, meta);
      if (!docs.resumeFileId) {
        refuse("O currículo escolhido não existe mais.");
        continue;
      }
      const draft = method === "EMAIL" ? await loadEmailDraft(userId, app) : null;
      const submission = await prisma.$transaction(async (tx) => {
        await lockSending(tx, app.profileId);
        await assertStillApprovable(tx, app);
        await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "Substituída por uma nova aprovação." } });
        if (approvedBy === "PERSON") await tx.applicationAnswer.updateMany({ where: { applicationId: app.id, status: "REVIEW", answerEnc: { not: null } }, data: { status: "READY", note: null } });
        const created = await tx.applicationSubmission.create({
          data: {
            applicationId: app.id,
            profileId: app.profileId,
            method,
            status: "QUEUED",
            approvedBy,
            url: app.applyUrl ?? app.jobUrl,
            ...docs,
            emailEnc: draft ? encryptField(JSON.stringify(draft), submissionEmailContext(app.id)) : null,
          },
          select: { id: true },
        });
        if (app.stage !== "AWAITING_APPROVAL") await tx.application.update({ where: { id: app.id }, data: { stage: "AWAITING_APPROVAL", stageChangedAt: new Date() } });
        await addEvent(tx, app.id, {
          kind: "queue",
          actor: approvedBy === "RULE" ? "AUTOMATION" : "PERSON",
          fromStage: app.stage,
          toStage: "AWAITING_APPROVAL",
          summary:
            approvedBy === "RULE"
              ? "Aprovada pela sua regra de envio sem confirmação e colocada na fila."
              : method === "EMAIL"
                ? "Aprovada por você: o e-mail sai dentro dos seus limites."
                : "Aprovada por você: está na fila da extensão do navegador.",
        });
        return created;
      });
      await audit({ action: "application.approve", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { method, approvedBy }, ...meta });
      result.approved.push({ id: app.id, submissionId: submission.id, method });
    } catch (err) {
      if (!(err instanceof ApplicationError)) logger.error({ err, applicationId: app.id }, "falha ao aprovar candidatura");
      refuse(err instanceof ApplicationError ? err.message : "Não foi possível preparar os documentos. Tente de novo.");
    }
  }
  return result;
}

/**
 * Conferido de novo dentro da trava: enquanto os documentos eram congelados, outra aba, a extensão ou o
 * agendador pode ter aprovado, enviado ou mudado a candidatura.
 */
async function assertStillApprovable(tx: Db, app: Application): Promise<void> {
  const current = await tx.application.findUnique({ where: { id: app.id } });
  if (!current || !isPreparing(current.stage)) throw new ApplicationError(LEFT_PREPARATION, "conflict");
  const open = await unresolvedSend(tx, app.id);
  if (open) throw new ApplicationError(unresolvedMessage(open), "conflict");
  if (current.resumeId !== app.resumeId || current.coverLetterId !== app.coverLetterId || current.channel !== app.channel || current.emailDraftEnc !== app.emailDraftEnc)
    throw new ApplicationError("Os documentos mudaram agora há pouco. Confira e aprove de novo.", "conflict");
}

/** Tira da fila o que foi aprovado e ainda não saiu. */
export async function cancelApproval(userId: string, applicationId: string, meta: RequestMeta): Promise<boolean> {
  const app = await ownedApplication(userId, applicationId);
  const { count } = await prisma.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "Aprovação desfeita por você." } });
  if (!count) return false;
  await addEvent(prisma, app.id, { kind: "queue", summary: "Aprovação desfeita: a candidatura saiu da fila." });
  await audit({ action: "application.unapprove", userId, profileId: app.profileId, entityType: "application", entityId: app.id, ...meta });
  return true;
}

export type SendClaim = { ok: true; submission: ApplicationSubmission & { application: Application } } | { ok: false; reason: "taken" | "limits" | "unresolved"; check: LimitCheck | null };

/**
 * Reserva um envio aprovado, só se ele couber nos limites agora. Com outro envio da mesma candidatura sem
 * desfecho, este sai da fila: a pessoa confere o anterior antes.
 */
export async function claimSend(submissionId: string, at?: Date): Promise<SendClaim> {
  const base = await prisma.applicationSubmission.findUnique({ where: { id: submissionId }, select: { profileId: true } });
  if (!base) return { ok: false, reason: "taken", check: null };
  return prisma.$transaction(async (tx): Promise<SendClaim> => {
    await lockSending(tx, base.profileId);
    // A hora é lida depois da trava: a reserva feita por outro envio durante a espera entra na conta.
    const now = at ?? new Date();
    const submission = await tx.applicationSubmission.findFirst({ where: { id: submissionId, status: "QUEUED" }, include: { application: true } });
    if (!submission || !isPreparing(submission.application.stage)) return { ok: false, reason: "taken", check: null };
    const open = await unresolvedSend(tx, submission.applicationId);
    if (open) {
      await tx.applicationSubmission.updateMany({ where: { id: submission.id, status: "QUEUED" }, data: { status: "CANCELED", error: unresolvedMessage(open) } });
      return { ok: false, reason: "unresolved", check: null };
    }
    const settings = await applicationSettings(submission.profileId, tx);
    const check = checkLimits(toLimitSettings(settings), await recentSends(submission.profileId, now, tx), submission.application, now);
    if (!check.ok) {
      await tx.applicationSubmission.updateMany({ where: { id: submission.id, status: "QUEUED" }, data: { notBefore: check.nextAt, error: check.reasons.map((r) => r.message).join(" ").slice(0, 400) } });
      return { ok: false, reason: "limits", check };
    }
    // Só se ainda estiver na fila: a pessoa pode ter desfeito a aprovação neste instante.
    const { count } = await tx.applicationSubmission.updateMany({
      where: { id: submission.id, status: "QUEUED" },
      data: { status: "SENDING", leaseUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 }, error: null },
    });
    if (!count) return { ok: false, reason: "taken", check: null };
    return { ok: true, submission: await tx.applicationSubmission.findUniqueOrThrow({ where: { id: submission.id }, include: { application: true } }) };
  });
}

export interface SentDetails {
  evidence: "confirmation_page" | "person" | "mail_service";
  url?: string | null;
  screenshotFileId?: string | null;
  answers?: SubmittedAnswer[];
  /** Quando o arquivo anexado na página não foi o que o Farol colocou. */
  resumeFileId?: string | null;
  resumeTitle?: string | null;
  /** Como a carta foi no formulário: arquivo, texto num campo ou nem havia campo. */
  letter?: "file" | "text" | "none";
}

/** Situações em que um envio ainda pode ser fechado. */
const OPEN: SubmissionStatus[] = ["QUEUED", "SENDING", "UNCERTAIN"];

/** Fecha um envio que saiu. Devolve false se ele já estava fechado (dois avisos do mesmo envio). */
export async function completeSend(userId: string, submissionId: string, details: SentDetails, opts: { actor: Actor; summary: string; at?: Date; notifyPerson: boolean }, meta: RequestMeta): Promise<boolean> {
  const at = opts.at ?? new Date();
  const submission = await prisma.applicationSubmission.findUniqueOrThrow({ where: { id: submissionId }, include: { application: true } });
  const app = submission.application;
  const closed = await prisma.$transaction(async (tx) => {
    await lockSending(tx, app.profileId);
    const { count } = await tx.applicationSubmission.updateMany({
      where: { id: submission.id, status: { in: OPEN } },
      data: {
        status: "SENT",
        sentAt: at,
        evidence: details.evidence,
        error: null,
        leaseUntil: null,
        ...(details.url ? { url: details.url.slice(0, 2000) } : {}),
        ...(details.screenshotFileId ? { screenshotFileId: details.screenshotFileId } : {}),
        ...(details.answers?.length ? { answersEnc: encryptField(JSON.stringify(details.answers), submissionAnswersContext(app.id)) } : {}),
        ...(details.resumeFileId !== undefined ? { resumeFileId: details.resumeFileId, resumeTitle: details.resumeTitle ?? null, ...(details.resumeFileId !== submission.resumeFileId ? { resumeVersion: null, resumeLanguage: null } : {}) } : {}),
        ...(details.letter === "text" ? { letterFileId: null } : details.letter === "none" ? { letterFileId: null, letterText: null } : {}),
      },
    });
    if (!count) return false;
    await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED", id: { not: submission.id } }, data: { status: "CANCELED", error: "A candidatura já foi enviada." } });
    await markSent(tx, await tx.application.findUniqueOrThrow({ where: { id: app.id } }), at, { actor: opts.actor, summary: opts.summary });
    return true;
  });
  if (!closed) return false;
  await clearSendErrors(app.profileId);
  await audit({ action: "application.sent", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { method: submission.method, evidence: details.evidence }, ...meta });
  if (opts.notifyPerson)
    await notify({
      userId,
      profileId: app.profileId,
      kind: "application_sent",
      title: "Candidatura enviada",
      body: `${app.title}${app.company ? ` — ${app.company}` : ""}. O registro completo está na candidatura.`,
      link: `/candidaturas/${app.id}`,
    });
  return true;
}

/** Fecha um envio que não saiu (FAILED) ou que ninguém sabe se saiu (UNCERTAIN). */
export async function failSend(userId: string, submissionId: string, outcome: "FAILED" | "UNCERTAIN", message: string, actor: Actor): Promise<void> {
  const now = new Date();
  const submission = await prisma.applicationSubmission.findUniqueOrThrow({ where: { id: submissionId }, include: { application: true } });
  const app = submission.application;
  const text = message.slice(0, 400);
  const changed = await prisma.$transaction(async (tx) => {
    // Só o envio em andamento: se a confirmação chegou antes, ela vale.
    const { count } = await tx.applicationSubmission.updateMany({
      where: { id: submission.id, status: "SENDING" },
      data: { status: outcome, error: text, leaseUntil: null, ...(outcome === "UNCERTAIN" ? { sentAt: now } : {}) },
    });
    if (count) await addEvent(tx, app.id, { kind: "error", actor, summary: outcome === "UNCERTAIN" ? `Não deu para confirmar o envio. ${text}` : `O envio falhou. ${text}` });
    return count > 0;
  });
  if (!changed) return;
  const paused = await registerSendError(app.profileId, text, now);
  await notify({
    userId,
    profileId: app.profileId,
    kind: paused ? "operation_paused" : "send_error",
    title: outcome === "UNCERTAIN" ? "Confira se a candidatura saiu" : "Uma candidatura não foi enviada",
    body: `${app.title}${app.company ? ` — ${app.company}` : ""}. ${text}${paused ? " Os envios deste perfil ficaram em pausa depois de erros seguidos." : ""}`.slice(0, 600),
    link: `/candidaturas/${app.id}`,
  });
}

/** Devolve à fila um envio reservado que nem começou (ex.: a página pediu um CAPTCHA). */
export async function releaseSend(submissionId: string, reason: string): Promise<void> {
  await prisma.applicationSubmission.updateMany({ where: { id: submissionId, status: "SENDING" }, data: { status: "QUEUED", leaseUntil: null, error: reason.slice(0, 400) } });
}

const ALREADY_SETTLED = "Este envio já foi resolvido.";

/** A pessoa conferiu um envio incerto. */
export async function settleUncertain(userId: string, submissionId: string, wasSent: boolean, meta: RequestMeta): Promise<string> {
  const submission = await prisma.applicationSubmission.findFirst({ where: { id: submissionId, status: "UNCERTAIN", profile: { userId } }, include: { application: { select: { stage: true } } } });
  if (!submission) throw new ApplicationError(ALREADY_SETTLED, "conflict");
  const settled = wasSent
    ? await completeSend(userId, submission.id, { evidence: "person" }, { actor: "PERSON", summary: "Você confirmou que a candidatura saiu.", at: submission.sentAt ?? undefined, notifyPerson: false }, meta)
    : await recordNotSent(submission, isPreparing(submission.application.stage));
  // A confirmação do site ou do Gmail pode chegar enquanto a pessoa responde: vale a primeira resposta.
  if (!settled) throw new ApplicationError(ALREADY_SETTLED, "conflict");
  return submission.applicationId;
}

function recordNotSent(submission: Pick<ApplicationSubmission, "id" | "applicationId">, canRetry: boolean): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.applicationSubmission.updateMany({ where: { id: submission.id, status: "UNCERTAIN" }, data: { status: "FAILED", sentAt: null, error: "Você conferiu: a candidatura não saiu." } });
    if (count) await addEvent(tx, submission.applicationId, { kind: "error", summary: `Você conferiu e a candidatura não saiu.${canRetry ? " Aprove de novo para tentar outra vez." : ""}` });
    return count > 0;
  });
}

/**
 * Reservas vencidas: a extensão ou o servidor parou no meio. Não dá para saber se saiu. O agendador confere
 * todas; as telas de candidaturas conferem as do perfil aberto, para a pessoa não esperar por ele.
 */
export async function expireLeases(now = new Date(), profileId?: string): Promise<number> {
  const stuck = await prisma.applicationSubmission.findMany({
    where: { status: "SENDING", leaseUntil: { lt: now }, ...(profileId ? { profileId } : {}) },
    select: { id: true, method: true, profile: { select: { userId: true } } },
    take: 50,
  });
  for (const s of stuck)
    await failSend(s.profile.userId, s.id, "UNCERTAIN", s.method === "EMAIL" ? "O envio foi interrompido. Confira a pasta Enviados do seu Gmail." : "O navegador foi fechado durante o envio. Confira no site da vaga.", "FAROL");
  return stuck.length;
}

/** Situação dos limites agora, para as telas e para a extensão. */
export async function sendingStatus(profileId: string, target: { source: string; operationIds: readonly string[] }, now = new Date(), db: Db = prisma) {
  const settings = await applicationSettings(profileId, db);
  const records = await recentSends(profileId, now, db);
  return { settings, records, check: checkLimits(toLimitSettings(settings), records, target, now) };
}
