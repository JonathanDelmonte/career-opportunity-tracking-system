import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { SourceFeed } from "@/generated/prisma/client";
import { markCredential } from "@/modules/search/credentials";
import { askSource, type QueryAnswer } from "@/modules/search/execute";
import { claimDueFeeds, claimFeedIfDue, ensureFeedRows, feedAfterFirstRead, recordFeedFailure, recordFeedSuccess, releaseFeeds } from "@/modules/search/feed-state";
import { ensureFeeds, refreshFeed } from "@/modules/search/feeds";
import { wantedCountries } from "@/modules/search/places";
import { allQueries, PER_RUN, type QuerySet } from "@/modules/search/query-sources";
import { upsertPostings } from "@/modules/search/store";
import { expandScope } from "@/modules/sources/location";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { isFeedSource, SEARCHABLE_SOURCES, type FeedSource, type QuerySource, type SearchableSource } from "@/modules/sources/types";
import { ASKED_SOURCE, askedKey, holdKey } from "@/modules/search/asked";
import { sourceWords, type JobSearch } from "./criteria";

/**
 * As fontes de uma pesquisa avulsa. As listas são lidas inteiras, no intervalo de cada uma. Nas fontes de
 * consulta, cada combinação de palavra e lugar é uma pergunta: a página faz as mais promissoras, e a pessoa pede
 * as outras. `sourceStates` conta quanto foi consultado, para uma parte nunca parecer o todo.
 */

export interface Searcher {
  userId: string;
  residence: string | null;
}

type SourcePlan = { source: SearchableSource; label: string } & ({ kind: "skip"; reason: string } | { kind: "list"; source: FeedSource } | QuestionPlan);
interface QuestionPlan {
  kind: "questions";
  source: QuerySource;
  label: string;
  set: QuerySet;
  /** Uma por consulta, na mesma ordem. */
  keys: string[];
  /** Quantas palavras a busca tem. Com mais consultas do que isso, a fonte pesquisa cada palavra em cada lugar. */
  words: number;
  hold: string;
}

/** Num clique em "Consultar mais", quantas rodadas de consultas a fonte recebe. */
const ROUNDS_PER_CLICK = 2;
/** Parte da cota do dia que uma pesquisa pode gastar. O resto é das operações, que rodam sozinhas. */
const SHARE = 0.75;

const REMOTE_ONLY: ReadonlySet<SearchableSource> = new Set(["remotive", "remoteok", "himalayas", "jobicy"]);

/** Por que uma fonte não serve a esta pesquisa, pelo que ela publica. */
function unfit(source: SearchableSource, search: JobSearch): string | null {
  const remote = !search.workModes.length || search.workModes.includes("REMOTE");
  const countries = wantedCountries(search);
  if (REMOTE_ONLY.has(source) && !remote) return "Só tem vagas remotas, e esta pesquisa pede presenciais ou híbridas.";
  if (SOURCE_INFO[source].onlyIn === "BR" && (countries.length ? !countries.includes("BR") : expandScope(search.excludedCountries).has("BR"))) return "Só tem vagas no Brasil.";
  if (source === "arbeitnow" && !remote && countries.length && !countries.some((c) => expandScope(["EUROPE"]).has(c))) return "As vagas presenciais desta fonte ficam na Europa.";
  return null;
}

async function planSources(search: JobSearch, who: Searcher): Promise<SourcePlan[]> {
  const words = sourceWords(search);
  return Promise.all(
    SEARCHABLE_SOURCES.map(async (source): Promise<SourcePlan> => {
      const base = { source, label: SOURCE_INFO[source].label };
      const reason = unfit(source, search);
      if (reason) return { ...base, kind: "skip", reason };
      if (isFeedSource(source)) return { ...base, source, kind: "list" };
      const set = await allQueries(source, { search: { ...search, keywords: words }, ...who });
      if ("status" in set) return { ...base, kind: "skip", reason: set.message };
      if (!set.queries.length) return { ...base, kind: "skip", reason: "Precisa de palavras para procurar." };
      return { ...base, source, kind: "questions", set, keys: set.queries.map((q) => askedKey(set.scope, q.id)), words: words.length, hold: holdKey(set.scope) };
    }),
  );
}

const ROW = { key: true, itemCount: true, lastSuccessAt: true, lastStatus: true, lastError: true, note: true, nextFetchAt: true, leaseUntil: true, consecutiveErrors: true } as const;
type Row = Pick<SourceFeed, keyof typeof ROW>;
type Rows = Map<string, Row>;

