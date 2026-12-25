import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import type { ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { collectEvents } from "@/modules/events/runner";
import { EVENT_INTERVAL_DEFAULT } from "@/modules/events/types";
import { JOB_INTERVAL_DEFAULT } from "@/modules/operations/options";
import type { WebState } from "@/modules/events/web";
import { notify, type NoticeKind } from "@/modules/notifications/service";
import { evaluationData, evaluatorFor, storeEvaluations, type Evaluation } from "@/modules/opportunities/evaluations";
import { parseBoardKey } from "@/modules/sources/boards";
import { normalizePosting } from "@/modules/sources/normalize";
import { SOURCE_INFO, sourceLabel } from "@/modules/sources/registry";
import { isFeedSource, isQuerySource, SourceError, type NormalizedPosting, type QuerySource, type SearchableSource } from "@/modules/sources/types";
import { markCredential } from "./credentials";
import { claimFeedIfDue, dueAfter, feedAfterFirstRead } from "./feed-state";
import { ensureFeeds, refreshFeed } from "./feeds";
import { classifyPending, postingWhere } from "./filter";
import { matchPosting, POSTING_MATCH_SELECT, prepareCriteria, type PostingForMatch, type PreparedCriteria } from "./matching";
import { eligibilityContextFor } from "./profile-context";
import { planQueries } from "./query-sources";
import { upsertPostings } from "./store";
import { consumeUsage } from "./usage";

/** Minutos entre execuções automáticas: o escolhido na operação ou o padrão do tipo dela. */
export function intervalOf(op: Pick<SearchOperation, "kind" | "intervalMinutes">): number {
  return op.intervalMinutes ?? (op.kind === "EVENTS" ? EVENT_INTERVAL_DEFAULT : JOB_INTERVAL_DEFAULT);
}
/** "Buscar agora" pode repetir uma fonte de consulta depois deste intervalo. */
const MANUAL_QUERY_COOLDOWN_MINUTES = 15;
/**
 * Margem da avaliação incremental: reavalia também o que mudou um pouco antes da última avaliação.
 * Cobre vagas gravadas por outra execução no mesmo instante (o updatedAt é anterior ao commit).
 */
const INCREMENTAL_OVERLAP_MS = 10 * 60_000;
/** Pelo menos uma vez por dia a fonte inteira é reavaliada: o filtro do Farol pode ter mudado numa versão nova. */
const FULL_EVALUATION_MS = 24 * 60 * 60_000;
/** Quanto esperar por outra execução que está lendo um feed pela primeira vez. */
const FIRST_READ_WAIT_MS = 25_000;

/**
 * Situação de cada fonte numa execução. `skipped` é só para fonte que a operação não precisa
 * consultar (sem palavras-chave, país não atendido). Contam como cobertura incompleta: `partial`
 * (uma parte da fonte não respondeu) e `timed_out` (ficou sem consulta por falta de tempo).
 */
export type SourceRunStatus = "ok" | "partial" | "up_to_date" | "not_configured" | "rate_limited" | "timed_out" | "error" | "skipped";

export interface SourceRunResult {
  source: string;
  label: string;
  status: SourceRunStatus;
  fetched: number;
  /** Só quando a rodada olhou apenas as vagas novas ou alteradas da fonte: quantas foram. */
  evaluated?: number;
  matched: number;
  created: number;
  message?: string;
}

export interface RunSummary {
  runId: string;
  status: "SUCCESS" | "PARTIAL" | "FAILED";
  matched: number;
  created: number;
  sources: SourceRunResult[];
}

interface SourceState extends WebState {
  evaluatedAt?: string;
  /** Última avaliação da fonte inteira e com quais critérios (impressão deles). */
  fullAt?: string;
  criteria?: string;
  cursor?: number;
  /** A fonte pediu para só ser consultada de novo depois disto. */
  waitUntil?: string;
}

type StateMap = Record<string, SourceState>;

interface Hit {
  posting: PostingForMatch;
  via: string;
}

/** Critérios da operação no formato do filtro, com a impressão que diz se mudaram desde a última avaliação. */
function criteriaOf(op: SearchOperation): { criteria: PreparedCriteria; print: string } {
  const input = {
    keywords: op.keywords,
    excludedKeywords: op.excludedKeywords,
    searchDescription: op.searchDescription,
    areas: op.areas,
    countries: op.countries,
    excludedCountries: op.excludedCountries,
    cities: op.cities,
    workModes: op.workModes,
    contractTypes: op.contractTypes,
    seniorities: op.seniorities,
    languages: op.languages,
    salaryMin: op.salaryMin,
    salaryCurrency: op.salaryCurrency,
    salaryPeriod: op.salaryPeriod,
    maxAgeDays: op.maxAgeDays,
  };
  return { criteria: prepareCriteria(input), print: createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 16) };
}

