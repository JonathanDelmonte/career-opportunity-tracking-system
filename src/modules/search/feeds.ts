import "server-only";
import { prisma } from "@/lib/db";
import { parseBoardKey } from "@/modules/sources/boards";
import { fetchArbeitnow } from "@/modules/sources/connectors/arbeitnow";
import { fetchAshby } from "@/modules/sources/connectors/ashby";
import { fetchGreenhouse } from "@/modules/sources/connectors/greenhouse";
import { fetchLever } from "@/modules/sources/connectors/lever";
import { fetchRemotive } from "@/modules/sources/connectors/remotive";
import { normalizePosting } from "@/modules/sources/normalize";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { SourceError, type NormalizedPosting, type RawPosting, type SourceKey } from "@/modules/sources/types";
import { ensureFeedRows, recordFeedFailure, recordFeedSuccess, type FeedStatus } from "./feed-state";
import { closeMissing, upsertPostings } from "./store";
import { consumeUsage } from "./usage";

/**
 * Feeds públicos (Remotive, Arbeitnow e quadros de empresas): lidos pelo agendador no intervalo
 * de cada fonte, gravados uma vez e avaliados contra todas as operações que os usam.
 */

export const GLOBAL_FEEDS = ["remotive", "arbeitnow"] as const;

export interface FeedResult {
  key: string;
  status: FeedStatus;
  fetched: number;
  created: number;
  closed: number;
  message?: string;
}

/** Fonte e intervalo de um feed a partir da chave ("remotive", "greenhouse:stripe"). */
export function feedSpec(key: string): { source: SourceKey; intervalMinutes: number; ref: string | null; eu: boolean } | null {
  if (key === "remotive" || key === "arbeitnow") return { source: key, intervalMinutes: SOURCE_INFO[key].intervalMinutes!, ref: null, eu: false };
  const board = parseBoardKey(key);
  if (!board) return null;
  return { source: board.source, intervalMinutes: SOURCE_INFO[board.source].intervalMinutes!, ref: board.slug, eu: board.eu };
}

/** Garante uma linha de estado para cada feed necessário. */
export async function ensureFeeds(keys: string[], labels: Record<string, string> = {}): Promise<void> {
  await ensureFeedRows(
    keys.flatMap((key) => {
      const spec = feedSpec(key);
      return spec ? [{ key, source: spec.source, ref: spec.ref, label: labels[key] ?? null }] : [];
    }),
  );
}

async function fetchRaw(key: string, label: string | null): Promise<{ postings: RawPosting[]; complete: boolean }> {
  const spec = feedSpec(key);
  if (!spec) throw new SourceError(`Feed desconhecido: ${key}`, "not_found");
  switch (spec.source) {
    case "remotive": {
      // Termos da Remotive: no máximo 4 leituras por dia, para toda a instalação.
      const allowed = await consumeUsage({ scope: "remotive:global", limit: SOURCE_INFO.remotive.dailyLimit! });
      if (!allowed) throw new SourceError("Remotive: as 4 leituras do dia já foram feitas.", "rate_limited");
      return { postings: await fetchRemotive(), complete: true };
    }
    case "arbeitnow": {
      const known = new Set(
        (
          await prisma.opportunity.findMany({
            where: { source: "arbeitnow", firstSeenAt: { gte: new Date(Date.now() - 14 * 86_400_000) } },
            select: { externalId: true },
          })
        ).map((r) => r.externalId),
      );
      const { postings } = await fetchArbeitnow((id) => known.has(id));
      return { postings, complete: false };
    }
    case "greenhouse":
      return { postings: await fetchGreenhouse(spec.ref!, label), complete: true };
    case "lever":
      return { postings: await fetchLever(spec.ref!, spec.eu, label), complete: true };
    case "ashby":
      return { postings: await fetchAshby(spec.ref!, label), complete: true };
    default:
      throw new SourceError(`Feed sem conector: ${key}`, "not_found");
  }
}

/** Lê um feed já reservado, grava as vagas e agenda a próxima leitura. */
export async function refreshFeed(key: string, now = new Date()): Promise<FeedResult> {
  const feed = await prisma.sourceFeed.findUnique({ where: { key } });
  const spec = feedSpec(key);
  if (!feed || !spec) return { key, status: "skipped", fetched: 0, created: 0, closed: 0, message: "Feed desconhecido." };
  try {
    const { postings: raw, complete } = await fetchRaw(key, feed.label);
    const normalized = raw.map((r) => normalizePosting(spec.source, r, { feedKey: key })).filter((p): p is NormalizedPosting => p !== null);
    const refs = await upsertPostings(normalized, { now });
    const closed = complete ? await closeMissing(key, normalized.map((p) => p.externalId), now) : 0;
    await recordFeedSuccess(key, {
      now,
      intervalMinutes: spec.intervalMinutes,
      itemCount: complete ? normalized.length : await prisma.opportunity.count({ where: { feedKey: key, closedAt: null } }),
    });
    return { key, status: "ok", fetched: normalized.length, created: refs.filter((r) => r.isNew).length, closed };
  } catch (err) {
    const { status, message } = await recordFeedFailure(key, err, { now, intervalMinutes: spec.intervalMinutes, consecutiveErrors: feed.consecutiveErrors });
    return { key, status, fetched: 0, created: 0, closed: 0, message };
  }
}
