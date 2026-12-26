import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { parseBoardKey, readBoard, type BoardRef } from "@/modules/sources/boards";
import { fetchArbeitnow } from "@/modules/sources/connectors/arbeitnow";
import { fetchGithub } from "@/modules/sources/connectors/github";
import { fetchIel } from "@/modules/sources/connectors/iel";
import { fetchRemoteOk } from "@/modules/sources/connectors/remoteok";
import { fetchRemotive } from "@/modules/sources/connectors/remotive";
import { fetchUn } from "@/modules/sources/connectors/un";
import { normalizePosting } from "@/modules/sources/normalize";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { isFeedSource, SourceError, type FeedMemory, type FeedReading, type FeedSource, type NormalizedPosting, type SourceKey } from "@/modules/sources/types";
import { ensureFeedRows, recordFeedFailure, recordFeedSuccess, type FeedStatus } from "./feed-state";
import { closeMissing, markSeen, upsertPostings } from "./store";
import { consumeUsage } from "./usage";

/**
 * Listas públicas e quadros de empresas: lidos pelo agendador no intervalo de cada fonte, gravados uma
 * vez e avaliados contra todas as operações que os usam.
 */

export interface FeedResult {
  key: string;
  status: FeedStatus;
  fetched: number;
  created: number;
  closed: number;
  message?: string;
}

/** Uma lista nova entra aqui, no registro das fontes e no conector dela. */
const READERS: Record<FeedSource, () => Promise<FeedReading>> = {
  remotive: async () => {
    // Termos da Remotive: no máximo 4 leituras por dia, para toda a instalação.
    const allowed = await consumeUsage({ scope: "remotive:global", limit: SOURCE_INFO.remotive.dailyLimit! });
    if (!allowed) throw new SourceError("Remotive: as 4 leituras do dia já foram feitas.", "rate_limited");
    return { postings: await fetchRemotive(), covered: [{}] };
  },
  arbeitnow: async () => {
    const since = new Date(Date.now() - 14 * 86_400_000);
    const { postings } = await fetchArbeitnow(async (ids) => (await prisma.opportunity.count({ where: { source: "arbeitnow", externalId: { in: ids }, firstSeenAt: { gte: since } } })) > 0);
    return { postings, covered: [] };
  },
  remoteok: async () => ({ postings: await fetchRemoteOk(), covered: [] }),
  github: () => fetchGithub(env().GITHUB_TOKEN ?? null),
  iel: () => fetchIel(),
  un: () => fetchUn(),
};

interface FeedSpec {
  source: SourceKey;
  intervalMinutes: number;
  board: BoardRef | null;
}

/** Fonte e intervalo de um feed a partir da chave ("remotive", "greenhouse:stripe"). */
export function feedSpec(key: string): FeedSpec | null {
  const board = isFeedSource(key) ? null : parseBoardKey(key);
  const source = isFeedSource(key) ? key : board?.source;
  return source ? { source, intervalMinutes: SOURCE_INFO[source].intervalMinutes!, board } : null;
}

/** Garante uma linha de estado para cada feed necessário. */
export async function ensureFeeds(keys: string[], labels: Record<string, string> = {}): Promise<void> {
  await ensureFeedRows(
    keys.flatMap((key) => {
      const spec = feedSpec(key);
      return spec ? [{ key, source: spec.source, ref: spec.board?.slug ?? null, label: labels[key] ?? null }] : [];
    }),
  );
}

const memoryOf =
  (feedKey: string): FeedMemory =>
  async () => {
    const [open, undescribed] = await Promise.all([
      prisma.opportunity.findMany({ where: { feedKey, closedAt: null }, select: { externalId: true, title: true, postedAt: true } }),
      prisma.opportunity.findMany({ where: { feedKey, closedAt: null, description: null }, select: { externalId: true } }),
    ]);
    const missing = new Set(undescribed.map((o) => o.externalId));
    return new Map(open.map((o) => [o.externalId, { title: o.title, postedAt: o.postedAt, described: !missing.has(o.externalId) }]));
  };

const readFeed = (key: string, label: string | null): Promise<FeedReading> => {
  if (isFeedSource(key)) return READERS[key]();
  const board = parseBoardKey(key);
  if (!board) throw new SourceError(`Feed desconhecido: ${key}`, "not_found");
  return readBoard(board, label, memoryOf(key));
};

/** Lê um feed já reservado, grava as vagas e agenda a próxima leitura. */
export async function refreshFeed(key: string, now = new Date()): Promise<FeedResult> {
  const feed = await prisma.sourceFeed.findUnique({ where: { key } });
  const spec = feedSpec(key);
  if (!feed || !spec) return { key, status: "skipped", fetched: 0, created: 0, closed: 0, message: "Feed desconhecido." };
  const { intervalMinutes } = spec;
  try {
    const { postings, covered, seen = [], note, failed } = await readFeed(key, feed.label);
    const normalized = postings.map((r) => normalizePosting(spec.source, r, { feedKey: key })).filter((p): p is NormalizedPosting => p !== null);
    const refs = await upsertPostings(normalized, { now });
    await markSeen(spec.source, seen, now);
    const present = [...normalized.map((p) => p.externalId), ...seen];
    let closed = 0;
    for (const part of covered) closed += await closeMissing(key, present, now, part);
    const whole = covered.some((c) => !c.prefix && !c.since);
    const itemCount = whole ? present.length : await prisma.opportunity.count({ where: { feedKey: key, closedAt: null } });
    await recordFeedSuccess(key, { now, intervalMinutes, itemCount, note, failed });
    return { key, status: failed ? "partial" : "ok", fetched: present.length, created: refs.filter((r) => r.isNew).length, closed, message: failed };
  } catch (err) {
    const { status, message } = await recordFeedFailure(key, err, { now, intervalMinutes, consecutiveErrors: feed.consecutiveErrors });
    return { key, status, fetched: 0, created: 0, closed: 0, message };
  }
}
