import "server-only";
import { prisma } from "@/lib/db";
import { DATASET_KEYS } from "./datasets";
import { dueDatasets, readMarketSoon } from "./tick";

export interface Readiness {
  /** Fontes já lidas alguma vez, do total. */
  ready: number;
  total: number;
  /** Alguma fonte nunca lida está sendo lida agora. */
  reading: boolean;
}

/**
 * Situação dos números de mercado ao abrir uma tela. Se alguma fonte ainda não foi lida, a leitura começa
 * logo depois da resposta, sem esperar a próxima rodada do agendador.
 */
export async function marketReadiness(now = new Date()): Promise<Readiness> {
  const ready = await prisma.marketDataset.count({ where: { key: { in: DATASET_KEYS } } });
  const total = DATASET_KEYS.length;
  if (ready === total) return { ready, total, reading: false };
  const due = await dueDatasets(now);
  if (due) readMarketSoon();
  return { ready, total, reading: due > 0 };
}
