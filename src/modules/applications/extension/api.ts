import "server-only";
import { findBrazilState } from "@/lib/brazil";
import { countryCode3, countryName } from "@/lib/countries";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { aiAccess } from "@/modules/ai/consent";
import { processTask } from "@/modules/ai/queue";
import { FILE_KIND_INFO, sniffFile } from "@/modules/documents/sniff";
import { registerLink } from "@/modules/opportunities/link";
import { NotFoundError } from "@/modules/profiles/access";
import type { Application, ApplicationSubmission } from "@/generated/prisma/client";
import { answerQuestion, collectFinalAnswers, draftableKeys, learnAnswers, requestDrafts, syncForm } from "../answers";
import { platformOf } from "../channel";
import { ApplicationError } from "../errors";
import { addEvent, type Db } from "../events";
import { readApplicationFile, sha256Buffer, storeApplicationFile } from "../files";
import { formFacts, type FormFacts } from "../form/facts";
import type { FieldKind } from "../form/rules";
import { freezeDocuments, freezeLetter, freezeResume } from "../freeze";
import { jobKey, pageAddress, recordAddress, sameJob } from "../job-key";
import { usage } from "../limits";
import { lockSending, unresolvedSend } from "../queue";
import { createApplication, ownedApplication, setDocuments } from "../service";
import { applicationSettings, toLimitSettings } from "../settings";
import { isPreparing, PREPARING, STAGE_LABELS } from "../stages";
import { claimSend, completeSend, expireLeases, failSend, releaseSend, sendingStatus, settleUncertain } from "../submissions";
import { copyTexts } from "../texts";
import { disconnectExtension, type ExtensionSession } from "./connections";
import {
  EXTENSION_VERSION,
  type ApplicationView,
  type DocumentOption,
  type ExtensionAction,
  type ExtensionRequest,
  type FieldHints,
  type FieldView,
  type QueueItem,
  type SiteView,
} from "./protocol";

/**
 * O que a extensão do navegador pode pedir ao Farol. Cada ação vale só para o perfil conectado: uma
 * candidatura de outro perfil da mesma conta não existe para esta conexão.
 */

/** Recusa com código, para a extensão saber o que oferecer à pessoa. */
export class ExtensionError extends Error {
  constructor(
    message: string,
    readonly code: "ai" | "blocked_site" | "sent" | "resume",
    readonly status = 409,
  ) {
    super(message);
    this.name = "ExtensionError";
  }
}

const QUEUE_MAX = 30;
const OPEN_MAX = 30;
/** O histórico registra a leitura do formulário no máximo uma vez a cada meia hora. */
const FORM_EVENT_EVERY_MS = 30 * 60_000;
const AI_DEADLINE_MS = 240_000;
const LEASE_MS = 10 * 60_000;
const DAY_MS = 86_400_000;

async function own(s: ExtensionSession, applicationId: string): Promise<Application> {
  const app = await ownedApplication(s.userId, applicationId);
  if (app.profileId !== s.profileId) throw new NotFoundError("Candidatura não encontrada neste perfil");
  return app;
}

function siteView(url: string): SiteView {
  const p = platformOf(url);
  return { key: p.key, label: p.key === "site" ? new URL(url).hostname.replace(/^www\./, "") : p.label, mode: p.fill, channel: p.channel, help: p.help };
}

async function applicationView(app: Application): Promise<ApplicationView> {
  const [approved, unresolved] = await Promise.all([
    prisma.applicationSubmission.count({ where: { applicationId: app.id, method: "EXTENSION", status: { in: ["QUEUED", "SENDING"] } } }),
    unresolvedSend(prisma, app.id),
  ]);
  return {
    id: app.id,
    title: app.title,
    company: app.company,
    stage: STAGE_LABELS[app.stage],
    open: isPreparing(app.stage),
    approved: approved > 0,
    unconfirmed: unresolved?.status === "UNCERTAIN" ? { submission: unresolved.id, ago: Math.max(0, Date.now() - (unresolved.sentAt ?? unresolved.updatedAt).getTime()) } : null,
    resumeId: app.resumeId,
    letterId: app.coverLetterId,
    url: app.applyUrl ?? app.jobUrl,
    sentAt: app.sentAt?.toISOString() ?? null,
  };
}

