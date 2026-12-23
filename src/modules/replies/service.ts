import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField, sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import type { CompanyReply, Prisma } from "@/generated/prisma/client";
import { ApplicationError } from "@/modules/applications/errors";
import { addEvent } from "@/modules/applications/events";
import { addReminder } from "@/modules/applications/reminders";
import { changeStage, ownedApplication } from "@/modules/applications/service";
import { applicationSettings } from "@/modules/applications/settings";
import { isAfterSending, isFinished, isPreparing, type Stage } from "@/modules/applications/stages";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { notify } from "@/modules/notifications/service";
import { NotFoundError } from "@/modules/profiles/access";
import { truncate } from "@/modules/sources/text";
import { isReplyKind, PASTED_MAX, REPLY_INFO, suggestedStage, type Evidence, type ReplyKind, type ReplySource, type Warning } from "./catalog";
import { callLink, classifyReply, interviewTime } from "./classify";
import { applicationClues, cluesOf } from "./clues";
import { replyContext } from "./crypto-context";
import { recognizeReply, type ApplicationClues } from "./match";
import { cleanText, decodeWords, parseAddress, parsePasted, withoutQuote, type IncomingMessage } from "./message";

/**
 * Respostas das empresas: o que foi reconhecido espera aqui a conferência da pessoa. Só ela muda a etapa,
 * marca a entrevista ou diz que a mensagem não tem a ver.
 */

/** Trecho guardado: basta para a pessoa reconhecer a mensagem, que continua inteira no e-mail dela. */
export const EXCERPT_MAX = 1_500;
/** Sem decisão da pessoa, a mensagem sai depois deste prazo. */
export const PENDING_DAYS = 90;
/** Depois de descartada, fica só a impressão digital dela, para não voltar. */
export const DISMISSED_DAYS = 60;

export interface ReplyContent {
  fromName: string;
  fromAddress: string;
  subject: string;
  excerpt: string;
  /** Página da mensagem no Gmail ou no Outlook. */
  url: string | null;
  /** Link da chamada de vídeo, quando o texto traz. */
  call: string | null;
}

const messageKey = (source: ReplySource, id: string) => sha256Hex(`${source}:${id}`);

function readContent(r: Pick<CompanyReply, "id" | "profileId" | "messageKey" | "contentEnc">): ReplyContent | null {
  if (!r.contentEnc) return null;
  try {
    return JSON.parse(decryptField(r.contentEnc, replyContext(r.profileId, r.messageKey))) as ReplyContent;
  } catch (err) {
    logger.error({ err, replyId: r.id }, "resposta de empresa ilegível");
    return null;
  }
}

function contentOf(message: Pick<IncomingMessage, "from" | "subject" | "text" | "url">): ReplyContent {
  const sender = parseAddress(message.from);
  return {
    fromName: (sender?.name || (sender ? "" : message.from)).slice(0, 200),
    fromAddress: sender?.address.slice(0, 200) ?? "",
    subject: message.subject.slice(0, 300),
    excerpt: truncate(withoutQuote(message.text), EXCERPT_MAX) ?? "",
    url: message.url ?? null,
    call: callLink(message.text),
  };
}

// ───────────────────────────── Chegada ─────────────────────────────

/** Guarda as mensagens reconhecidas e avisa. As outras são descartadas aqui, sem deixar nada. */
export async function ingestMessages(owner: { userId: string; profileId: string }, source: ReplySource, incoming: readonly IncomingMessage[], opts: { now?: Date; clues?: ApplicationClues[] } = {}): Promise<number> {
  const { userId, profileId } = owner;
  const now = opts.now ?? new Date();
  const byKey = new Map(incoming.map((m) => [messageKey(source, m.id), { ...m, subject: decodeWords(m.subject), text: cleanText(m.text) }]));
  const known = await prisma.companyReply.findMany({ where: { profileId, messageKey: { in: [...byKey.keys()] } }, select: { messageKey: true } });
  for (const k of known) byKey.delete(k.messageKey);
  if (!byKey.size) return 0;

  const clues = opts.clues ?? (await applicationClues(profileId, now));
  const { timeZone } = await applicationSettings(profileId);
  const rows: Prisma.CompanyReplyCreateManyInput[] = [];
  for (const [key, message] of byKey) {
    const found = recognizeReply(message, clues);
    if (!found) continue;
    const [best] = found.matches;
    rows.push({
      profileId,
      messageKey: key,
      source,
      applicationId: found.matches.length === 1 ? best!.applicationId : null,
      candidateIds: found.matches.map((m) => m.applicationId),
      contentEnc: encryptField(JSON.stringify(contentOf(message)), replyContext(profileId, key)),
      kind: found.kind,
      evidence: best!.evidence,
      warnings: found.warnings,
      receivedAt: message.receivedAt,
      interviewAt: found.kind === "interview" ? interviewTime(message.subject, message.text, message.receivedAt, timeZone) : null,
    });
  }
  if (!rows.length) return 0;
  const saved = await prisma.companyReply.createManyAndReturn({ data: rows, skipDuplicates: true, select: { id: true, kind: true, applicationId: true, warnings: true } });
  if (saved.length) await tell(userId, profileId, saved, clues);
  return saved.length;
}

