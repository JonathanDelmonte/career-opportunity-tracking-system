import "server-only";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import { runEventExtraction } from "@/modules/events/extraction";
import { runMarketReading } from "@/modules/market/reports/reading-task";
import { runMatchAnalysis } from "../analysis/service";
import { runAnswerDraft } from "./answers";
import { runFormAnswers } from "./form-answers";
import { runCoverLetter } from "./letter";
import { runSearchTerms } from "./terms";
import { runTailoredResume } from "./tailored";

/** Executa a tarefa pelo tipo e devolve o resultado guardado na fila (ids criados ou sugestões). */
export async function runTaskHandler(task: AiTask, ctx: { deadline: number }): Promise<Prisma.InputJsonValue> {
  switch (task.type) {
    case "MATCH_ANALYSIS":
      return runMatchAnalysis(task, ctx);
    case "TAILORED_RESUME":
      return runTailoredResume(task, ctx);
    case "COVER_LETTER":
      return runCoverLetter(task, ctx);
    case "ANSWER_DRAFT":
      return runAnswerDraft(task, ctx);
    case "FORM_ANSWERS":
      return runFormAnswers(task, ctx);
    case "SEARCH_TERMS":
      return (await runSearchTerms(task, ctx)) as unknown as Prisma.InputJsonValue;
    case "EVENT_EXTRACTION":
      return runEventExtraction(task, ctx);
    case "MARKET_REPORT":
      return runMarketReading(task, ctx);
  }
}
