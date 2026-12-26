import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { withAdText } from "@/modules/opportunities/ad-text";
import { NotFoundError } from "@/modules/profiles/access";
import type { PostingEligibility } from "@/modules/eligibility/posting";
import type { Application, Prisma } from "@/generated/prisma/client";
import { planChannel } from "./channel";
import { answerContext, emailDraftContext, submissionAnswersContext, submissionEmailContext } from "./crypto-context";
import { ApplicationError } from "./errors";
import { addEvent, type Actor, type Db } from "./events";
import { deleteUnusedFiles } from "./files";
import { freezeDocuments } from "./freeze";
import { confirmUnresolved, lockSending, unresolvedSend } from "./queue";
import { FINISHED, IN_PROGRESS, isAfterSending, isInProgress, isPreparing, milestonesAfter, PREPARING, STAGE_LABELS, type Stage } from "./stages";
import type { AnswerOrigin, AnswerStatus, FieldType } from "./form/types";

export const NOTES_MAX = 4_000;
export const APPLICATIONS_PER_PROFILE_MAX = 3_000;
/** Dias até o lembrete de acompanhamento criado junto com o envio. */
const FOLLOW_UP_DAYS = 10;

export interface EmailDraft {
  to: string;
  subject: string;
  body: string;
  /** A pessoa mudou o texto: trocar a carta não reescreve o e-mail. */
  edited?: boolean;
}

export interface SubmittedAnswer {
  question: string;
  value: string;
  origin: AnswerOrigin | null;
}

/** Envios que de fato saíram (ou podem ter saído). */
const LEFT: Prisma.ApplicationSubmissionWhereInput = { status: { in: ["SENT", "UNCERTAIN"] } };

export async function ownedApplication(userId: string, applicationId: string): Promise<Application> {
  const app = typeof applicationId === "string" && applicationId ? await prisma.application.findFirst({ where: { id: applicationId, profile: { userId } } }) : null;
  if (!app) throw new NotFoundError("Candidatura não encontrada");
  return app;
}

/** Cria a candidatura de uma vaga do perfil (ou devolve a que já existe). */
export async function createApplication(
  userId: string,
  profileId: string,
  matchId: string,
  meta: RequestMeta,
  opts: { origin?: "MANUAL" | "AUTO" } = {},
): Promise<{ id: string; created: boolean }> {
  const match = await prisma.opportunityMatch.findFirst({
    where: { id: matchId, profileId, profile: { userId } },
    include: {
      opportunity: {
        select: { title: true, company: true, source: true, url: true, locationText: true, description: true, language: true, requiredLanguages: true, restrictions: true, visaSponsorship: true, ownerProfileId: true },
      },
      application: { select: { id: true } },
      resumes: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } },
      coverLetters: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } },
    },
  });
  if (!match || (match.opportunity.ownerProfileId && match.opportunity.ownerProfileId !== profileId)) throw new NotFoundError("Vaga não encontrada");
  if (match.application) return { id: match.application.id, created: false };
  if ((await prisma.application.count({ where: { profileId } })) >= APPLICATIONS_PER_PROFILE_MAX)
    throw new ApplicationError(`O limite é de ${APPLICATIONS_PER_PROFILE_MAX} candidaturas por perfil. Exclua candidaturas antigas para criar outra.`);

  const o = withAdText(match.opportunity, match.adText);
  const plan = planChannel({ url: o.url, source: o.source, description: o.description });
  const resumeId = match.resumes[0]?.id ?? null;
  const origin = opts.origin ?? "MANUAL";
  const app = await prisma.$transaction(async (tx) => {
    const created = await tx.application.create({
      data: {
        profileId,
        matchId: match.id,
        origin,
        stage: resumeId ? "RESUME_READY" : "SELECTED",
        title: o.title,
        company: o.company,
        source: o.source,
        locationText: o.locationText,
        jobUrl: o.url,
        applyUrl: plan.applyUrl,
        description: o.description,
        language: o.language,
        operationIds: match.operationIds,
        channel: plan.channel,
        platform: plan.platform,
        resumeId,
        coverLetterId: match.coverLetters[0]?.id ?? null,
      },
    });
    // Vaga com candidatura fica salva: sai da lista de novas e não é apagada pela limpeza.
    await tx.opportunityMatch.updateMany({ where: { id: match.id, status: { not: "SAVED" } }, data: { status: "SAVED", statusChangedAt: new Date(), seenAt: match.seenAt ?? new Date() } });
    await addEvent(tx, created.id, {
      kind: "created",
      actor: origin === "AUTO" ? "AUTOMATION" : "PERSON",
      toStage: created.stage,
      summary: origin === "AUTO" ? "Candidatura preparada pelo modo automático, pelos seus critérios." : "Candidatura criada a partir da vaga.",
    });
    return created;
  });
  await audit({ action: "application.create", userId, profileId, entityType: "application", entityId: app.id, metadata: { origin, channel: plan.channel, platform: plan.platform }, ...meta });
  return { id: app.id, created: true };
}