const KIND_ORDER: readonly ReplyKind[] = ["offer", "interview", "test", "info_request", "in_review", "rejection", "other", "received"];

/** Um aviso por leitura, sem nada do que está escrito no e-mail. A confirmação de recebimento não sai do Farol. */
async function tell(userId: string, profileId: string, saved: { id: string; kind: string; applicationId: string | null; warnings: string[] }[], clues: readonly ApplicationClues[]): Promise<void> {
  const kinds = saved.map((r) => r.kind as ReplyKind);
  const [first] = saved;
  const app = clues.find((c) => c.id === first!.applicationId);
  const job = app && `${app.title}${app.company ? ` — ${app.company}` : ""}`;
  const single = saved.length === 1;
  const doubt = saved.some((r) => r.warnings.length) ? " Há motivo para desconfiar da mensagem: confira antes de responder." : "";
  const list = KIND_ORDER.filter((k) => kinds.includes(k)).map((k) => `${kinds.filter((x) => x === k).length} × ${REPLY_INFO[k].label.toLowerCase()}`);
  await notify({
    userId,
    profileId,
    kind: "company_reply",
    title: (single ? `${REPLY_INFO[kinds[0]!].label}${app?.company ? `: ${app.company}` : ""}` : `${saved.length} respostas de empresas para conferir`).slice(0, 200),
    body: `${single ? (job ? `${job}. Confira e confirme.` : "Diga a qual candidatura a mensagem se refere.") : `${list.join(", ")}.`}${doubt}`.slice(0, 600),
    link: single && first!.applicationId ? `/candidaturas/${first!.applicationId}` : "/candidaturas",
    dedupeKey: `reply:${first!.id}`,
    outside: kinds.some((k) => k !== "received"),
  });
}

/** E-mail que a pessoa colou na página da candidatura. Passa pela mesma leitura e espera a mesma confirmação. Devolve a mensagem criada. */
export async function addPastedReply(userId: string, applicationId: string, input: { text: string; receivedAt: Date | null }, meta: RequestMeta, now = new Date()): Promise<string> {
  const app = await ownedApplication(userId, applicationId);
  const { profileId } = app;
  const pasted = parsePasted(input.text.slice(0, PASTED_MAX));
  if (pasted.text.length < 20) throw new ApplicationError("Cole o texto do e-mail, com pelo menos uma frase.");
  const receivedAt = input.receivedAt ?? now;
  if (receivedAt.getTime() > now.getTime() + 60_000) throw new ApplicationError("A data do e-mail não pode estar no futuro.");
  const key = messageKey("pasted", sha256Hex(`${app.id}:${pasted.text}`));
  if (await prisma.companyReply.count({ where: { profileId, messageKey: key } })) throw new ApplicationError("Este e-mail já está nesta candidatura.");
  const message: IncomingMessage = { id: key, from: pasted.from, subject: pasted.subject, text: pasted.text, receivedAt };
  const kind = classifyReply(message.subject, message.text);
  const found = pasted.from ? recognizeReply(message, [await cluesOf(app.id)]) : null;
  const { timeZone } = await applicationSettings(profileId);
  const { id } = await prisma.companyReply.create({
    select: { id: true },
    data: {
      profileId,
      applicationId: app.id,
      messageKey: key,
      source: "pasted",
      candidateIds: [app.id],
      contentEnc: encryptField(JSON.stringify(contentOf(message)), replyContext(profileId, key)),
      kind,
      evidence: found?.matches[0]?.evidence ?? [],
      warnings: found?.warnings ?? [],
      receivedAt,
      interviewAt: kind === "interview" ? interviewTime(message.subject, message.text, receivedAt, timeZone) : null,
    },
  });
  await audit({ action: "reply.paste", userId, profileId, entityType: "application", entityId: app.id, metadata: { kind }, ...meta });
  return id;
}

