import "server-only";
import { prisma } from "@/lib/db";
import { snapshotDate } from "./connectors/snapshot";
import { DATASET_KEYS, MARKET_DATASETS, type DatasetKey, type MarketDatasetInfo } from "./datasets";
import { periodYear } from "./periods";
import { feedKey } from "./refresh";

/** Situação de cada fonte de mercado: de quando são os números, quando foram lidos e o que deu errado. */

export interface DatasetStatus {
  key: DatasetKey;
  info: MarketDatasetInfo;
  rows: number;
  /** Período mais novo entre os números medidos (projeções ficam de fora). */
  latest: string | null;
  /** Dia em que a fonte publicou, quando ela informa. */
  releasedAt: Date | null;
  /** Última leitura que deu certo. Para os arquivos, o dia em que foram montados. */
  readAt: Date | null;
  nextReadAt: Date | null;
  /** Motivo da falha mais recente, se a última leitura não deu certo. */
  error: string | null;
}

/** Resumo para a tela de Integrações. */
export async function marketReading(): Promise<{ total: number; read: number; lastReadAt: Date | null; failing: string[] }> {
  const [read, failing] = await Promise.all([
    prisma.marketDataset.aggregate({ where: { key: { in: DATASET_KEYS } }, _count: true, _max: { readAt: true } }),
    prisma.sourceFeed.findMany({ where: { source: "market", lastStatus: { not: "ok" } }, select: { label: true }, orderBy: { key: "asc" } }),
  ]);
  return { total: DATASET_KEYS.length, read: read._count, lastReadAt: read._max.readAt, failing: failing.flatMap((f) => f.label ?? []) };
}

export async function datasetStatuses(now = new Date()): Promise<DatasetStatus[]> {
  const [datasets, feeds, periods, files] = await Promise.all([
    prisma.marketDataset.findMany(),
    prisma.sourceFeed.findMany({ where: { source: "market" }, select: { key: true, nextFetchAt: true, lastStatus: true, lastError: true } }),
    prisma.marketObservation.groupBy({ by: ["dataset", "period"] }),
    Promise.all(DATASET_KEYS.map(snapshotDate)),
  ]);
  const stored = new Map(datasets.map((d) => [d.key, d]));
  const feed = new Map(feeds.map((f) => [f.key, f]));
  const latest = new Map<string, string>();
  for (const { dataset, period } of periods) if (periodYear(period) <= now.getUTCFullYear() && period > (latest.get(dataset) ?? "")) latest.set(dataset, period);
  return DATASET_KEYS.map((key, i) => {
    const [row, state, file] = [stored.get(key), feed.get(feedKey(key)), files[i]];
    return {
      key,
      info: MARKET_DATASETS[key],
      rows: row?.rowCount ?? 0,
      latest: latest.get(key) ?? null,
      releasedAt: row?.releasedAt ?? null,
      readAt: row ? (file ? new Date(`${file}T00:00:00Z`) : row.readAt) : null,
      nextReadAt: state && MARKET_DATASETS[key].mode !== "file" ? state.nextFetchAt : null,
      error: state && state.lastStatus && state.lastStatus !== "ok" ? (state.lastError ?? "A última leitura falhou.") : null,
    };
  });
}
