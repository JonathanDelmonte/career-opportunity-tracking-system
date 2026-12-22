import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { countryName } from "@/lib/countries";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import { evaluatePostingEligibility, evaluationKey, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { collectEvents } from "@/modules/events/runner";
import { EVENT_INTERVAL_DEFAULT } from "@/modules/events/types";
import type { WebState } from "@/modules/events/web";
import { notify, type NotificationType } from "@/modules/notifications/service";
import { parseBoardKey } from "@/modules/sources/boards";
import { ADZUNA_COUNTRIES, adzunaCountry, searchAdzuna } from "@/modules/sources/connectors/adzuna";
import { searchHimalayas } from "@/modules/sources/connectors/himalayas";
import { joobleHostCountry, searchJooble } from "@/modules/sources/connectors/jooble";
import { normalizePosting } from "@/modules/sources/normalize";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { SourceError, type NormalizedPosting, type RawPosting, type SearchableSource } from "@/modules/sources/types";
import { loadCredential, markCredential } from "./credentials";
import { claimFeedIfDue, feedAfterFirstRead } from "./feed-state";
import { ensureFeeds, GLOBAL_FEEDS, refreshFeed } from "./feeds";
import { matchPosting, POSTING_MATCH_SELECT, prepareCriteria, type PostingForMatch, type PreparedCriteria } from "./matching";
import { eligibilityContextFor } from "./profile-context";
import { upsertPostings } from "./store";
import { consumeUsage } from "./usage";

/** Intervalo entre execuções automáticas de uma operação de vagas (o agendador roda a cada 30 minutos). */
export const OPERATION_INTERVAL_MINUTES = 30;

/** Minutos entre execuções automáticas: o escolhido na operação ou o padrão do tipo dela. */
export function intervalOf(op: Pick<SearchOperation, "kind" | "intervalMinutes">): number {
  return op.intervalMinutes ?? (op.kind === "EVENTS" ? EVENT_INTERVAL_DEFAULT : OPERATION_INTERVAL_MINUTES);
}
/** "Buscar agora" pode repetir uma fonte de consulta depois deste intervalo. */
const MANUAL_QUERY_COOLDOWN_MINUTES = 15;
/**
 * Margem da avaliação incremental: reavalia também o que mudou um pouco antes da última avaliação.
 * Cobre vagas gravadas por outra execução no mesmo instante (o updatedAt é anterior ao commit).
 */
const INCREMENTAL_OVERLAP_MS = 10 * 60_000;
/** Quanto esperar por outra execução que está lendo um feed pela primeira vez. */
const FIRST_READ_WAIT_MS = 25_000;

/** Consultas por execução, por fonte (o rodízio cobre as demais combinações nas execuções seguintes). */
const QUERIES_PER_RUN: Record<"himalayas" | "adzuna" | "jooble", number> = { himalayas: 3, adzuna: 4, jooble: 3 };

/**
 * Situação de cada fonte numa execução. `skipped` é só para fonte que a operação não precisa
 * consultar (sem palavras-chave, país não atendido); `timed_out` é fonte que ficou sem consulta
 * por falta de tempo e conta como cobertura incompleta.
 */
export type SourceRunStatus = "ok" | "up_to_date" | "not_configured" | "rate_limited" | "timed_out" | "error" | "skipped";

export interface SourceRunResult {
  source: string;
  label: string;
  status: SourceRunStatus;
  fetched: number;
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
  cursor?: number;
}

type StateMap = Record<string, SourceState>;

interface Hit {
  posting: PostingForMatch;
  via: string;
}

/** Critérios da operação no formato do filtro. */
export function criteriaOf(op: SearchOperation): PreparedCriteria {
  return prepareCriteria({
    keywords: op.keywords,
    excludedKeywords: op.excludedKeywords,
    searchDescription: op.searchDescription,
    countries: op.countries,
    cities: op.cities,
    workModes: op.workModes,
    contractTypes: op.contractTypes,
    seniorities: op.seniorities,
    languages: op.languages,
    salaryMin: op.salaryMin,
    salaryCurrency: op.salaryCurrency,
    salaryPeriod: op.salaryPeriod,
    maxAgeDays: op.maxAgeDays,
  });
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
  criteria: PreparedCriteria,
  state: StateMap,
  opts: { manual: boolean; now: Date; deadline: number },
): Promise<{ result: SourceRunResult; hits: Hit[] }> {
  const board = parseBoardKey(key);
  const label = board ? (await prisma.sourceFeed.findUnique({ where: { key }, select: { label: true } }))?.label ?? board.slug : SOURCE_INFO[key as "remotive"].label;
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

  const prev = state[key];
  const since = prev?.evaluatedAt ? new Date(prev.evaluatedAt) : null;
  // Avaliação incremental: só o que entrou ou mudou desde a última vez — a não ser que a operação
  // tenha sido editada depois disso ou que a pessoa tenha pedido "Buscar agora".
  const incremental = since && !opts.manual && op.updatedAt <= since;
  const cutoff = op.maxAgeDays ? new Date(opts.now.getTime() - op.maxAgeDays * 86_400_000) : null;
  const where: Prisma.OpportunityWhereInput = {
    feedKey: key,
    closedAt: null,
    ...(incremental ? { updatedAt: { gt: new Date(since.getTime() - INCREMENTAL_OVERLAP_MS) } } : {}),
    ...(cutoff ? { OR: [{ postedAt: null }, { postedAt: { gte: cutoff } }] } : {}),
  };
  const rows = await prisma.opportunity.findMany({ where, select: { ...POSTING_MATCH_SELECT, description: op.searchDescription } });
  const hits: Hit[] = [];
  for (const row of rows) if (matchPosting(row, criteria, opts.now).matched) hits.push({ posting: row, via: board ? board.source : key });

  state[key] = { ...prev, evaluatedAt: opts.now.toISOString(), lastStatus: "ok", lastRunAt: feed.lastSuccessAt.toISOString() };
  const stale = feed.lastStatus !== "ok";
  return {
    result: {
      ...base,
      status: "ok",
      fetched: feed.itemCount,
      matched: hits.length,
      message: stale ? `Última leitura com erro; usando as vagas lidas em ${feed.lastSuccessAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.` : undefined,
    },
    hits,
  };
}

// ───────────────────────────── Fontes de consulta ─────────────────────────────

interface PlannedQuery {
  run: () => Promise<RawPosting[]>;
  describe: string;
}

function rotate<T>(list: T[], cursor: number, count: number): { picked: T[]; next: number } {
  if (!list.length) return { picked: [], next: 0 };
  const picked: T[] = [];
  for (let i = 0; i < Math.min(count, list.length); i++) picked.push(list[(cursor + i) % list.length]!);
  return { picked, next: (cursor + picked.length) % list.length };
}

async function runQuerySource(
  source: "himalayas" | "adzuna" | "jooble",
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

  const lastRun = prev.lastRunAt ? new Date(prev.lastRunAt).getTime() : 0;
  const interval = (opts.manual ? MANUAL_QUERY_COOLDOWN_MINUTES : info.intervalMinutes!) * 60_000;
  if (lastRun && opts.now.getTime() - lastRun < interval && prev.lastStatus !== "error")
    return {
      result: {
        ...base,
        status: "up_to_date",
        message: `Consultada às ${new Date(lastRun).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}; próxima consulta respeita o intervalo da fonte.`,
      },
      hits: [],
    };

  let planned: PlannedQuery[] = [];
  let scope: string;
  let limit: number;
  let next = prev.cursor ?? 0;

  if (source === "himalayas") {
    const cred = await loadCredential(userId, "himalayas");
    scope = cred ? `himalayas:${userId}` : "himalayas:global";
    limit = cred ? cred.dailyLimit : info.dailyLimit!;
    const { picked, next: n } = rotate(op.keywords, next, QUERIES_PER_RUN.himalayas);
    next = n;
    planned = picked.map((keyword) => ({ describe: keyword, run: () => searchHimalayas({ keyword }, cred?.secret.apiKey ?? null) }));
  } else if (source === "adzuna") {
    const cred = await loadCredential(userId, "adzuna");
    if (!cred) return { result: { ...base, status: "not_configured", message: "Cadastre a chave gratuita da Adzuna em Configurações › Integrações." }, hits: [] };
    scope = `adzuna:${userId}`;
    limit = cred.dailyLimit;
    const wanted = op.countries.length ? op.countries : [ctx.residence ?? "BR"];
    const countries = wanted.map(adzunaCountry).filter((c): c is string => c !== null);
    if (!countries.length)
      return {
        result: { ...base, status: "skipped", message: `A Adzuna não atende ${wanted.map((c) => countryName(c)).join(", ")}.` },
        hits: [],
      };
    const combos = op.keywords.flatMap((keyword) => countries.map((country) => ({ keyword, country })));
    const { picked, next: n } = rotate(combos, next, QUERIES_PER_RUN.adzuna);
    next = n;
    planned = picked.map((c) => ({
      describe: `${c.keyword} (${ADZUNA_COUNTRIES[c.country]!.iso})`,
      run: () => searchAdzuna({ country: c.country, keyword: c.keyword, where: op.cities.length === 1 ? op.cities[0] : null, maxDaysOld: op.maxAgeDays }, cred.secret),
    }));
  } else {
    const cred = await loadCredential(userId, "jooble");
    if (!cred) return { result: { ...base, status: "not_configured", message: "Cadastre a chave gratuita do Jooble em Configurações › Integrações." }, hits: [] };
    scope = `jooble:${userId}`;
    limit = cred.dailyLimit;
    const host = cred.settings.host!;
    const hostCountry = joobleHostCountry(host);
    if (hostCountry && op.countries.length && !op.countries.includes(hostCountry))
      return {
        result: { ...base, status: "skipped", message: `Sua chave do Jooble é de ${host} (${countryName(hostCountry)}), país que esta operação não inclui.` },
        hits: [],
      };
    const locations = op.cities.length ? op.cities : [hostCountry ? countryName(hostCountry) : ""];
    const combos = op.keywords.flatMap((keyword) => locations.map((location) => ({ keyword, location })));
    const { picked, next: n } = rotate(combos, next, QUERIES_PER_RUN.jooble);
    next = n;
    planned = picked.map((c) => ({ describe: `${c.keyword}${c.location ? ` — ${c.location}` : ""}`, run: () => searchJooble(c, { apiKey: cred.secret.apiKey, host }) }));
  }

  const postings: NormalizedPosting[] = [];
  const errors: string[] = [];
  const hasCredential = !scope.endsWith(":global");
  let limited = false;
  let done = 0;
  for (const q of planned) {
    if (Date.now() > opts.deadline) {
      errors.push("tempo da execução esgotado");
      break;
    }
    if (!(await consumeUsage({ scope, limit, userId: hasCredential ? userId : null, now: opts.now }))) {
      limited = true;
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
        limited = true;
        break;
      }
      errors.push(message);
      if (err instanceof SourceError && err.kind === "auth") {
        if (hasCredential) await markCredential(userId, source, "error", message);
        break;
      }
    }
  }
  if (done > 0 && hasCredential) await markCredential(userId, source, "ok");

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
    limited ? `Limite diário de ${limit} consultas atingido${done ? ` depois de ${done} consulta(s)` : ""}; a fonte volta amanhã (00:00 UTC).` : null,
    ...errors,
    done > 0 ? `Consultas: ${planned.slice(0, done).map((q) => q.describe).join("; ")}.` : null,
  ].filter(Boolean);
  state[source] = { cursor: next, lastRunAt: done > 0 ? opts.now.toISOString() : prev.lastRunAt, lastStatus: status };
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

  const fresh = ids.filter((id) => !existing.has(id));
  if (fresh.length)
    await prisma.opportunityMatch.createMany({
      data: fresh.map((id) => {
        const { posting, via } = byCanonical.get(id)!;
        const eligibility = evaluatePostingEligibility(posting, ctx);
        return {
          profileId: op.profileId,
          opportunityId: id,
          operationIds: [op.id],
          foundVia: [...via],
          eligibilityStatus: eligibility.status,
          eligibility: eligibility as unknown as Prisma.InputJsonValue,
          eligibilityKey: evaluationKey(ctx, posting),
          firstMatchedAt: now,
          lastMatchedAt: now,
        };
      }),
      skipDuplicates: true,
    });

  const touch: string[] = [];
  for (const [id, m] of existing) {
    const { posting, via } = byCanonical.get(id)!;
    const ops = m.operationIds.includes(op.id) ? m.operationIds : [...m.operationIds, op.id];
    const vias = [...new Set([...m.foundVia, ...via])];
    const key = evaluationKey(ctx, posting);
    const stale = m.eligibilityKey !== key;
    if (ops.length !== m.operationIds.length || vias.length !== m.foundVia.length || stale) {
      const eligibility = stale ? evaluatePostingEligibility(posting, ctx) : null;
      await prisma.opportunityMatch.update({
        where: { id: m.id },
        data: {
          operationIds: ops,
          foundVia: vias,
          lastMatchedAt: now,
          ...(eligibility ? { eligibilityStatus: eligibility.status, eligibility: eligibility as unknown as Prisma.InputJsonValue, eligibilityKey: key } : {}),
        },
      });
    } else touch.push(m.id);
  }
  if (touch.length) await prisma.opportunityMatch.updateMany({ where: { id: { in: touch } }, data: { lastMatchedAt: now } });
  return { created: fresh, matched: ids.length };
}

