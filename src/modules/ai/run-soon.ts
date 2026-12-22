import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { processTask } from "./queue";

/** Tempo para a tarefa rodar depois da resposta (as páginas que pedem IA têm maxDuration = 300). */
export const RUN_WINDOW_MS = 280_000;

/** Roda a tarefa de IA logo depois de responder à pessoa. Se não der, o agendador tenta de novo. */
export function runSoon(taskId: string): void {
  after(async () => {
    try {
      await processTask(taskId, { deadline: Date.now() + RUN_WINDOW_MS, wait: true });
    } catch (err) {
      logger.error({ err, taskId }, "falha ao executar tarefa de IA");
    }
  });
}