function toMatchShape(p: NormalizedPosting, id: string, canonicalId: string | null): PostingForMatch {
  return {
    id,
    canonicalId,
    source: p.source,
    title: p.title,
    company: p.company,
    tags: p.tags,
    description: p.description,
    locationText: p.locationText,
    countryCodes: p.countryCodes,
    remoteScope: p.remoteScope,
    workMode: p.workMode,
    contractType: p.contractType,
    seniority: p.seniority,
    category: p.category,
    area: p.area,
    language: p.language,
    requiredLanguages: p.requiredLanguages,
    restrictions: p.restrictions,
    salaryMin: p.salaryMin,
    salaryMax: p.salaryMax,
    salaryCurrency: p.salaryCurrency,
    salaryPeriod: p.salaryPeriod,
    visaSponsorship: p.visaSponsorship,
    postedAt: p.postedAt,
    expiresAt: p.expiresAt,
    closedAt: null,
  };
}

// ───────────────────────────── Feeds ─────────────────────────────

async function evaluateFeed(
  key: string,
  op: SearchOperation,
  { criteria, print }: ReturnType<typeof criteriaOf>,
  state: StateMap,
  opts: { manual: boolean; now: Date; deadline: number },
): Promise<{ result: SourceRunResult; hits: Hit[] }> {
  const board = parseBoardKey(key);
  const label = board ? ((await prisma.sourceFeed.findUnique({ where: { key }, select: { label: true } }))?.label ?? board.slug) : sourceLabel(key);
  const base: SourceRunResult = { source: key, label, status: "ok", fetched: 0, matched: 0, created: 0 };

  await ensureFeeds([key]);
  // Feed vencido ou nunca lido: lê agora (o agendador normalmente já leu antes de rodar as operações).
  const readAt = new Date();
  if (await claimFeedIfDue(key, readAt)) await refreshFeed(key, readAt);
  const feed = await feedAfterFirstRead(key, Math.min(Date.now() + FIRST_READ_WAIT_MS, opts.deadline - 5_000));
  if (!feed?.lastSuccessAt) {
    const status: SourceRunStatus = feed?.lastStatus === "rate_limited" ? "rate_limited" : "error";
    return { result: { ...base, status, message: feed?.lastError ?? "A fonte ainda não pôde ser lida." }, hits: [] };
  }

  // As rodadas automáticas avaliam só o que entrou ou mudou desde a última vez. A fonte inteira é reavaliada
  // quando os critérios mudaram, quando a pessoa pediu "Buscar agora" e uma vez por dia. A data da própria
  // operação não serve para isso: ela muda a cada rodada.
  const prev = state[key];
  const sameCriteria = prev?.criteria === print && prev.fullAt && opts.now.getTime() - Date.parse(prev.fullAt) < FULL_EVALUATION_MS;
  const since = sameCriteria && !opts.manual && prev.evaluatedAt ? new Date(Date.parse(prev.evaluatedAt) - INCREMENTAL_OVERLAP_MS) : null;
  const scope: Prisma.OpportunityWhereInput = { feedKey: key, closedAt: null, ...(since ? { updatedAt: { gt: since } } : {}) };
  // Sem palavras-chave, uma lista geral traz de tudo: só entra o que diz ser da área, do contrato ou do nível
  // pedidos. O quadro de uma empresa que a pessoa escolheu acompanhar não passa por isso.
  const explicit = !board && !criteria.keywordTokens.length;
  const [rows, changed] = await Promise.all([
    prisma.opportunity.findMany({ where: { AND: [scope, postingWhere(criteria, opts.now, { explicit })] }, select: { ...POSTING_MATCH_SELECT, descriptionWords: op.searchDescription } }),
    since ? prisma.opportunity.count({ where: scope }) : null,
  ]);
  const hits: Hit[] = [];
  for (const { descriptionWords, ...posting } of rows)
    if (matchPosting({ ...posting, description: descriptionWords }, criteria, opts.now, { explicit }).matched) hits.push({ posting, via: board ? board.source : key });

  const evaluatedAt = opts.now.toISOString();
  state[key] = { ...prev, evaluatedAt, fullAt: since ? prev!.fullAt : evaluatedAt, criteria: print, lastStatus: "ok", lastRunAt: feed.lastSuccessAt.toISOString() };
  const stale = feed.lastStatus !== "ok" && feed.lastStatus !== "partial";
  const readAtText = feed.lastSuccessAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  return {
    result: {
      ...base,
      status: feed.lastStatus === "partial" ? "partial" : "ok",
      fetched: feed.itemCount,
      ...(changed !== null ? { evaluated: changed } : {}),
      matched: hits.length,
      message: [stale ? `Última leitura com erro; usando as vagas lidas em ${readAtText}.` : feed.lastStatus === "partial" ? feed.lastError : null, feed.note].filter(Boolean).join(" ") || undefined,
    },
    hits,
  };
}

