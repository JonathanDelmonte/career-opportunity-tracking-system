import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { DATASET_KEYS } from "./datasets";
import { datasetOf, ensureMarketFeeds, feedKey, refreshDataset } from "./refresh";

/** Parte do mercado em cada rodada do agendador: lê as fontes cujo intervalo já passou. */

export interface MarketTick {
  /** Fontes lidas e, delas, as que falharam. */
  read: number;
  failed: number;
}

/** Leituras simultâneas. As maiores fontes têm dezenas de MB. */
const PARALLEL = 3;
/** Margem para a última leitura começada terminar. */
const LAST_START_MS = 25_000;

export async function marketTick(opts: { deadline: number }): Promise<MarketTick> {
  const summary: MarketTick = { read: 0, failed: 0 };
  await ensureMarketFeeds();
  const due = await prisma.sourceFeed.findMany({ where: { source: "market", nextFetchAt: { lte: new Date() } }, orderBy: { nextFetchAt: "asc" }, select: { key: true } });
  const queue = due.flatMap((f) => datasetOf(f.key) ?? []);
  const worker = async () => {
    for (let key = queue.shift(); key && Date.now() < opts.deadline - LAST_START_MS; key = queue.shift()) {
      const { status } = await refreshDataset(key);
      if (status === "skipped") continue;
      summary.read++;
      if (status === "error") summary.failed++;
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return summary;
}

/** Tempo para ler as fontes depois de responder à pessoa (as páginas de mercado têm maxDuration = 120). */
const AFTER_WINDOW_MS = 110_000;

/** Fontes que nunca foram lidas ou já passaram do intervalo. */
export async function dueDatasets(now = new Date()): Promise<number> {
  const waiting = await prisma.sourceFeed.count({ where: { source: "market", nextFetchAt: { gt: now } } });
  return DATASET_KEYS.length - waiting;
}

/** Lê o que estiver vencido depois de responder: quem abre o mercado antes da primeira rodada não espera meia hora. */
export function readMarketSoon(): void {
  after(() => marketTick({ deadline: Date.now() + AFTER_WINDOW_MS }).catch((err: unknown) => logger.error({ err }, "falha ao ler as fontes de mercado")));
}

/** Tira os números de fontes que saíram do catálogo. */
export async function marketMaintenance(): Promise<void> {
  await prisma.marketObservation.deleteMany({ where: { dataset: { notIn: DATASET_KEYS } } });
  await prisma.marketDataset.deleteMany({ where: { key: { notIn: DATASET_KEYS } } });
  await prisma.sourceFeed.deleteMany({ where: { source: "market", key: { notIn: DATASET_KEYS.map(feedKey) } } });
}