/** Currículos e cartas que servem para esta candidatura: os do perfil e os feitos para a vaga dela. */
async function documentOptions(app: Application): Promise<{ resumes: DocumentOption[]; letters: DocumentOption[] }> {
  const [resumes, letters] = await Promise.all([
    prisma.resume.findMany({
      where: { profileId: app.profileId, OR: [{ kind: { not: "TAILORED" } }, ...(app.matchId ? [{ matchId: app.matchId }] : []), ...(app.resumeId ? [{ id: app.resumeId }] : [])] },
      orderBy: [{ kind: "desc" }, { updatedAt: "desc" }],
      take: 40,
      select: { id: true, title: true },
    }),
    prisma.coverLetter.findMany({
      where: { profileId: app.profileId, OR: [...(app.matchId ? [{ matchId: app.matchId }] : []), ...(app.coverLetterId ? [{ id: app.coverLetterId }] : []), { matchId: null }] },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, title: true },
    }),
  ]);
  return { resumes, letters };
}

/** Candidatura do perfil para a página aberta, mesmo que o endereço dela seja outro (anúncio, formulário, confirmação). */
async function findApplication(profileId: string, url: string): Promise<Application | null> {
  const key = jobKey(url);
  if (!key) return null;
  const rows = await prisma.application.findMany({
    where: { profileId, OR: [{ jobUrl: { contains: key.needle } }, { applyUrl: { contains: key.needle } }] },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.find((r) => sameJob(r.applyUrl, url) || sameJob(r.jobUrl, url)) ?? null;
}

/** Vaga já encontrada pelo perfil, ainda sem candidatura. */
async function findMatch(profileId: string, url: string) {
  const key = jobKey(url);
  if (!key) return null;
  const rows = await prisma.opportunityMatch.findMany({
    where: { profileId, application: null, opportunity: { url: { contains: key.needle } } },
    orderBy: { firstMatchedAt: "desc" },
    take: 30,
    select: { id: true, aiScore: true, opportunity: { select: { title: true, company: true, url: true } } },
  });
  const found = rows.find((r) => sameJob(r.opportunity.url, url));
  return found ? { matchId: found.id, title: found.opportunity.title, company: found.opportunity.company, score: found.aiScore } : null;
}

/** Outras formas do telefone e do lugar em que a pessoa mora: cada site aceita de um jeito. */
function hintsFor(kind: FieldKind | null, f: FormFacts): FieldHints | null {
  if (kind === "phone") return f.phone ? { national: f.phone.national } : null;
  if ((kind !== "location" && kind !== "city") || !f.city) return null;
  const state = findBrazilState(f.state);
  const unique = (list: (string | null | undefined)[]) => [...new Set(list.filter((v): v is string => Boolean(v)))];
  return {
    city: f.city,
    region: unique([f.state, state?.name, state?.code]),
    country: f.country ? unique([...["pt-BR", "en", "es"].map((locale) => countryName(f.country, locale)), countryCode3(f.country), f.country]) : [],
  };
}

const detail = async (app: Application) => ({ application: await applicationView(app), documents: await documentOptions(app) });

type Handlers = { [A in ExtensionAction]: (s: ExtensionSession, input: ExtensionRequest<A>) => Promise<object> };

export const handlers: Handlers = {
  /** Perfil conectado, limites e o que está na fila. */
  async contexto(s) {
    const now = new Date();
    await expireLeases(now, s.profileId);
    const [{ settings, records, check }, queued, open, access] = await Promise.all([
      sendingStatus(s.profileId, { source: "", operationIds: [] }, now),
      prisma.applicationSubmission.findMany({
        where: { profileId: s.profileId, method: "EXTENSION", status: "QUEUED", application: { stage: { in: [...PREPARING] } } },
        orderBy: { approvedAt: "asc" },
        take: QUEUE_MAX,
        select: { notBefore: true, application: { select: { id: true, title: true, company: true, applyUrl: true, jobUrl: true } } },
      }),
      prisma.application.findMany({
        where: { profileId: s.profileId, stage: { in: [...PREPARING] }, channel: { not: "EMAIL" } },
        orderBy: { stageChangedAt: "desc" },
        take: OPEN_MAX,
        select: { id: true, title: true, company: true },
      }),
      aiAccess(s.userId, s.profileId),
    ]);
    const used = usage(toLimitSettings(settings), records, now);
    const queue = queued.map(({ notBefore, application: a }): QueueItem => {
      const url = a.applyUrl ?? a.jobUrl;
      return { application: a.id, title: a.title, company: a.company, url, site: siteView(url).label, notBefore: notBefore && notBefore > now ? notBefore.toISOString() : null };
    });
    return {
      profile: { label: s.profileLabel, name: s.personName },
      farol: env().APP_URL,
      version: EXTENSION_VERSION,
      autoSubmit: settings.formAutoSubmit,
      ai: access.ok,
      limits: {
        ok: check.ok,
        message: check.reasons.map((r) => r.message).join(" ") || null,
        nextAt: check.nextAt?.toISOString() ?? null,
        today: used.today,
        week: used.week,
        daily: settings.dailyLimit,
        weekly: settings.weeklyLimit,
      },
      queue,
      open,
    };
  },

  /** O que o Farol sabe da página aberta. */
  async pagina(s, { url, application }) {
    const site = siteView(url);
    // O endereço vale mais: a pessoa pode ter aberto outra vaga na mesma aba.
    const app = (await findApplication(s.profileId, url)) ?? (application ? await own(s, application) : null);
    if (app) return { site, ...(await detail(app)), suggestion: null };
    return { site, application: null, documents: null, suggestion: await findMatch(s.profileId, url) };
  },

  /** Cria a candidatura da página: de uma vaga já encontrada ou registrando o endereço. */
  async candidatura(s, input) {
    const existing = await findApplication(s.profileId, input.url);
    if (existing) return detail(existing);
    let matchId = input.matchId ?? null;
    if (!matchId) matchId = (await registerLink(s.userId, s.profileId, { url: pageAddress(input.url), title: input.title || null, company: input.company || null }, s.meta)).matchId;
    const { id } = await createApplication(s.userId, s.profileId, matchId, s.meta);
    return detail(await own(s, id));
  },

  async documentos(s, input) {
    const app = await own(s, input.application);
    await setDocuments(s.userId, app.id, { resumeId: input.resume, coverLetterId: input.letter }, s.meta);
    return detail(await own(s, app.id));
  },

  /** Recebe os campos lidos na página e devolve o que escrever em cada um. */
  async formulario(s, input) {
    let app = await own(s, input.application);
    if (!isPreparing(app.stage)) throw new ExtensionError("Esta candidatura já foi enviada. O Farol não preenche de novo para não repetir o envio.", "sent");
    const site = siteView(input.url);
    if (site.mode === "copy") throw new ExtensionError("Os termos deste site não permitem preenchimento automático. Use os textos prontos para copiar.", "blocked_site", 403);
    if (!sameJob(app.applyUrl ?? app.jobUrl, input.url) && jobKey(input.url)) {
      // O formulário fica em outro endereço (ex.: a vaga veio de um agregador): guarda para reconhecer da próxima vez.
      app = await prisma.application.update({ where: { id: app.id }, data: { applyUrl: pageAddress(input.url) || app.applyUrl, platform: site.key === "site" ? app.platform : site.key } });
    }
    const [sync, letter, access] = await Promise.all([
      syncForm(s.userId, app, input.fields),
      app.coverLetterId ? prisma.coverLetter.findFirst({ where: { id: app.coverLetterId, profileId: app.profileId }, select: { body: true } }) : null,
      aiAccess(s.userId, s.profileId),
    ]);
    const facts = formFacts(sync.profile);
    const fields = sync.fields.map((p): FieldView => {
      const base = { id: p.field.id, key: p.key, status: p.answer.status, values: p.answer.values, note: p.answer.note, origin: p.answer.origin, kind: p.kind, type: p.field.type, file: null, hints: hintsFor(p.kind, facts) };
      if (p.kind === "resume" && p.field.type === "FILE")
        return app.resumeId ? { ...base, status: "READY", note: null, file: "resume" } : { ...base, note: "Escolha o currículo desta candidatura." };
      if (p.kind === "coverLetter") {
        if (!letter?.body.trim()) return { ...base, note: p.field.required ? "Este formulário pede carta. Gere uma no Farol ou escreva na página." : "Opcional: esta candidatura não tem carta." };
        if (p.field.type === "FILE") return { ...base, status: "READY", note: null, file: "letter" };
        if (p.field.type === "TEXT" || p.field.type === "LONG_TEXT") return { ...base, status: "READY", values: [letter.body], note: null, origin: "PERSON" };
      }
      return base;
    });
    const recent = await prisma.applicationEvent.count({ where: { applicationId: app.id, kind: "form", createdAt: { gt: new Date(Date.now() - FORM_EVENT_EVERY_MS) } } });
    if (!recent) await addEvent(prisma, app.id, { kind: "form", actor: "EXTENSION", summary: `Formulário aberto em ${site.label}: ${fields.length} ${fields.length === 1 ? "campo lido" : "campos lidos"}.` });
    return { fields, pendingAi: sync.pendingAi.length, ai: access.ok, aiMessage: access.ok ? null : access.message };
  },

  /** Pede à IA os rascunhos que faltam e espera terminar. A extensão lê as respostas de novo em seguida. */
  async ia(s, input) {
    const app = await own(s, input.application);
    const keys = await draftableKeys(app.id);
    if (!keys.length) return { done: true, message: null };
    const access = await aiAccess(s.userId, s.profileId);
    if (!access.ok) throw new ExtensionError(access.message, "ai");
    const taskId = await requestDrafts(s.userId, app, keys, s.meta);
    if (!taskId) throw new ExtensionError("A IA não está disponível para este perfil.", "ai");
    await processTask(taskId, { deadline: Date.now() + AI_DEADLINE_MS, wait: true });
    const task = await prisma.aiTask.findUnique({ where: { id: taskId }, select: { status: true, error: true } });
    if (task?.status === "DONE") return { done: true, message: null };
    if (task?.status === "FAILED" || task?.status === "CANCELED") throw new ExtensionError(task.error ?? "A IA não conseguiu responder.", "ai", 502);
    return { done: false, message: "Os provedores de IA estão no limite agora. O Farol tenta de novo sozinho em alguns minutos." };
  },

  async resposta(s, input) {
    const app = await own(s, input.application);
    return answerQuestion(s.userId, app.id, { key: input.key, values: input.values, remember: input.remember }, s.meta);
  },

  /** Textos para copiar, nos sites em que a extensão não toca na página. */
  async textos(s, input) {
    const app = input.application ? await own(s, input.application) : null;
    return { groups: await copyTexts(s.userId, s.profileId, app) };
  },

  /** Currículo ou carta em PDF: a cópia aprovada, se houver; senão, a versão de agora. */
  async arquivo(s, input) {
    const app = await own(s, input.application);
    const approved = await prisma.applicationSubmission.findFirst({ where: { applicationId: app.id, method: "EXTENSION", status: { in: ["QUEUED", "SENDING"] } }, orderBy: { createdAt: "desc" }, select: { resumeFileId: true, letterFileId: true } });
    let fileId = input.kind === "resume" ? approved?.resumeFileId : approved?.letterFileId;
    if (!fileId && input.kind === "resume" && app.resumeId) fileId = (await freezeResume(s.userId, app.profileId, app.resumeId, s.meta))?.file.id;
    if (!fileId && input.kind === "letter" && app.coverLetterId) fileId = (await freezeLetter(s.userId, app.profileId, app.coverLetterId))?.file.id;
    if (!fileId) throw new ExtensionError(input.kind === "resume" ? "Escolha o currículo desta candidatura." : "Esta candidatura não tem carta.", "resume");
    const { file, data } = await readApplicationFile(s.userId, fileId);
    return { name: file.name, mimeType: file.mimeType, sha256: file.sha256, data: data.toString("base64") };
  },

  /** Autorização para a própria extensão clicar em Enviar: só o que a pessoa aprovou, dentro dos limites. */
  async permissao(s, input) {
    const app = await own(s, input.application);
    const refuse = (reason: "unresolved" | "taken" | "off" | "approval" | "limits", message: string, nextAt: Date | null = null) => ({ ok: false, reason, message, nextAt: nextAt?.toISOString() ?? null });
    const unconfirmed = () => refuse("unresolved", "O último envio desta candidatura ficou sem confirmação. Confira se ele saiu antes de enviar de novo.");
    const taken = () => refuse("taken", "Este envio já está em andamento em outra janela.");
    const open = await unresolvedSend(prisma, app.id);
    if (open) return open.status === "UNCERTAIN" ? unconfirmed() : taken();
    if (!(await applicationSettings(s.profileId)).formAutoSubmit) return refuse("off", "O envio pela extensão está desligado nos seus limites: clique em Enviar na página.");
    const queued = await prisma.applicationSubmission.findFirst({ where: { applicationId: app.id, method: "EXTENSION", status: "QUEUED", approvedBy: "PERSON" }, orderBy: { approvedAt: "desc" }, select: { id: true } });
    if (!queued) return refuse("approval", "Esta candidatura não está aprovada no Farol: clique em Enviar na página.");
    const claim = await claimSend(queued.id);
    if (claim.ok) return { ok: true, submission: claim.submission.id };
    if (claim.reason === "limits") return refuse("limits", claim.check?.reasons.map((r) => r.message).join(" ") || "Fora dos seus limites.", claim.check?.nextAt ?? null);
    return claim.reason === "unresolved" ? unconfirmed() : taken();
  },

  /** A candidatura saiu: guarda o que foi no formulário, o arquivo, a página e a imagem. */
  async envio(s, input) {
    const app = await own(s, input.application);
    const url = recordAddress(input.url) || null;
    const open = await openSubmission(s, app, input.submission ?? null, url);
    if (!open) return { ok: true, already: true, learned: 0, warnings: [] };
    const warnings: string[] = [];

    const resume = await attachedResume(s, open, input.resume, warnings);
    let screenshotFileId: string | null = null;
    if (input.screenshot) {
      const data = Buffer.from(input.screenshot, "base64");
      const kind = sniffFile(data);
      if (kind === "jpg" || kind === "png") {
        screenshotFileId = await keep(warnings, "a imagem da página", async () => {
          const day = new Date().toISOString().slice(0, 10);
          return (await storeApplicationFile({ userId: s.userId, profileId: s.profileId, kind: "SCREENSHOT", name: `envio-${day}.${FILE_KIND_INFO[kind].ext}`, mimeType: FILE_KIND_INFO[kind].mime, data })).id;
        });
      }
    }
    const final = await collectFinalAnswers(app, input.answers);
    // Sem a hora do clique, um envio que tinha ficado em dúvida guarda a data dele, não a da resposta da pessoa.
    const at = input.ago != null ? new Date(Date.now() - Math.min(input.ago, 60 * DAY_MS)) : input.evidence === "person" && open.status === "UNCERTAIN" ? (open.sentAt ?? undefined) : undefined;
    const closed = await completeSend(
      s.userId,
      open.id,
      { evidence: input.evidence, url, screenshotFileId, answers: final.kept, ...resume, letter: input.letter ?? undefined },
      {
        actor: "EXTENSION",
        summary: input.evidence === "confirmation_page" ? "Candidatura enviada: o site mostrou a confirmação." : "Candidatura enviada: você confirmou na extensão.",
        at,
        notifyPerson: open.status === "SENDING" && Boolean(input.submission),
      },
      s.meta,
    );
    // Só quem fechou o registro ensina o banco: dois avisos do mesmo envio não contam a mesma resposta duas vezes.
    return { ok: true, already: !closed, learned: closed ? await learnAnswers(s.userId, app, final, s.meta) : 0, warnings };
  },

  /**
   * Um envio que não chegou ao fim. `release` devolve à fila o que não saiu; se já tinha passado tempo demais
   * e virado dúvida, registra a resposta da pessoa. Os outros dizem que falhou ou que ninguém sabe.
   */
  async erro(s, input) {
    const app = await own(s, input.application);
    const submission = await prisma.applicationSubmission.findFirst({ where: { id: input.submission, applicationId: app.id, status: { in: ["SENDING", "UNCERTAIN"] } }, select: { id: true, status: true } });
    if (!submission) return { ok: false };
    if (submission.status === "UNCERTAIN") {
      if (input.outcome !== "release") return { ok: false };
      await settleUncertain(s.userId, submission.id, false, s.meta);
    } else if (input.outcome === "release") await releaseSend(submission.id, input.message);
    else await failSend(s.userId, submission.id, input.outcome === "failed" ? "FAILED" : "UNCERTAIN", input.message, "EXTENSION");
    return { ok: true };
  },

  async desconectar(s) {
    return { ok: await disconnectExtension(s.userId, s.connectionId, s.meta) };
  },
};

/**
 * Envio a fechar: o que a extensão indicou (pode ser um e-mail que ficou em dúvida), o aprovado para o site ou
 * um novo, com os documentos congelados agora, quando a pessoa enviou direto pela página. Nulo quando a
 * candidatura já saiu da preparação: este envio já foi registrado. Se a pessoa a trouxe de volta para se
 * candidatar outra vez, é um envio novo.
 */
async function openSubmission(s: ExtensionSession, app: Application, submissionId: string | null, url: string | null): Promise<ApplicationSubmission | null> {
  const find = (db: Db, id: string | null) =>
    db.applicationSubmission.findFirst({ where: { applicationId: app.id, ...(id ? { id } : { method: "EXTENSION" }), status: { in: ["QUEUED", "SENDING", "UNCERTAIN"] } }, orderBy: { createdAt: "desc" } });
  const existing = await find(prisma, submissionId);
  if (existing) return existing;
  if (!isPreparing(app.stage)) return null;
  const docs = await freezeDocuments(s.userId, app, s.meta);
  return prisma.$transaction(async (tx) => {
    // Dois avisos do mesmo envio ao mesmo tempo viram um registro só.
    await lockSending(tx, app.profileId);
    const current = await find(tx, null);
    if (current) return current;
    if (!isPreparing((await tx.application.findUniqueOrThrow({ where: { id: app.id }, select: { stage: true } })).stage)) return null;
    return tx.applicationSubmission.create({
      data: { applicationId: app.id, profileId: app.profileId, method: "EXTENSION", status: "SENDING", approvedBy: "PERSON", leaseUntil: new Date(Date.now() + LEASE_MS), url, ...docs },
    });
  });
}

/** Sem espaço na conta, o envio é registrado do mesmo jeito, só sem o arquivo. */
async function keep(warnings: string[], what: string, store: () => Promise<string>): Promise<string | null> {
  try {
    return await store();
  } catch (err) {
    if (!(err instanceof ApplicationError)) throw err;
    warnings.push(`Não foi possível guardar ${what}: ${err.message}`);
    return null;
  }
}

/** O arquivo que estava no formulário, quando não é o que o Farol preparou. */
async function attachedResume(
  s: ExtensionSession,
  submission: ApplicationSubmission,
  attached: ExtensionRequest<"envio">["resume"],
  warnings: string[],
): Promise<{ resumeFileId?: string | null; resumeTitle?: string | null }> {
  // Não deu para saber o que estava no campo: vale o que foi preparado.
  if (attached === undefined) return {};
  if (attached === null) return { resumeFileId: null, resumeTitle: null };
  const prepared = submission.resumeFileId ? await prisma.applicationFile.findUnique({ where: { id: submission.resumeFileId }, select: { sha256: true } }) : null;
  if (prepared?.sha256 === attached.sha256) return {};
  const data = attached.data ? Buffer.from(attached.data, "base64") : null;
  if (!data || sha256Buffer(data) !== attached.sha256) {
    warnings.push("O arquivo anexado na página não é o do Farol e era grande demais para guardar: ficou só o nome dele.");
    return { resumeFileId: null, resumeTitle: attached.name };
  }
  const kind = sniffFile(data);
  const fileId = await keep(warnings, "o arquivo anexado", async () =>
    (
      await storeApplicationFile({
        userId: s.userId,
        profileId: s.profileId,
        kind: "ATTACHMENT",
        name: attached.name || "curriculo",
        mimeType: kind ? FILE_KIND_INFO[kind].mime : "application/octet-stream",
        data,
        sourceKey: `attachment:${attached.sha256}`,
      })
    ).id,
  );
  return { resumeFileId: fileId, resumeTitle: attached.name || "Arquivo anexado na página" };
}