/** Registro de um envio que a pessoa fez por conta própria, com os documentos escolhidos congelados. */
async function manualSubmission(userId: string, app: Application, sentAt: Date, meta: RequestMeta): Promise<Prisma.ApplicationSubmissionUncheckedCreateInput> {
  const docs = await freezeDocuments(userId, app, meta);
  const answers = await prisma.applicationAnswer.findMany({ where: { applicationId: app.id, status: "READY", answerEnc: { not: null } }, orderBy: { position: "asc" } });
  const given: SubmittedAnswer[] = answers.map((a) => ({ question: a.question, value: decodeValues(a.applicationId, a.key, a.answerEnc).join("; "), origin: a.origin as AnswerOrigin | null }));
  return {
    applicationId: app.id,
    profileId: app.profileId,
    method: "MANUAL",
    status: "SENT",
    sentAt,
    evidence: "person",
    url: app.applyUrl ?? app.jobUrl,
    ...docs,
    answersEnc: given.length ? encryptField(JSON.stringify(given), submissionAnswersContext(app.id)) : null,
  };
}

/** Marca a candidatura como enviada, com a data, o histórico e o lembrete de acompanhamento. */
export async function markSent(tx: Db, app: Application, at: Date, opts: { actor: Actor; summary: string }): Promise<void> {
  // Uma candidatura que a pessoa já encerrou continua encerrada: só ganha a data do envio.
  const stage: Stage = isAfterSending(app.stage) || app.stage === "CLOSED" ? app.stage : "SENT";
  await tx.application.update({
    where: { id: app.id },
    data: { stage, sentAt: app.sentAt ?? at, ...(stage !== app.stage ? { stageChangedAt: new Date() } : {}) },
  });
  await addEvent(tx, app.id, { kind: "sent", actor: opts.actor, summary: opts.summary, fromStage: app.stage, toStage: stage });
  if (!isInProgress(stage)) return;
  const reminders = await tx.applicationReminder.count({ where: { applicationId: app.id, kind: "FOLLOW_UP" } });
  if (!reminders) {
    const due = new Date(at.getTime() + FOLLOW_UP_DAYS * 86_400_000);
    if (due > new Date())
      await tx.applicationReminder.create({ data: { applicationId: app.id, kind: "FOLLOW_UP", title: "Sem resposta? Pergunte sobre o andamento", dueAt: due, remindAt: due } });
  }
}

const CHANGED_MEANWHILE = "A candidatura mudou agora há pouco. Confira e tente de novo.";

/**
 * Muda a etapa. Qualquer mudança é permitida: a pessoa corrige o que aconteceu fora do Farol. `sentAt` é a
 * data do envio que ela fez por conta própria, quando a mudança pula direto para depois dele.
 */