const keysOf = (plan: SourcePlan): string[] => (plan.kind === "skip" ? [] : plan.kind === "list" ? [plan.source] : [...plan.keys, plan.hold]);
const loadRows = async (keys: string[]): Promise<Rows> => new Map((await prisma.sourceFeed.findMany({ where: { key: { in: keys } }, select: ROW })).map((r) => [r.key, r]));
const isDue = (row: Row | undefined, now: Date) => !row || (row.nextFetchAt <= now && !(row.leaseUntil && row.leaseUntil > now));
const onHold = (rows: Rows, plan: QuestionPlan, now: Date): Row | null => ((row) => (row && row.nextFetchAt > now ? row : null))(rows.get(plan.hold));

/** As consultas da vez: as mais promissoras, que a página faz sozinha, ou as próximas da lista, a pedido. */
function nextQuestions(plan: QuestionPlan, rows: Rows, now: Date, more: boolean): string[] {
  if (onHold(rows, plan, now)) return [];
  const size = PER_RUN[plan.source];
  return (more ? plan.keys : plan.keys.slice(0, size)).filter((key) => isDue(rows.get(key), now)).slice(0, more ? size * ROUNDS_PER_CLICK : size);
}

// ───────────────────────────── Leitura ─────────────────────────────

export interface ReadOptions {
  /** Fazer também as consultas seguintes da lista, e não só as primeiras. */
  more: boolean;
  /** Instante (ms) depois do qual nenhuma consulta nova começa. */
  deadline: number;
}

async function readList(source: FeedSource, { deadline }: ReadOptions): Promise<void> {
  await ensureFeeds([source]);
  const now = new Date();
  if (await claimFeedIfDue(source, now)) await refreshFeed(source, now);
  else await feedAfterFirstRead(source, deadline);
}

/** Guarda por que a fonte parou de responder e até quando. */
async function hold(plan: QuestionPlan, answer: Exclude<QueryAnswer, { kind: "ok" | "error" }>, now: Date): Promise<void> {
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5));
  const [until, status, reason] =
    answer.kind === "quota"
      ? [tomorrow, "rate_limited", `Das ${plan.set.limit} consultas do dia a esta fonte, as que sobram ficam para as operações automáticas.`]
      : answer.kind === "wait"
        ? [answer.until, "rate_limited", answer.message]
        : [new Date(now.getTime() + 6 * 60 * 60_000), "error", `${answer.message} Confira a chave em Configurações › Integrações.`];
  const data = { lastAttemptAt: now, lastStatus: status, lastError: reason.slice(0, 300), nextFetchAt: until, leaseUntil: null };
  await prisma.sourceFeed.upsert({ where: { key: plan.hold }, create: { key: plan.hold, source: ASKED_SOURCE, ref: plan.source, ...data }, update: data });
}

async function askQuestions(plan: QuestionPlan, who: Searcher, { more, deadline }: ReadOptions): Promise<void> {
  const rows = await loadRows([...plan.keys, plan.hold]);
  const wanted = nextQuestions(plan, rows, new Date(), more);
  if (!wanted.length) return;
  await ensureFeedRows(wanted.map((key) => ({ key, source: ASKED_SOURCE, ref: plan.source, label: null })));
  const claimed = new Set(await claimDueFeeds(wanted, wanted.length));
  const pending = wanted.filter((key) => claimed.has(key));
  const quota = { ...plan.set, limit: Math.floor(plan.set.limit * SHARE) };
  const { intervalMinutes } = SOURCE_INFO[plan.source];
  let answered = false;
  while (pending.length && Date.now() < deadline) {
    const key = pending[0]!;
    const now = new Date();
    const answer = await askSource(plan.source, plan.set.queries[plan.keys.indexOf(key)]!, quota, { userId: who.userId, now });
    if (answer.kind === "ok") {
      answered = true;
      await upsertPostings(answer.postings, { now });
      await recordFeedSuccess(key, { now, intervalMinutes: intervalMinutes!, itemCount: answer.postings.length });
    } else if (answer.kind === "error") {
      await recordFeedFailure(key, answer.error, { now, intervalMinutes: intervalMinutes!, consecutiveErrors: rows.get(key)?.consecutiveErrors ?? 0 });
    } else {
      await hold(plan, answer, now);
      break;
    }
    pending.shift();
  }
  await releaseFeeds(pending);
  if (answered && plan.set.credential) await markCredential(who.userId, plan.set.credential, "ok");
}