// ───────────────────────────── Conferência ─────────────────────────────

async function ownedReply(userId: string, id: string): Promise<CompanyReply> {
  const reply = id ? await prisma.companyReply.findFirst({ where: { id, profile: { userId } } }) : null;
  if (!reply) throw new NotFoundError("Mensagem não encontrada");
  return reply;
}

export interface ReplyDecision {
  /** Candidatura escolhida pela pessoa. */
  applicationId: string;
  /** Etapa nova; nula mantém a atual. */
  stage: Stage | null;
  /** Data do envio, quando a candidatura ainda estava em preparação aqui. */
  sentAt: Date | null;
  interview: { dueAt: Date; place: string | null } | null;
}

const kindOf = (r: Pick<CompanyReply, "kind">): ReplyKind => (isReplyKind(r.kind) ? r.kind : "other");
const ALREADY = "Esta mensagem já foi conferida.";

/** A pessoa confirmou: muda a etapa, marca a entrevista e registra no histórico, com a data em que a empresa respondeu. */
export async function confirmReply(userId: string, id: string, decision: ReplyDecision, meta: RequestMeta, now = new Date()): Promise<{ applicationId: string }> {
  const reply = await ownedReply(userId, id);
  const app = await ownedApplication(userId, decision.applicationId);
  if (app.profileId !== reply.profileId) throw new NotFoundError("Candidatura não encontrada");
  const { stage } = decision;
  if (stage && isPreparing(stage)) throw new ApplicationError("Escolha uma etapa depois do envio.");
  if (decision.interview && decision.interview.dueAt <= now) throw new ApplicationError("A data da entrevista já passou.");
  const kind = kindOf(reply);
  // A decisão é registrada antes: dois cliques não marcam duas entrevistas.
  const { count } = await prisma.companyReply.updateMany({ where: { id: reply.id, status: "PENDING" }, data: { status: "CONFIRMED", decidedAt: now, applicationId: app.id, candidateIds: [app.id] } });
  if (!count) throw new ApplicationError(ALREADY, "conflict");
  try {
    if (stage && stage !== app.stage) {
      const received = reply.receivedAt < now ? reply.receivedAt : now;
      await changeStage(userId, app.id, stage, meta, isPreparing(app.stage) && isAfterSending(stage) ? { sentAt: decision.sentAt ?? received } : {});
    }
    if (decision.interview) await addReminder(userId, app.id, { kind: "INTERVIEW", title: "Entrevista", dueAt: decision.interview.dueAt, leadMinutes: 1440, place: decision.interview.place, notes: null }, meta);
  } catch (err) {
    await prisma.companyReply.updateMany({ where: { id: reply.id }, data: { status: "PENDING", decidedAt: null, applicationId: reply.applicationId, candidateIds: reply.candidateIds } });
    throw err;
  }
  await prisma.$transaction(async (tx) => {
    const current = await tx.application.findUniqueOrThrow({ where: { id: app.id }, select: { stage: true, sentAt: true, respondedAt: true } });
    // A confirmação automática de recebimento não é uma resposta ao candidato.
    if (kind !== "received" && current.sentAt && !isPreparing(current.stage)) {
      const answered = reply.receivedAt < current.sentAt ? current.sentAt : reply.receivedAt;
      if (!current.respondedAt || answered < current.respondedAt) await tx.application.update({ where: { id: app.id }, data: { respondedAt: answered } });
      await tx.applicationReminder.updateMany({ where: { applicationId: app.id, kind: "FOLLOW_UP", doneAt: null }, data: { doneAt: now } });
    }
    await addEvent(tx, app.id, { kind: "reply", summary: `Resposta da empresa por e-mail, conferida por você: ${REPLY_INFO[kind].label.toLowerCase()}.` });
  });
  syncCalendarsSoon(app.profileId);
  await audit({ action: "reply.confirm", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { kind, stage: stage ?? null, interview: Boolean(decision.interview) }, ...meta });
  return { applicationId: app.id };
}