// ───────────────────────────── Fontes de consulta ─────────────────────────────

const brTime = (at: Date) => at.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

async function runQuerySource(
  source: QuerySource,
  op: SearchOperation & { profile: { userId: string } },
  criteria: PreparedCriteria,
  state: StateMap,
  ctx: ProfileEligibilityContext,
  opts: { manual: boolean; now: Date; deadline: number },
): Promise<{ result: SourceRunResult; hits: Hit[] }> {
  const info = SOURCE_INFO[source];
  const base: SourceRunResult = { source, label: info.label, status: "ok", fetched: 0, matched: 0, created: 0 };
  const prev = state[source] ?? {};
  const userId = op.profile.userId;

  if (!op.keywords.length) return { result: { ...base, status: "skipped", message: "Esta fonte precisa de palavras-chave." }, hits: [] };

  const lastRun = prev.lastRunAt ? new Date(prev.lastRunAt) : null;
  const waiting = lastRun && opts.now < (opts.manual ? new Date(lastRun.getTime() + MANUAL_QUERY_COOLDOWN_MINUTES * 60_000) : dueAfter(lastRun, info.intervalMinutes!));
  if (waiting && prev.lastStatus !== "error")
    return {
      result: {
        ...base,
        status: "up_to_date",
        message: `Consultada às ${brTime(lastRun)}; próxima consulta respeita o intervalo da fonte.`,
      },
      hits: [],
    };

  const waitUntil = prev.waitUntil ? new Date(prev.waitUntil) : null;
  if (waitUntil && opts.now < waitUntil) return { result: { ...base, status: "rate_limited", message: `A fonte pediu para esperar até ${brTime(waitUntil)}.` }, hits: [] };

  const planned = await planQueries(source, { op, userId, eligibility: ctx, cursor: prev.cursor ?? 0, manual: opts.manual, now: opts.now });
  if ("status" in planned) return { result: { ...base, ...planned }, hits: [] };
  const { queries, next, scope, limit, credential } = planned;

  const postings: NormalizedPosting[] = [];
  const errors: string[] = [];
  /** Por que as consultas pararam: a cota do dia acabou ou a própria fonte pediu para esperar. */
  let limited: string | null = null;
  let retryAt: Date | null = null;
  let done = 0;
  for (const q of queries) {
    if (Date.now() > opts.deadline) {
      errors.push("tempo da execução esgotado");
      break;
    }
    if (!(await consumeUsage({ scope, limit, userId: credential ? userId : null, now: opts.now }))) {
      limited = `Limite diário de ${limit} consultas atingido${done ? ` depois de ${done} consulta(s)` : ""}; a fonte volta amanhã (00:00 UTC).`;
      break;
    }
    try {
      const raw = await q.run();
      done++;
      for (const r of raw) {
        const p = normalizePosting(source, r);
        if (p) postings.push(p);
      }
    } catch (err) {
      const message = err instanceof SourceError ? err.message : `${info.label}: falha inesperada.`;
      if (!(err instanceof SourceError)) logger.error({ err, source }, "falha em fonte de consulta");
      if (err instanceof SourceError && err.kind === "rate_limited") {
        const hour = 60 * 60_000;
        retryAt = new Date(Math.min(err.retryAt?.getTime() ?? opts.now.getTime() + hour, opts.now.getTime() + 24 * hour));
        limited = `${message} Nova consulta depois das ${brTime(retryAt)}.`;
        break;
      }
      errors.push(message);
      if (err instanceof SourceError && err.kind === "auth") {
        if (credential) await markCredential(userId, credential, "error", message);
        break;
      }
    }
  }
  if (done > 0 && credential) await markCredential(userId, credential, "ok");

  const refs = await upsertPostings(postings, { now: opts.now });
  const byExt = new Map(refs.map((r) => [r.externalId, r]));
  const hits: Hit[] = [];
  for (const p of postings) {
    const ref = byExt.get(p.externalId);
    if (!ref) continue;
    const shape = toMatchShape(p, ref.id, ref.canonicalId);
    if (matchPosting(shape, criteria, opts.now).matched) hits.push({ posting: shape, via: source });
  }

  // Limite atingido ou erro no meio do caminho = cobertura parcial nesta execução.
  const status: SourceRunStatus = limited ? "rate_limited" : errors.length ? "error" : done > 0 ? "ok" : "skipped";
  const parts = [
    limited,
    ...errors,
    done > 0 ? `Consultas: ${queries.slice(0, done).map((q) => q.describe).join("; ")}.` : null,
  ].filter(Boolean);
  state[source] = { cursor: next, lastRunAt: done > 0 ? opts.now.toISOString() : prev.lastRunAt, lastStatus: status, waitUntil: retryAt?.toISOString() };
  return { result: { ...base, status, fetched: postings.length, matched: hits.length, message: parts.join(" ") || undefined }, hits };
}