export async function changeStage(
  userId: string,
  applicationId: string,
  to: Stage,
  meta: RequestMeta,
  opts: { actor?: Actor; sentAt?: Date } = {},
): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if (app.stage === to) return;
  const actor = opts.actor ?? "PERSON";
  const now = new Date();
  if (opts.sentAt && opts.sentAt > now) throw new ApplicationError("A data do envio não pode estar no futuro.");
  const recorded = (db: Db) => db.applicationSubmission.count({ where: { applicationId: app.id, ...LEFT } });
  // Sem nenhum envio registrado, a pessoa enviou por conta própria. Os documentos são congelados antes da trava.
  const manual = isAfterSending(to) && !(await recorded(prisma)) ? await manualSubmission(userId, app, opts.sentAt ?? now, meta) : null;

  const from = await prisma.$transaction(async (tx) => {
    await lockSending(tx, app.profileId);
    const current = await tx.application.findUniqueOrThrow({ where: { id: app.id } });
    if (current.stage === to) return null;
    if ((await unresolvedSend(tx, app.id))?.status === "SENDING") throw new ApplicationError("Esta candidatura está sendo enviada agora. Espere terminar para mudar a etapa.", "conflict");
    let sentAt = opts.sentAt ?? null;
    if (isAfterSending(to)) {
      // Passar para depois do envio responde à pergunta do envio sem confirmação: ele saiu.
      sentAt = (await confirmUnresolved(tx, app.id, sentAt)) ?? sentAt;
      if (!(await recorded(tx))) {
        if (!manual) throw new ApplicationError(CHANGED_MEANWHILE, "conflict");
        await tx.applicationSubmission.create({ data: manual });
      }
    }
    // Sair da fila ao encerrar, ao voltar e ao registrar que já foi enviada por fora.
    const queue = await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "A etapa da candidatura mudou." } });
    if (isPreparing(to)) {
      // Desfaz o registro manual de envio (marcado por engano). Os envios feitos pelo Farol ficam: aconteceram.
      await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, method: "MANUAL", status: "SENT" }, data: { status: "CANCELED", error: "Registro de envio desfeito por você." } });
    }
    const milestones = milestonesAfter(current, to, now, (await recorded(tx)) > 0);
    if (sentAt && !current.sentAt && milestones.sentAt) milestones.sentAt = sentAt;
    await tx.application.update({ where: { id: app.id }, data: { stage: to, stageChangedAt: now, ...milestones } });
    if (milestones.respondedAt && !current.respondedAt)
      await tx.applicationReminder.updateMany({ where: { applicationId: app.id, kind: "FOLLOW_UP", doneAt: null }, data: { doneAt: now } });
    await addEvent(tx, app.id, {
      kind: "stage",
      actor,
      fromStage: current.stage,
      toStage: to,
      summary: `Etapa: ${STAGE_LABELS[current.stage]} → ${STAGE_LABELS[to]}.${queue.count ? " O envio que estava na fila foi cancelado." : ""}`,
    });
    return current.stage;
  });
  if (!from) return;
  syncCalendarsSoon(app.profileId);
  await audit({ action: "application.stage", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { from, to }, ...meta });
}

/** "Já enviei": registra o envio feito fora do Farol, ou confirma o que tinha ficado em dúvida. */
export async function markAlreadySent(userId: string, applicationId: string, at: Date | null, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  const now = new Date();
  if (!isPreparing(app.stage)) throw new ApplicationError("Esta candidatura já saiu da preparação.", "conflict");
  if (at && at > now) throw new ApplicationError("A data do envio não pode estar no futuro.");
  const manual = await manualSubmission(userId, app, at ?? now, meta);
  const confirmed = await prisma.$transaction(async (tx) => {
    await lockSending(tx, app.profileId);
    const current = await tx.application.findUniqueOrThrow({ where: { id: app.id } });
    if (!isPreparing(current.stage)) throw new ApplicationError("Esta candidatura já saiu da preparação.", "conflict");
    const previous = await confirmUnresolved(tx, app.id, at);
    if (!previous) await tx.applicationSubmission.create({ data: manual });
    await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "Enviada por você, fora da fila." } });
    await markSent(tx, current, previous ?? at ?? now, { actor: "PERSON", summary: previous ? "Você confirmou que a candidatura saiu." : "Envio registrado por você." });
    return previous !== null;
  });
  syncCalendarsSoon(app.profileId);
  await audit({ action: "application.sent", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: confirmed ? { evidence: "person" } : { method: "MANUAL" }, ...meta });
}

/** Escolhe o currículo e a carta. Mudar os documentos tira a candidatura da fila: a aprovação era da versão anterior. */
export async function setDocuments(
  userId: string,
  applicationId: string,
  input: { resumeId: string | null; coverLetterId: string | null },
  meta: RequestMeta,
  actor: Actor = "PERSON",
): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if (!isPreparing(app.stage)) throw new ApplicationError("A candidatura já foi enviada: os documentos dela não mudam mais.", "conflict");
  const [resume, letter] = await Promise.all([
    input.resumeId ? prisma.resume.findFirst({ where: { id: input.resumeId, profileId: app.profileId }, select: { id: true, title: true } }) : null,
    input.coverLetterId ? prisma.coverLetter.findFirst({ where: { id: input.coverLetterId, profileId: app.profileId }, select: { id: true } }) : null,
  ]);
  if (input.resumeId && !resume) throw new ApplicationError("Currículo não encontrado neste perfil.");
  if (input.coverLetterId && !letter) throw new ApplicationError("Carta não encontrada neste perfil.");
  if (app.resumeId === (resume?.id ?? null) && app.coverLetterId === (letter?.id ?? null)) return;
  const stage: Stage = resume ? (app.stage === "SELECTED" ? "RESUME_READY" : app.stage) : "SELECTED";
  await prisma.$transaction(async (tx) => {
    const queue = await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "Os documentos mudaram depois da aprovação." } });
    await tx.application.update({
      where: { id: app.id },
      data: { resumeId: resume?.id ?? null, coverLetterId: letter?.id ?? null, stage, ...(stage !== app.stage ? { stageChangedAt: new Date() } : {}) },
    });
    const parts = [resume ? `currículo “${resume.title}”` : "sem currículo", letter ? "com carta" : "sem carta"];
    await addEvent(tx, app.id, {
      kind: "documents",
      actor,
      fromStage: app.stage,
      toStage: stage,
      summary: `Documentos: ${parts.join(", ")}.${queue.count ? " A candidatura saiu da fila e precisa de nova aprovação." : ""}`,
    });
  });
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { documents: true }, ...meta });
}