/** Consulta as fontes que já podem ser consultadas, todas ao mesmo tempo. */
export async function readJobSources(search: JobSearch, who: Searcher, opts: ReadOptions): Promise<void> {
  await Promise.all(
    (await planSources(search, who)).map((plan) =>
      (plan.kind === "list" ? readList(plan.source, opts) : plan.kind === "questions" ? askQuestions(plan, who, opts) : Promise.resolve()).catch((err) =>
        logger.error({ err, source: plan.source }, "falha ao consultar fonte de vagas"),
      ),
    ),
  );
}

// ───────────────────────────── Situação ─────────────────────────────

export interface JobSourceState {
  source: SearchableSource;
  label: string;
  /** `partial`: só uma parte foi consultada; `waiting`: nada ainda. */
  status: "ok" | "partial" | "error" | "waiting" | "skipped";
  message: string;
  /** Há o que consultar agora, sem a pessoa pedir. */
  due: boolean;
  reading: boolean;
  /** Há consultas que só saem a pedido da pessoa. */
  more: boolean;
}

const time = (d: Date, timeZone: string) => d.toLocaleString("pt-BR", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
const count = (n: number, one: string, many: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

function listState(row: Row | undefined, timeZone: string): Pick<JobSourceState, "status" | "message"> {
  if (!row?.lastSuccessAt) return row?.lastError ? { status: "error", message: row.lastError } : { status: "waiting", message: "Ainda não foi lida." };
  const at = time(row.lastSuccessAt, timeZone);
  const complete = row.lastStatus === "ok" || row.lastStatus === "partial";
  const read = complete ? `Lista lida em ${at}, com ${count(row.itemCount, "vaga aberta", "vagas abertas")}.` : `A última leitura falhou; valem as vagas lidas em ${at}.`;
  return { status: row.lastStatus === "ok" ? "ok" : row.lastStatus === "partial" ? "partial" : "error", message: [read, row.lastStatus === "partial" ? row.lastError : null, row.note].filter(Boolean).join(" ") };
}

function questionsState(plan: QuestionPlan, rows: Rows, now: Date, timeZone: string): Pick<JobSourceState, "status" | "message"> {
  const asked = plan.keys.flatMap((key) => rows.get(key) ?? []);
  const done = asked.filter((r) => r.lastSuccessAt);
  const failed = asked.find((r) => r.lastStatus && r.lastStatus !== "ok");
  const held = onHold(rows, plan, now);
  const problem = held ? `${held.lastError} Volta a ser consultada depois de ${time(held.nextFetchAt, timeZone)}.` : (failed?.lastError ?? null);
  if (!done.length) return problem ? { status: "error", message: problem } : { status: "waiting", message: "Ainda não foi consultada para esta pesquisa." };
  const at = time(done.reduce((last, r) => (r.lastSuccessAt! > last ? r.lastSuccessAt! : last), new Date(0)), timeZone);
  const total = plan.keys.length;
  const found = count(done.reduce((n, r) => n + r.itemCount, 0), "anúncio devolvido", "anúncios devolvidos");
  const all = done.length === total;
  const scope =
    total === 1
      ? "Consultada"
      : total > plan.words
        ? `Consultadas ${all ? `as ${total}` : `${done.length} das ${total}`} combinações de palavras e lugares`
        : `Consultada com ${all ? `os ${total}` : `${done.length} dos ${total}`} termos da busca`;
  return { status: all && !failed ? "ok" : "partial", message: [`${scope}, com ${found}, em ${at}.`, problem].filter(Boolean).join(" ") };
}

/** Como está cada fonte para uma pesquisa, sem consultar nada: é o que a tela mostra. */
export async function jobSourceStates(search: JobSearch, who: Searcher, { now, timeZone }: { now: Date; timeZone: string }): Promise<JobSourceState[]> {
  const plans = await planSources(search, who);
  const rows = await loadRows(plans.flatMap(keysOf));
  return plans
    .map((plan): JobSourceState => {
      const base = { source: plan.source, label: plan.label, due: false, reading: false, more: false };
      if (plan.kind === "skip") return { ...base, status: "skipped", message: plan.reason };
      const reading = keysOf(plan).some((key) => ((lease) => lease && lease > now)(rows.get(key)?.leaseUntil));
      if (plan.kind === "list") return { ...base, reading, due: isDue(rows.get(plan.source), now), ...listState(rows.get(plan.source), timeZone) };
      const due = nextQuestions(plan, rows, now, false).length > 0;
      const more = !due && nextQuestions(plan, rows, now, true).length > 0;
      return { ...base, reading, due, more, ...questionsState(plan, rows, now, timeZone) };
    })
    .sort((a, b) => Number(a.status === "skipped") - Number(b.status === "skipped"));
}