function overallStatus(results: SourceRunResult[]): "SUCCESS" | "PARTIAL" | "FAILED" {
  const failed = results.filter((r) => r.status === "error" || r.status === "rate_limited" || r.status === "not_configured" || r.status === "timed_out");
  const worked = results.filter((r) => r.status === "ok" || r.status === "up_to_date");
  if (!results.length) return "FAILED";
  if (!failed.length) return "SUCCESS";
  return worked.length ? "PARTIAL" : "FAILED";
}

type RunnableOperation = SearchOperation & { profile: { userId: string; label: string } };

interface Collected {
  matched: number;
  /** Novidades para o perfil. */
  created: number;
  notice: { type: NotificationType; title: string; body: string; link: string } | null;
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
  const ctx = await eligibilityContextFor(op.profileId);
  const criteria = criteriaOf(op);
  const feeds = [...op.sources.filter((s) => (GLOBAL_FEEDS as readonly string[]).includes(s)), ...op.boards];
  const queries = op.sources.filter((s): s is "himalayas" | "adzuna" | "jooble" => s === "himalayas" || s === "adzuna" || s === "jooble");

  for (const key of feeds) {
    if (Date.now() > deadline) {
      results.push({ source: key, label: key, status: "timed_out", fetched: 0, matched: 0, created: 0, message: "Tempo da execução esgotado; fica para a próxima." });
      continue;
    }
    try {
      const r = await evaluateFeed(key, op, criteria, state, { manual, now, deadline });
      results.push(r.result);
      hits.push(...r.hits);
    } catch (err) {
      logger.error({ err, feed: key }, "falha ao avaliar feed");
      results.push({ source: key, label: key, status: "error", fetched: 0, matched: 0, created: 0, message: "Falha inesperada ao avaliar a fonte." });
    }
  }
  for (const source of queries) {
    if (Date.now() > deadline) {
      results.push({ source, label: SOURCE_INFO[source].label, status: "timed_out", fetched: 0, matched: 0, created: 0, message: "Tempo da execução esgotado; fica para a próxima." });
      continue;
    }
    try {
      const r = await runQuerySource(source, op, criteria, state, ctx, { manual, now, deadline });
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
      type: "opportunity",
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
  const nextRunAt = new Date(now.getTime() + intervalOf(op) * 60_000);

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
    if (found.notice && op.notify && trigger === "SCHEDULE") await notify({ userId: op.profile.userId, profileId: op.profileId, ...found.notice });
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