// ───────────────────────────── Execução ─────────────────────────────

/** Grava (ou atualiza) as vagas encontradas para o perfil. Devolve quantas são novas para ele. */
async function saveMatches(op: SearchOperation, hits: Hit[], ctx: ProfileEligibilityContext, now: Date): Promise<{ created: string[]; matched: number }> {
  const byCanonical = new Map<string, { posting: PostingForMatch; via: Set<string> }>();
  for (const h of hits) {
    const id = h.posting.canonicalId ?? h.posting.id;
    const entry = byCanonical.get(id) ?? { posting: h.posting, via: new Set<string>() };
    entry.via.add(h.via);
    byCanonical.set(id, entry);
  }
  const ids = [...byCanonical.keys()];
  if (!ids.length) return { created: [], matched: 0 };

  // Encontrada por uma cópia de outra fonte: avalia com os dados da vaga de referência (a que o perfil vê).
  const viaCopy = ids.filter((id) => byCanonical.get(id)!.posting.id !== id);
  if (viaCopy.length)
    for (const row of await prisma.opportunity.findMany({ where: { id: { in: viaCopy } }, select: POSTING_MATCH_SELECT }))
      byCanonical.get(row.id)!.posting = row;

  const existing = new Map(
    (await prisma.opportunityMatch.findMany({ where: { profileId: op.profileId, opportunityId: { in: ids } }, select: { id: true, opportunityId: true, operationIds: true, foundVia: true, eligibilityKey: true } })).map(
      (m) => [m.opportunityId, m],
    ),
  );

  const evaluate = evaluatorFor(ctx);
  const fresh = ids.filter((id) => !existing.has(id));
  if (fresh.length)
    await prisma.opportunityMatch.createMany({
      data: fresh.map((id) => {
        const { posting, via } = byCanonical.get(id)!;
        return { profileId: op.profileId, opportunityId: id, operationIds: [op.id], foundVia: [...via], ...evaluationData(evaluate(posting)), firstMatchedAt: now, lastMatchedAt: now };
      }),
      skipDuplicates: true,
    });

  // As já conhecidas: elegibilidade vencida refeita e a ligação com esta operação e com a fonte, em poucos comandos.
  const stale: { id: string; evaluation: Evaluation }[] = [];
  const links = new Map<string, { operationIds: string[]; foundVia: string[]; ids: string[] }>();
  for (const [id, m] of existing) {
    const { posting, via } = byCanonical.get(id)!;
    const evaluation = evaluate(posting);
    if (m.eligibilityKey !== evaluation.eligibilityKey) stale.push({ id: m.id, evaluation });
    const operationIds = m.operationIds.includes(op.id) ? m.operationIds : [...m.operationIds, op.id];
    const foundVia = [...new Set([...m.foundVia, ...via])];
    if (operationIds === m.operationIds && foundVia.length === m.foundVia.length) continue;
    const key = JSON.stringify([operationIds, foundVia]);
    const link = links.get(key) ?? { operationIds, foundVia, ids: [] };
    link.ids.push(m.id);
    links.set(key, link);
  }
  await storeEvaluations(stale);
  for (const { ids: linked, ...data } of links.values()) await prisma.opportunityMatch.updateMany({ where: { id: { in: linked } }, data });
  if (existing.size) await prisma.opportunityMatch.updateMany({ where: { id: { in: [...existing.values()].map((m) => m.id) } }, data: { lastMatchedAt: now } });
  return { created: fresh, matched: ids.length };
}