export async function setNotes(userId: string, applicationId: string, notes: string | null, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  await prisma.application.update({ where: { id: app.id }, data: { notes: notes?.trim().slice(0, NOTES_MAX) || null } });
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { notes: true }, ...meta });
}

export async function deleteApplication(userId: string, applicationId: string, meta: RequestMeta): Promise<{ profileId: string }> {
  const app = await ownedApplication(userId, applicationId);
  await prisma.$transaction(async (tx) => {
    await lockSending(tx, app.profileId);
    if ((await unresolvedSend(tx, app.id))?.status === "SENDING") throw new ApplicationError("Esta candidatura está sendo enviada agora. Espere terminar para excluir.", "conflict");
    await tx.application.delete({ where: { id: app.id } });
  });
  syncCalendarsSoon(app.profileId);
  await deleteUnusedFiles({ profileId: app.profileId, olderThan: new Date() });
  await audit({ action: "application.delete", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { stage: app.stage }, ...meta });
  return { profileId: app.profileId };
}

// ───── Leitura ─────

/** Decodifica o valor guardado de uma resposta (lista em JSON). Nunca lança: valor ilegível vira vazio. */
export function decodeValues(applicationId: string, key: string, enc: string | null): string[] {
  if (!enc) return [];
  try {
    const parsed: unknown = JSON.parse(decryptField(enc, answerContext(applicationId, key)));
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch (err) {
    logger.error({ err, applicationId }, "resposta de candidatura ilegível");
    return [];
  }
}

export const encodeValues = (applicationId: string, key: string, values: string[]) => encryptField(JSON.stringify(values), answerContext(applicationId, key));

function decodeJson<T>(enc: string | null, context: string): T | null {
  if (!enc) return null;
  try {
    return JSON.parse(decryptField(enc, context)) as T;
  } catch (err) {
    logger.error({ err }, "registro de envio ilegível");
    return null;
  }
}

/** Rascunho do e-mail de candidatura, se houver. */
export const readEmailDraft = (app: Pick<Application, "id" | "emailDraftEnc">) => decodeJson<EmailDraft>(app.emailDraftEnc, emailDraftContext(app.id));

export interface AnswerView {
  key: string;
  question: string;
  fieldType: FieldType;
  options: string[];
  required: boolean;
  values: string[];
  origin: AnswerOrigin | null;
  status: AnswerStatus;
  note: string | null;
}

const DETAIL_INCLUDE = {
  profile: { select: { id: true, label: true } },
  match: { select: { id: true, aiScore: true, aiRecommendation: true, eligibilityStatus: true, eligibility: true, opportunity: { select: { closedAt: true, expiresAt: true, countryCodes: true, workMode: true } } } },
  resume: { select: { id: true, title: true, kind: true, language: true, updatedAt: true } },
  coverLetter: { select: { id: true, title: true, language: true, body: true, updatedAt: true } },
  answers: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
  reminders: { orderBy: [{ doneAt: { sort: "asc", nulls: "first" } }, { dueAt: "asc" }] },
  events: { orderBy: { createdAt: "desc" }, take: 200 },
  submissions: {
    orderBy: { createdAt: "desc" },
    include: {
      resumeFile: { select: { id: true, name: true, sizeBytes: true } },
      letterFile: { select: { id: true, name: true, sizeBytes: true } },
      screenshotFile: { select: { id: true, name: true, sizeBytes: true } },
    },
  },
} satisfies Prisma.ApplicationInclude;

/** Candidatura completa, com o que é criptografado no banco já legível. */
function toDetail(app: Prisma.ApplicationGetPayload<{ include: typeof DETAIL_INCLUDE }>) {
  return {
    ...app,
    match: app.match ? { ...app.match, eligibility: app.match.eligibility as PostingEligibility | null } : null,
    answers: app.answers.map(
      (a): AnswerView => ({
        key: a.key,
        question: a.question,
        fieldType: a.fieldType as FieldType,
        options: a.options,
        required: a.required,
        values: decodeValues(app.id, a.key, a.answerEnc),
        origin: a.origin as AnswerOrigin | null,
        status: a.status as AnswerStatus,
        note: a.note,
      }),
    ),
    submissions: app.submissions.map((s) => ({
      ...s,
      email: decodeJson<EmailDraft>(s.emailEnc, submissionEmailContext(app.id)),
      answers: decodeJson<SubmittedAnswer[]>(s.answersEnc, submissionAnswersContext(app.id)) ?? [],
    })),
  };
}

export type ApplicationDetail = ReturnType<typeof toDetail>;

export async function getApplication(userId: string, applicationId: string): Promise<ApplicationDetail> {
  const [app] = await getApplications(userId, [applicationId]);
  if (!app) throw new NotFoundError("Candidatura não encontrada");
  return app;
}

/** Várias de uma vez (exportação da conta). As que não são desta conta ficam de fora. */
export async function getApplications(userId: string, ids: string[]): Promise<ApplicationDetail[]> {
  return (await prisma.application.findMany({ where: { id: { in: ids }, profile: { userId } }, include: DETAIL_INCLUDE })).map(toDetail);
}

export interface ApplicationFilters {
  q: string | null;
  source: string | null;
  operationId: string | null;
  /** Situação: em preparação, em andamento ou encerradas (na lista). */
  group: "all" | "open" | "progress" | "finished";
}

export function parseApplicationFilters(params: Record<string, string | string[] | undefined>): ApplicationFilters {
  const one = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  const group = one("situacao");
  return {
    q: one("q")?.slice(0, 80) ?? null,
    source: one("fonte"),
    operationId: one("operacao"),
    group: group === "preparar" ? "open" : group === "andamento" ? "progress" : group === "encerradas" ? "finished" : "all",
  };
}

const LIST_MAX = 400;

/** Candidaturas do perfil para o painel e a lista, com o que cada cartão mostra. */
export async function listApplications(userId: string, profileId: string, filters: ApplicationFilters) {
  const stages = filters.group === "open" ? PREPARING : filters.group === "progress" ? IN_PROGRESS : filters.group === "finished" ? FINISHED : null;
  const where = {
    profileId,
    profile: { userId },
    ...(stages ? { stage: { in: [...stages] } } : {}),
    ...(filters.source ? { source: filters.source } : {}),
    ...(filters.operationId ? { operationIds: { has: filters.operationId } } : {}),
    ...(filters.q ? { OR: [{ title: { contains: filters.q, mode: "insensitive" } }, { company: { contains: filters.q, mode: "insensitive" } }] } : {}),
  } satisfies Prisma.ApplicationWhereInput;
  const [rows, answers] = await Promise.all([
    prisma.application.findMany({
      where,
      orderBy: [{ stageChangedAt: "desc" }, { id: "asc" }],
      take: LIST_MAX,
      select: {
        id: true,
        title: true,
        company: true,
        locationText: true,
        source: true,
        stage: true,
        origin: true,
        channel: true,
        platform: true,
        jobUrl: true,
        applyUrl: true,
        sentAt: true,
        resume: { select: { title: true } },
        coverLetterId: true,
        match: { select: { aiScore: true } },
        reminders: { where: { doneAt: null }, orderBy: { dueAt: "asc" }, take: 1, select: { kind: true, title: true, dueAt: true } },
        submissions: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, method: true, notBefore: true } },
      },
    }),
    // As respostas que faltam só interessam antes do envio.
    prisma.applicationAnswer.groupBy({
      by: ["applicationId", "status"],
      where: { application: { AND: [where, { stage: { in: [...PREPARING] } }] }, OR: [{ status: "PERSON", required: true }, { status: "REVIEW" }] },
      _count: { _all: true },
    }),
  ]);
  const pending = new Map(answers.map((a) => [`${a.applicationId}:${a.status}`, a._count._all]));
  return rows.map(({ reminders, submissions, match, ...r }) => ({
    ...r,
    aiScore: match?.aiScore ?? null,
    nextReminder: reminders[0] ?? null,
    submission: submissions[0] ?? null,
    /** Obrigatórias sem resposta. */
    openQuestions: pending.get(`${r.id}:PERSON`) ?? 0,
    /** Preenchidas, à espera de conferência. */
    toReview: pending.get(`${r.id}:REVIEW`) ?? 0,
  }));
}

export type ApplicationCard = Awaited<ReturnType<typeof listApplications>>[number];