/** "Não é sobre uma candidatura minha": o conteúdo é apagado na hora. */
export async function dismissReply(userId: string, id: string, meta: RequestMeta, now = new Date()): Promise<void> {
  const reply = await ownedReply(userId, id);
  const where = { id: reply.id, status: "PENDING" };
  const erased = { status: "DISMISSED", decidedAt: now, contentEnc: null, applicationId: null, evidence: [], warnings: [], candidateIds: [], interviewAt: null };
  // Colada pela própria pessoa: não há como voltar sozinha, então não sobra nada.
  const { count } = reply.source === "pasted" ? await prisma.companyReply.deleteMany({ where }) : await prisma.companyReply.updateMany({ where, data: erased });
  if (!count) throw new ApplicationError(ALREADY, "conflict");
  await audit({ action: "reply.dismiss", userId, profileId: reply.profileId, metadata: { kind: reply.kind }, ...meta });
}

/** Apaga do histórico da candidatura uma mensagem já confirmada. A etapa não muda. */
export async function eraseReply(userId: string, id: string, meta: RequestMeta, now = new Date()): Promise<string | null> {
  const reply = await ownedReply(userId, id);
  if (reply.status !== "CONFIRMED") throw new ApplicationError("Confira a mensagem antes.", "conflict");
  if (reply.source === "pasted") await prisma.companyReply.delete({ where: { id: reply.id } });
  else await prisma.companyReply.update({ where: { id: reply.id }, data: { status: "DISMISSED", decidedAt: now, contentEnc: null, applicationId: null, evidence: [], warnings: [], candidateIds: [], interviewAt: null } });
  await audit({ action: "reply.erase", userId, profileId: reply.profileId, metadata: { kind: reply.kind }, ...meta });
  return reply.applicationId;
}

/** Confirmações de recebimento sem dúvida nenhuma: dá para conferir todas de uma vez. */
const plainReceipt = (r: Pick<CompanyReply, "kind" | "warnings" | "candidateIds">, stage: Stage | undefined) =>
  r.kind === "received" && !r.warnings.length && r.candidateIds.length === 1 && stage !== undefined && !isPreparing(stage) && !isFinished(stage);

export async function confirmReceipts(userId: string, profileId: string, meta: RequestMeta): Promise<number> {
  const rows = await prisma.companyReply.findMany({
    where: { profileId, profile: { userId }, status: "PENDING", kind: "received", applicationId: { not: null } },
    include: { application: { select: { stage: true } } },
    orderBy: { receivedAt: "asc" },
    take: 100,
  });
  let done = 0;
  for (const r of rows.filter((r) => plainReceipt(r, r.application?.stage))) {
    // A etapa pode ter mudado com a confirmação anterior: vale a de agora.
    const { stage } = await prisma.application.findUniqueOrThrow({ where: { id: r.applicationId! }, select: { stage: true } });
    await confirmReply(userId, r.id, { applicationId: r.applicationId!, stage: suggestedStage("received", stage), sentAt: null, interview: null }, meta);
    done++;
  }
  return done;
}

// ───────────────────────────── Leitura ─────────────────────────────

const applicationCard = { id: true, title: true, company: true, stage: true } satisfies Prisma.ApplicationSelect;
type ApplicationCard = Prisma.ApplicationGetPayload<{ select: typeof applicationCard }>;

/** Candidatura, no que a conferência precisa dela. */
export type ReplyTarget = ApplicationCard;

export interface ReplyView {
  id: string;
  kind: ReplyKind;
  source: ReplySource;
  status: "PENDING" | "CONFIRMED";
  receivedAt: Date;
  interviewAt: Date | null;
  evidence: Evidence[];
  warnings: Warning[];
  content: ReplyContent | null;
  /** Candidatura reconhecida; nula quando a pessoa precisa escolher. */
  application: ApplicationCard | null;
  /** Outras possíveis, da mais para a menos provável. */
  candidates: ApplicationCard[];
  suggested: Stage | null;
}