function overallStatus(results: SourceRunResult[]): "SUCCESS" | "PARTIAL" | "FAILED" {
  const failed = results.filter((r) => ["error", "partial", "rate_limited", "not_configured", "timed_out"].includes(r.status));
  const worked = results.filter((r) => ["ok", "partial", "up_to_date"].includes(r.status));
  if (!results.length) return "FAILED";
  if (!failed.length) return "SUCCESS";
  return worked.length ? "PARTIAL" : "FAILED";
}

type RunnableOperation = SearchOperation & { profile: { userId: string; label: string } };

interface Collected {
  matched: number;
  /** Novidades para o perfil. */
  created: number;
  notice: { kind: NoticeKind; title: string; body: string; link: string } | null;
}

interface CollectOptions {
  manual: boolean;
  now: Date;
  deadline: number;
  state: StateMap;
  /** Preenchido fonte a fonte: o que já foi feito aparece no histórico mesmo se o resto falhar. */
  results: SourceRunResult[];
}

/** Vagas: avalia os feeds públicos que a operação usa, consulta as fontes de busca dentro das cotas e grava as compatíveis. */
async function collectJobs(op: RunnableOperation, { manual, now, deadline, state, results }: CollectOptions): Promise<Collected> {
  const hits: Hit[] = [];
  await classifyPending();
  const ctx = await eligibilityContextFor(op.profileId);
  const prepared = criteriaOf(op);
  const feeds = [...op.sources.filter(isFeedSource), ...op.boards];
  const queries = op.sources.filter(isQuerySource);

  for (const key of feeds) {
    if (Date.now() > deadline) {
      results.push({ source: key, label: sourceLabel(key), status: "timed_out", fetched: 0, matched: 0, created: 0, message: "Tempo da execução esgotado; fica para a próxima." });
      continue;
    }
    try {
      const r = await evaluateFeed(key, op, prepared, state, { manual, now, deadline });
      results.push(r.result);
      hits.push(...r.hits);
    } catch (err) {
      logger.error({ err, feed: key }, "falha ao avaliar feed");
      results.push({ source: key, label: sourceLabel(key), status: "error", fetched: 0, matched: 0, created: 0, message: "Falha inesperada ao avaliar a fonte." });
    }
  }
  for (const source of queries) {
    if (Date.now() > deadline) {
      results.push({ source, label: SOURCE_INFO[source].label, status: "timed_out", fetched: 0, matched: 0, created: 0, message: "Tempo da execução esgotado; fica para a próxima." });
      continue;
    }
    try {
      const r = await runQuerySource(source, op, prepared.criteria, state, ctx, { manual, now, deadline });
      results.push(r.result);
      hits.push(...r.hits);
    } catch (err) {
      logger.error({ err, source }, "falha em fonte de consulta");
      results.push({ source, label: SOURCE_INFO[source].label, status: "error", fetched: 0, matched: 0, created: 0, message: "Falha inesperada ao consultar a fonte." });
    }
  }

  const { created, matched } = await saveMatches(op, hits, ctx, now);
  // Novas por fonte (para o histórico)
  const createdSet = new Set(created);
  for (const r of results) {
    const viaKey = parseBoardKey(r.source)?.source ?? r.source;
    r.created = new Set(hits.filter((h) => h.via === viaKey && createdSet.has(h.posting.canonicalId ?? h.posting.id)).map((h) => h.posting.canonicalId ?? h.posting.id)).size;
  }
  if (!created.length) return { matched, created: 0, notice: null };
  const eligible = await prisma.opportunityMatch.count({
    where: { profileId: op.profileId, opportunityId: { in: created }, eligibilityStatus: { in: ["ELIGIBLE", "CONDITIONAL"] } },
  });
  return {
    matched,
    created: created.length,
    notice: {
      kind: "new_jobs",
      title: `${created.length} ${created.length === 1 ? "nova vaga" : "novas vagas"} em “${op.name}”`,
      body: `${eligible} sem impedimento ou com condições a cumprir, no perfil ${op.profile.label}.`,
      link: `/oportunidades?operacao=${op.id}`,
    },
  };
}

