import "server-only";
import { after } from "next/server";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { processTask } from "@/modules/ai/queue";
import { RUN_WINDOW_MS } from "@/modules/ai/run-soon";

/** Margem para a última leitura terminar dentro do tempo da função. */
const LAST_START_MS = 40_000;

/** Lê por IA as páginas que estão na fila do perfil. O que não couber no tempo fica para o agendador. */
export async function readQueuedPages(profileId: string, deadline: number): Promise<number> {
  const tasks = await prisma.aiTask.findMany({ where: { profileId, type: "EVENT_EXTRACTION", status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: 10, select: { id: true } });
  let done = 0;
  for (const { id } of tasks) {
    if (Date.now() > deadline - LAST_START_MS) break;
    try {
      await processTask(id, { deadline, wait: true });
      done++;
    } catch (err) {
      logger.error({ err, taskId: id }, "falha ao ler página de evento por IA");
    }
  }
  return done;
}

/** O mesmo, depois de responder à pessoa. */
export function readQueuedPagesSoon(profileId: string): void {
  after(() => readQueuedPages(profileId, Date.now() + RUN_WINDOW_MS));
}