function view(r: CompanyReply, apps: ReadonlyMap<string, ApplicationCard>): ReplyView {
  const application = (r.applicationId && apps.get(r.applicationId)) || null;
  const kind = kindOf(r);
  return {
    id: r.id,
    kind,
    source: r.source as ReplySource,
    status: r.status as ReplyView["status"],
    receivedAt: r.receivedAt,
    interviewAt: r.interviewAt,
    evidence: r.evidence as Evidence[],
    warnings: r.warnings as Warning[],
    content: readContent(r),
    application,
    candidates: r.candidateIds.map((id) => apps.get(id)).filter((a) => a !== undefined),
    suggested: application && suggestedStage(kind, application.stage),
  };
}

const PENDING_SHOWN = 30;

/** O que espera a conferência da pessoa, com os convites e as propostas na frente. */
export async function pendingReplies(userId: string, profileId: string): Promise<{ replies: ReplyView[]; total: number; receipts: number }> {
  const where = { profileId, profile: { userId }, status: "PENDING" };
  const rows = await prisma.companyReply.findMany({ where, orderBy: { receivedAt: "desc" }, take: 200 });
  if (!rows.length) return { replies: [], total: 0, receipts: 0 };
  const ids = [...new Set(rows.flatMap((r) => [r.applicationId, ...r.candidateIds]).filter((id) => id !== null))];
  const apps = new Map((await prisma.application.findMany({ where: { id: { in: ids }, profileId }, select: applicationCard })).map((a) => [a.id, a]));
  const ordered = rows.sort((a, b) => KIND_ORDER.indexOf(kindOf(a)) - KIND_ORDER.indexOf(kindOf(b)) || b.receivedAt.getTime() - a.receivedAt.getTime());
  return {
    replies: ordered.slice(0, PENDING_SHOWN).map((r) => view(r, apps)),
    total: rows.length,
    receipts: rows.filter((r) => plainReceipt(r, r.applicationId ? apps.get(r.applicationId)?.stage : undefined)).length,
  };
}

/** Mensagens de uma candidatura: as que esperam conferência e as confirmadas, da mais nova para a mais antiga. */
export async function repliesOf(applicationId: string): Promise<ReplyView[]> {
  const app = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: applicationCard });
  const rows = await prisma.companyReply.findMany({ where: { applicationId, status: { in: ["PENDING", "CONFIRMED"] } }, orderBy: { receivedAt: "desc" }, take: 100 });
  const apps = new Map([[app.id, app]]);
  return rows.map((r) => view(r, apps)).sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING"));
}

/** Candidaturas que podem receber uma resposta: as em andamento, as em preparação e, por fim, as encerradas. */
export async function replyTargets(userId: string, profileId: string): Promise<ApplicationCard[]> {
  const apps = await prisma.application.findMany({ where: { profileId, profile: { userId } }, select: applicationCard, orderBy: { stageChangedAt: "desc" }, take: 300 });
  const order = (s: Stage) => (isFinished(s) ? 2 : isPreparing(s) ? 1 : 0);
  return apps.sort((a, b) => order(a.stage) - order(b.stage));
}

/** Para o painel: quantas esperam, sem abrir o conteúdo. */
export const pendingReplyCount = (userId: string, profileId: string) => prisma.companyReply.count({ where: { profileId, profile: { userId }, status: "PENDING" } });

// ───────────────────────────── Limpeza e exportação ─────────────────────────────

export async function cleanupReplies(now = new Date()): Promise<number> {
  const before = (days: number) => ({ lt: new Date(now.getTime() - days * 86_400_000) });
  const { count } = await prisma.companyReply.deleteMany({
    where: { OR: [{ status: "PENDING", createdAt: before(PENDING_DAYS) }, { status: "DISMISSED", createdAt: before(DISMISSED_DAYS), decidedAt: before(DISMISSED_DAYS) }] },
  });
  return count;
}

export async function exportReplies(profileId: string) {
  const rows = await prisma.companyReply.findMany({ where: { profileId, status: { not: "DISMISSED" } }, orderBy: { receivedAt: "asc" } });
  return rows.map((r) => ({ candidatura: r.applicationId, tipo: REPLY_INFO[kindOf(r)].label, origem: r.source, situacao: r.status, recebidaEm: r.receivedAt, entrevistaSugerida: r.interviewAt, indicios: r.evidence, avisos: r.warnings, conteudo: readContent(r) }));
}
