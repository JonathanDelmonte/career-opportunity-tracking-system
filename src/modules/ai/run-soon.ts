import "server-only";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { processDueTasks, processTask, taskWindowMs, wakeTasks } from "./queue";

/** Roda a tarefa de IA logo depois de responder à pessoa. Se não der, o agendador tenta de novo. */
export function runSoon(taskId: string): void {
  after(async () => {
    try {
      await processTask(taskId, { deadline: Date.now() + taskWindowMs(), wait: true });
    } catch (err) {
      logger.error({ err, taskId }, "falha ao executar tarefa de IA");
    }
  });
}

/** Depois de cadastrar ou reativar um provedor, retoma as tarefas da conta que esperavam. */
export async function resumeWaiting(userId: string): Promise<number> {
  const count = await wakeTasks(userId);
  if (count) {
    after(async () => {
      try {
        await processDueTasks({ deadline: Date.now() + taskWindowMs(), userId });
      } catch (err) {
        logger.error({ err, userId }, "falha ao retomar tarefas de IA");
      }
    });
  }
  return count;
}
