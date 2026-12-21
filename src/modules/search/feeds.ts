import "server-only";
import { prisma } from "@/lib/db";
import { utcTimestamp } from "@/lib/sql";
import { logger } from "@/lib/logger";
import { parseBoardKey } from "@/modules/sources/boards";
import { fetchArbeitnow } from "@/modules/sources/connectors/arbeitnow";
import { fetchAshby } from "@/modules/sources/connectors/ashby";
import { fetchGreenhouse } from "@/modules/sources/connectors/greenhouse";
import { fetchLever } from "@/modules/sources/connectors/lever";
import { fetchRemotive } from "@/modules/sources/connectors/remotive";
import { normalizePosting } from "@/modules/sources/normalize";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { SourceError, type NormalizedPosting, type RawPosting, type SourceKey } from "@/modules/sources/types";
import { closeMissing, upsertPostings } from "./store";
import { consumeUsage } from "./usage";

/**
 * Feeds públicos (Remotive, Arbeitnow e quadros de empresas): lidos pelo agendador no intervalo
 * de cada fonte, gravados uma vez e avaliados contra todas as operações que os usam.
 */

export const GLOBAL_FEEDS = ["remotive", "arbeitnow"] as const;

const LEASE_MS = 4 * 60_000;
const MAX_BACKOFF_MINUTES = 24 * 60;

export interface FeedResult {
  key: string;
  status: "ok" | "error" | "not_found" | "rate_limited" | "skipped";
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
  if (!keys.length) return;
  const existing = new Set((await prisma.sourceFeed.findMany({ where: { key: { in: keys } }, select: { key: true } })).map((f) => f.key));
  const missing = keys.filter((k) => !existing.has(k) && feedSpec(k));
  if (missing.length)
    await prisma.sourceFeed.createMany({
      data: missing.map((key) => {
        const spec = feedSpec(key)!;
        // Vencido desde sempre: a primeira leitura acontece na hora, mesmo com diferença de relógio entre app e banco.
        return { key, source: spec.source, ref: spec.ref, label: labels[key] ?? null, nextFetchAt: new Date(0) };
      }),
      skipDuplicates: true,
    });
}

/**
 * Reserva feeds vencidos para esta execução (UPDATE ... FOR UPDATE SKIP LOCKED): duas execuções
 * simultâneas nunca leem o mesmo feed. Funciona com o pooler da Neon (sem locks de sessão).
 */
export async function claimDueFeeds(keys: string[], limit: number, now = new Date()): Promise<string[]> {
  if (!keys.length || limit <= 0) return [];
  const leaseUntil = new Date(now.getTime() + LEASE_MS);
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    UPDATE "SourceFeed" SET "leaseUntil" = ${utcTimestamp(leaseUntil)}
    WHERE "key" IN (
      SELECT "key" FROM "SourceFeed"
      WHERE "key" = ANY(${keys}::text[]) AND "nextFetchAt" <= ${utcTimestamp(now)}
        AND ("leaseUntil" IS NULL OR "leaseUntil" < ${utcTimestamp(now)})
      ORDER BY "nextFetchAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "key"`;
  return rows.map((r) => r.key);
}

/** Reserva um feed específico, se estiver vencido ou nunca tiver sido lido (usado em "Buscar agora"). */
export async function claimFeedIfDue(key: string, now = new Date()): Promise<boolean> {
  const leaseUntil = new Date(now.getTime() + LEASE_MS);
  const { count } = await prisma.sourceFeed.updateMany({
    where: { key, nextFetchAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    data: { leaseUntil },
  });
  return count > 0;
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
    await prisma.sourceFeed.update({
      where: { key },
      data: {
        lastAttemptAt: now,
        lastSuccessAt: now,
        lastStatus: "ok",
        lastError: null,
        consecutiveErrors: 0,
        itemCount: complete ? normalized.length : await prisma.opportunity.count({ where: { feedKey: key, closedAt: null } }),
        nextFetchAt: new Date(now.getTime() + spec.intervalMinutes * 60_000),
        leaseUntil: null,
      },
    });
    return { key, status: "ok", fetched: normalized.length, created: refs.filter((r) => r.isNew).length, closed };
  } catch (err) {
    const kind = err instanceof SourceError ? err.kind : "unavailable";
    const message = err instanceof SourceError ? err.message : "Falha inesperada ao ler a fonte.";
    if (!(err instanceof SourceError)) logger.error({ err, feed: key }, "falha ao ler feed");
    const errors = feed.consecutiveErrors + 1;
    // Erro: espera crescente (intervalo × 2^erros, até 24 h). Limite diário: tenta no dia seguinte.
    const backoff = Math.min(spec.intervalMinutes * 2 ** Math.min(errors, 6), MAX_BACKOFF_MINUTES);
    const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5));
    await prisma.sourceFeed.update({
      where: { key },
      data: {
        lastAttemptAt: now,
        lastStatus: kind === "rate_limited" ? "rate_limited" : kind === "not_found" ? "not_found" : "error",
        lastError: message.slice(0, 300),
        consecutiveErrors: errors,
        nextFetchAt: kind === "rate_limited" ? tomorrow : new Date(now.getTime() + backoff * 60_000),
        leaseUntil: null,
      },
    });
    return { key, status: kind === "rate_limited" ? "rate_limited" : kind === "not_found" ? "not_found" : "error", fetched: 0, created: 0, closed: 0, message };
  }
}