/** Executa uma operação (de vagas ou de eventos) e registra o resultado de cada fonte. */
export async function runOperation(operationId: string, trigger: "SCHEDULE" | "MANUAL", opts: { deadline?: number; now?: Date } = {}): Promise<RunSummary> {
  const now = opts.now ?? new Date();
  const deadline = opts.deadline ?? Date.now() + 50_000;
  const op = await prisma.searchOperation.findUniqueOrThrow({ where: { id: operationId }, include: { profile: { select: { userId: true, label: true } } } });
  const run = await prisma.searchRun.create({ data: { operationId: op.id, profileId: op.profileId, trigger, startedAt: now } });
  const manual = trigger === "MANUAL";
  const state: StateMap = { ...((op.sourceState ?? {}) as StateMap) };
  const results: SourceRunResult[] = [];
  const nextRunAt = dueAfter(now, intervalOf(op));

  try {
    let found: Collected;
    if (op.kind === "EVENTS") {
      const events = await collectEvents(op, { manual, now, deadline, web: state.web });
      results.push(...events.results);
      if (events.web) state.web = events.web;
      found = events;
    } else found = await collectJobs(op, { manual, now, deadline, state, results });

    const status = overallStatus(results);
    await prisma.$transaction([
      prisma.searchRun.update({
        where: { id: run.id },
        data: { status, finishedAt: new Date(), sources: results as unknown as Prisma.InputJsonValue, matched: found.matched, created: found.created },
      }),
      prisma.searchOperation.update({
        where: { id: op.id },
        data: { lastRunAt: now, lastRunStatus: status, nextRunAt, leaseUntil: null, sourceState: state as unknown as Prisma.InputJsonValue },
      }),
    ]);
    if (found.notice && op.notify && trigger === "SCHEDULE") await notify({ userId: op.profile.userId, profileId: op.profileId, outside: op.notifyOutside, ...found.notice });
    return { runId: run.id, status, matched: found.matched, created: found.created, sources: results };
  } catch (err) {
    logger.error({ err, operationId }, "falha ao executar operação");
    await prisma.$transaction([
      prisma.searchRun.update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          finishedAt: new Date(),
          sources: (results.length ? results : [{ source: "farol", label: "Farol", status: "error", fetched: 0, matched: 0, created: 0, message: "Falha inesperada na execução." }]) as unknown as Prisma.InputJsonValue,
        },
      }),
      prisma.searchOperation.update({ where: { id: op.id }, data: { lastRunAt: now, lastRunStatus: "FAILED", nextRunAt, leaseUntil: null } }),
    ]);
    return { runId: run.id, status: "FAILED", matched: 0, created: 0, sources: results };
  }
}

export type { SearchableSource };
