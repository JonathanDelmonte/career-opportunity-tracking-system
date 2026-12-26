import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { utcTimestamp } from "@/lib/sql";
import { SourceError } from "@/modules/sources/types";
import type { SourceFeed } from "@/generated/prisma/client";

/**
 * Controle de leitura de cada feed (vagas e eventos): quem está lendo, quando ler de novo e o que deu
 * errado. As reservas ficam no banco, então duas execuções simultâneas nunca leem o mesmo feed.
 */

const LEASE_MS = 4 * 60_000;
const MAX_BACKOFF_MINUTES = 24 * 60;
/** Espera mínima depois de um limite atingido, mesmo que a fonte diga uma hora mais próxima. */
const MIN_LIMIT_WAIT_MS = 5 * 60_000;

/**
 * Quando algo que roda a cada `minutes` minutos vence de novo. A rodada do agendador passa a cada 30, com
 * uns minutos de variação: sem folga, o que venceu segundos depois da rodada só seria feito na seguinte, e
 * "a cada 1 hora" viraria 1 hora e meia.
 */
export function dueAfter(now: Date, minutes: number): Date {
  return new Date(now.getTime() + (minutes - Math.min(15, minutes / 4)) * 60_000);
}

/** `partial`: a leitura vale, mas uma parte da fonte não respondeu. */
export type FeedStatus = "ok" | "partial" | "error" | "not_found" | "rate_limited" | "skipped";

export interface FeedRow {
  key: string;
  source: string;
  ref: string | null;
  label: string | null;
}

/** Garante uma linha de estado para cada feed. */
export async function ensureFeedRows(rows: FeedRow[]): Promise<void> {
  if (!rows.length) return;
  const existing = new Set((await prisma.sourceFeed.findMany({ where: { key: { in: rows.map((r) => r.key) } }, select: { key: true } })).map((f) => f.key));
  const missing = rows.filter((r) => !existing.has(r.key));
  if (missing.length)
    await prisma.sourceFeed.createMany({
      // Vencido desde sempre: a primeira leitura acontece na hora, mesmo com diferença de relógio entre app e banco.
      data: missing.map((r) => ({ ...r, nextFetchAt: new Date(0) })),
      skipDuplicates: true,
    });
}

/**
 * Reserva feeds vencidos para esta execução (UPDATE ... FOR UPDATE SKIP LOCKED). Funciona com o pooler
 * da Neon (sem locks de sessão).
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

/** Outra execução está lendo este feed pela primeira vez: espera a leitura terminar, com limite. */
export async function feedAfterFirstRead(key: string, until: number): Promise<SourceFeed | null> {
  let feed = await prisma.sourceFeed.findUnique({ where: { key } });
  while (feed && !feed.lastSuccessAt && feed.leaseUntil && feed.leaseUntil > new Date() && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 500));
    feed = await prisma.sourceFeed.findUnique({ where: { key } });
  }
  return feed;
}

/** Devolve feeds reservados que não chegaram a ser lidos. */
export async function releaseFeeds(keys: string[]): Promise<void> {
  if (keys.length) await prisma.sourceFeed.updateMany({ where: { key: { in: keys } }, data: { leaseUntil: null } });
}

export interface FeedOutcome {
  now: Date;
  intervalMinutes: number;
  itemCount: number;
  /** O que a fonte nunca mostra por inteiro. */
  note?: string;
  /** A parte que não respondeu desta vez. */
  failed?: string;
}

export async function recordFeedSuccess(key: string, input: FeedOutcome): Promise<void> {
  await prisma.sourceFeed.update({
    where: { key },
    data: {
      lastAttemptAt: input.now,
      lastSuccessAt: input.now,
      lastStatus: input.failed ? "partial" : "ok",
      lastError: input.failed?.slice(0, 300) ?? null,
      note: input.note ?? null,
      consecutiveErrors: 0,
      itemCount: input.itemCount,
      nextFetchAt: dueAfter(input.now, input.intervalMinutes),
      leaseUntil: null,
    },
  });
}

/** Erro: espera crescente (intervalo × 2^erros, até 24 h). Limite: espera o que a fonte disser ou o dia seguinte. */
export async function recordFeedFailure(
  key: string,
  err: unknown,
  input: { now: Date; intervalMinutes: number; consecutiveErrors: number },
): Promise<{ status: "error" | "not_found" | "rate_limited"; message: string }> {
  const { now } = input;
  const kind = err instanceof SourceError ? err.kind : "unavailable";
  const message = err instanceof SourceError ? err.message : "Falha inesperada ao ler a fonte.";
  if (!(err instanceof SourceError)) logger.error({ err, feed: key }, "falha ao ler feed");
  const status = kind === "rate_limited" ? "rate_limited" : kind === "not_found" ? "not_found" : "error";
  const errors = input.consecutiveErrors + 1;
  const backoff = Math.min(input.intervalMinutes * 2 ** Math.min(errors, 6), MAX_BACKOFF_MINUTES);
  const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 5));
  const retryAt = err instanceof SourceError && err.retryAt ? new Date(Math.min(Math.max(err.retryAt.getTime(), now.getTime() + MIN_LIMIT_WAIT_MS), tomorrow.getTime())) : tomorrow;
  await prisma.sourceFeed.update({
    where: { key },
    data: {
      lastAttemptAt: now,
      lastStatus: status,
      lastError: message.slice(0, 300),
      consecutiveErrors: errors,
      nextFetchAt: status === "rate_limited" ? retryAt : new Date(now.getTime() + backoff * 60_000),
      leaseUntil: null,
    },
  });
  return { status, message };
}
