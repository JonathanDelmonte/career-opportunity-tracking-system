import "server-only";
import { prisma } from "@/lib/db";
import { documentLocale } from "@/lib/languages";
import { logger } from "@/lib/logger";
import { zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import type { RequestMeta } from "@/modules/audit/audit";
import { aiAccess } from "@/modules/ai/consent";
import { enqueueTask } from "@/modules/ai/queue";
import { notify } from "@/modules/notifications/service";
import { refreshStaleMatches } from "@/modules/opportunities/evaluations";
import { matchPosting, POSTING_MATCH_SELECT, prepareCriteria, type PostingForMatch } from "@/modules/search/matching";
import { companyKey, titleKey } from "@/modules/sources/normalize";
import { containsPhrase, normalizeText } from "@/modules/sources/text";
import { prepareQuestions } from "./answers";
import { platformOf } from "./channel";
import { hasApplicationConsent, minorWithoutGuardian, UNATTENDED_OFF, unattendedAllowed } from "./consent";
import { addEvent } from "./events";
import { createApplication } from "./service";
import { applicationSettings, toSearchCriteria, type AutoCriteria } from "./settings";
import { approveApplications } from "./submissions";

/**
 * Modo automático (seção 8.2 do pedido). O Farol escolhe, entre as vagas já encontradas e analisadas, as
 * que atendem aos critérios da pessoa, cria a candidatura e pede à IA o currículo e a carta. Tudo para em
 * "Aguardando aprovação". A única exceção é a vaga que pede currículo por e-mail, com a opção de envio sem
 * confirmação ligada, e nunca em perfil de menor de idade.
 */

export interface CandidateMatch {
  aiScore: number | null;
  eligibilityStatus: string | null;
  opportunity: PostingForMatch;
}

const listed = (company: string | null, list: readonly string[]) => {
  if (!company) return false;
  const [key, norm] = [companyKey(company), normalizeText(company)];
  return list.some((item) => (key !== "" && companyKey(item) === key) || containsPhrase(norm, normalizeText(item)));
};

/** A vaga atende aos critérios? Devolve o motivo de ficar de fora, ou nulo se atende. */
export function autoRejection(match: CandidateMatch, criteria: AutoCriteria, now: Date): string | null {
  if (match.aiScore === null) return "sem análise de compatibilidade";
  if (match.aiScore < criteria.minScore) return "compatibilidade abaixo do mínimo";
  const conditional = match.eligibilityStatus === "CONDITIONAL" || match.eligibilityStatus === "UNKNOWN";
  if (match.eligibilityStatus !== "ELIGIBLE" && !(criteria.includeConditional && conditional)) return "elegibilidade não confirmada";
  const { company } = match.opportunity;
  if (listed(company, criteria.blockedCompanies)) return "empresa bloqueada";
  if (criteria.allowedCompanies.length && !listed(company, criteria.allowedCompanies)) return "empresa fora da lista";
  const outcome = matchPosting(match.opportunity, prepareCriteria(toSearchCriteria(criteria)), now);
  return outcome.matched ? null : outcome.reason;
}

/** O que `autoRejection` precisa saber da vaga. */
const CANDIDATE_SELECT = { aiScore: true, eligibilityStatus: true, opportunity: { select: { ...POSTING_MATCH_SELECT, url: true } } } as const;

/**
 * Por que as regras da pessoa não autorizam este envio sem confirmação. Nulo quando autorizam. É conferido
 * ao entrar na fila e de novo na hora de sair, porque a espera pode durar horas: nesse tempo a opção pode ter
 * sido desligada, ou a empresa bloqueada.
 */
export async function ruleProblem(userId: string, app: { id: string; profileId: string }, now = new Date()): Promise<string | null> {
  if (!(await unattendedAllowed(userId, app.profileId, now))) return UNATTENDED_OFF;
  await refreshStaleMatches(userId, app.profileId);
  const [{ criteria }, row] = await Promise.all([
    applicationSettings(app.profileId),
    prisma.application.findUnique({ where: { id: app.id }, select: { match: { select: CANDIDATE_SELECT } } }),
  ]);
  if (!row?.match) return "A vaga não está mais na sua lista.";
  const reason = autoRejection(row.match, criteria, now);
  return reason ? `A vaga não atende mais aos seus critérios (${reason}).` : null;
}

/** Vagas olhadas por rodada e por perfil. */
const LOOKUP = 200;
const WINDOW_DAYS = 14;

export interface AutomationSummary {
  profiles: number;
  prepared: number;
  ready: number;
  queued: number;
}

const jobKey = (title: string, company: string | null) => `${companyKey(company)}|${titleKey(title)}`;

async function baseResume(profileId: string): Promise<{ id: string } | null> {
  return prisma.resume.findFirst({ where: { profileId, kind: { not: "TAILORED" } }, orderBy: [{ kind: "asc" }, { createdAt: "asc" }], select: { id: true } });
}

async function prepareForProfile(userId: string, profileId: string, opts: { now: Date; deadline: number; meta: RequestMeta }): Promise<number> {
  const { now, meta } = opts;
  const settings = await applicationSettings(profileId);
  if (!(await aiAccess(userId, profileId)).ok) return 0;
  const base = await baseResume(profileId);
  if (!base) return 0;

  const dayStart = zonedTimeToUtc(zonedParts(now, settings.timeZone), 0, settings.timeZone);
  const today = await prisma.application.findMany({ where: { profileId, origin: "AUTO", createdAt: { gte: dayStart } }, select: { operationIds: true } });
  let room = settings.autoDailyMax - today.length;
  if (room <= 0) return 0;
  const perOperation = new Map<string, number>();
  const count = (ids: readonly string[]) => ids.forEach((op) => perOperation.set(op, (perOperation.get(op) ?? 0) + 1));
  today.forEach((a) => count(a.operationIds));

  await refreshStaleMatches(userId, profileId);
  const [matches, before] = await Promise.all([
    prisma.opportunityMatch.findMany({
      where: {
        profileId,
        status: { in: ["NEW", "SAVED"] },
        application: { is: null },
        aiScore: { gte: settings.criteria.minScore },
        eligibilityStatus: { in: settings.criteria.includeConditional ? ["ELIGIBLE", "CONDITIONAL", "UNKNOWN"] : ["ELIGIBLE"] },
        firstMatchedAt: { gte: new Date(now.getTime() - WINDOW_DAYS * 86_400_000) },
        opportunity: { closedAt: null },
      },
      orderBy: [{ aiScore: "desc" }, { firstMatchedAt: "desc" }],
      take: LOOKUP,
      select: { id: true, operationIds: true, ...CANDIDATE_SELECT },
    }),
    prisma.application.findMany({ where: { profileId, createdAt: { gte: new Date(now.getTime() - 180 * 86_400_000) } }, select: { title: true, company: true } }),
  ]);
  // A mesma vaga republicada não gera uma segunda candidatura sozinha.
  const applied = new Set(before.map((a) => jobKey(a.title, a.company)));

  let prepared = 0;
  for (const m of matches) {
    if (room <= 0 || Date.now() > opts.deadline - 20_000) break;
    const { title, company, url, language } = m.opportunity;
    if (autoRejection(m, settings.criteria, now) || applied.has(jobKey(title, company))) continue;
    if (m.operationIds.some((op) => (perOperation.get(op) ?? 0) >= settings.autoOperationMax)) continue;
    // Site que não permite automação: preparar sozinho não adianta, a pessoa decide na lista de vagas.
    if (platformOf(url).fill === "copy") continue;
    try {
      const { id, created } = await createApplication(userId, profileId, m.id, meta, { origin: "AUTO" });
      if (!created) continue;
      await addEvent(prisma, id, { kind: "note", actor: "AUTOMATION", summary: `Escolhida pelos seus critérios: compatibilidade ${m.aiScore}, mínimo ${settings.criteria.minScore}.` });
      const locale = documentLocale(language);
      await enqueueTask({ userId, profileId, type: "TAILORED_RESUME", matchId: m.id, params: { language: locale, baseResumeId: base.id }, origin: "AUTO", dedupe: `${locale}:${base.id}` });
      if (settings.autoCoverLetter) await enqueueTask({ userId, profileId, type: "COVER_LETTER", matchId: m.id, params: { language: locale }, origin: "AUTO", dedupe: locale });
      await prepareQuestions(userId, id, meta, "AUTO");
      applied.add(jobKey(title, company));
      count(m.operationIds);
      prepared++;
      room--;
    } catch (err) {
      logger.error({ err, matchId: m.id }, "falha ao preparar candidatura automática");
    }
  }
  await prisma.applicationSettings.updateMany({ where: { profileId }, data: { autoLastRunAt: now } });
  return prepared;
}

/** O envio sem confirmação só vale para e-mail, e nunca numa candidatura em que a pessoa já mexeu: ela está cuidando dessa. */
async function maySendUnattended(userId: string, app: { id: string; profileId: string; channel: string }, now: Date): Promise<boolean> {
  if (app.channel !== "EMAIL" || (await ruleProblem(userId, app, now))) return false;
  return !(await prisma.applicationEvent.count({ where: { applicationId: app.id, actor: "PERSON", kind: { in: ["stage", "documents", "answers", "queue"] } } }));
}

/**
 * Candidaturas automáticas cujos documentos ficaram prontos: vão para "Aguardando aprovação" ou, com o
 * envio sem confirmação, direto para a fila de e-mail. Isso acontece uma vez por candidatura: se a pessoa a
 * trouxer de volta para a preparação, o próximo passo é dela.
 */
export async function finishAutomatic(opts: { now: Date; deadline: number; meta: RequestMeta }): Promise<{ ready: number; queued: number }> {
  const { now, meta } = opts;
  const waiting = await prisma.application.findMany({
    where: {
      origin: "AUTO",
      stage: { in: ["SELECTED", "RESUME_READY"] },
      createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) },
      events: { none: { OR: [{ toStage: "AWAITING_APPROVAL" }, { kind: "stage", actor: "PERSON" }] } },
    },
    select: { id: true, profileId: true, matchId: true, stage: true, resumeId: true, coverLetterId: true, title: true, channel: true, profile: { select: { userId: true } } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const ready = new Map<string, { userId: string; items: { id: string; title: string }[] }>();
  let queued = 0;
  for (const app of waiting) {
    if (Date.now() > opts.deadline - 15_000) break;
    const running = app.matchId ? await prisma.aiTask.count({ where: { matchId: app.matchId, type: { in: ["TAILORED_RESUME", "COVER_LETTER", "FORM_ANSWERS"] }, status: { in: ["QUEUED", "RUNNING"] } } }) : 0;
    if (running) continue;
    const { userId } = app.profile;
    const settings = await applicationSettings(app.profileId);
    const fallback = app.resumeId ? null : await baseResume(app.profileId);
    if (!app.resumeId && !fallback) continue;
    const noLetter = settings.autoCoverLetter && !app.coverLetterId;
    await prisma.$transaction(async (tx) => {
      await tx.application.update({ where: { id: app.id }, data: { stage: "AWAITING_APPROVAL", stageChangedAt: now, ...(fallback ? { resumeId: fallback.id } : {}) } });
      const problems = [fallback ? "A IA não gerou o currículo personalizado: ficou o seu currículo principal." : "", noLetter ? "A carta não pôde ser gerada." : ""].filter(Boolean);
      await addEvent(tx, app.id, {
        kind: "stage",
        actor: "AUTOMATION",
        fromStage: app.stage,
        toStage: "AWAITING_APPROVAL",
        summary: `${problems.length ? problems.join(" ") : "Documentos prontos."} Falta você conferir e aprovar.`,
      });
    });

    if (!fallback && !noLetter && !settings.pausedAt && (await maySendUnattended(userId, app, now))) {
      const { approved, refused } = await approveApplications(userId, [app.id], meta, { approvedBy: "RULE" });
      if (approved.length) {
        queued++;
        continue;
      }
      if (refused[0]) await addEvent(prisma, app.id, { kind: "queue", actor: "AUTOMATION", summary: `Não entrou na fila sozinha: ${refused[0].reason}` });
    }
    const entry = ready.get(app.profileId) ?? { userId, items: [] };
    entry.items.push({ id: app.id, title: app.title });
    ready.set(app.profileId, entry);
  }

  let total = 0;
  for (const [profileId, { userId, items }] of ready) {
    total += items.length;
    const names = items.slice(0, 3).map((i) => i.title).join("; ");
    await notify({
      userId,
      profileId,
      kind: "application_ready",
      title: items.length === 1 ? "Candidatura pronta para aprovar" : `${items.length} candidaturas prontas para aprovar`,
      body: `${names}${items.length > 3 ? `; e mais ${items.length - 3}` : ""}. Confira os documentos antes de enviar.`.slice(0, 600),
      link: items.length === 1 ? `/candidaturas/${items[0]!.id}` : "/candidaturas",
    });
  }
  return { ready: total, queued };
}

/** Rodada do modo automático para todos os perfis com ele ligado. */
export async function runAutomation(opts: { deadline: number; meta: RequestMeta; now?: Date }): Promise<AutomationSummary> {
  const now = opts.now ?? new Date();
  const summary: AutomationSummary = { profiles: 0, prepared: 0, ready: 0, queued: 0 };
  const enabled = await prisma.applicationSettings.findMany({
    where: { autoEnabled: true, pausedAt: null },
    orderBy: { autoLastRunAt: { sort: "asc", nulls: "first" } },
    select: { profileId: true, profile: { select: { userId: true } } },
  });
  for (const { profileId, profile } of enabled) {
    if (Date.now() > opts.deadline - 20_000) break;
    if (!(await hasApplicationConsent(profile.userId, profileId, "automation")) || (await minorWithoutGuardian(profileId))) continue;
    summary.profiles++;
    summary.prepared += await prepareForProfile(profile.userId, profileId, { now, deadline: opts.deadline, meta: opts.meta });
  }
  return summary;
}
