import "server-only";
import { prisma } from "@/lib/db";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import { modelLabel } from "@/modules/ai/catalog";
import { AiTaskError } from "@/modules/ai/errors";
import { runStructured } from "@/modules/ai/gateway";
import { MARKET_RULES, untrusted } from "@/modules/ai/prompts";
import { readReport, reportText } from "./model";
import { checkReading, CAUTIONS_MAX, POINTS_MAX, ReadingOutput, reportReference, type Reading } from "./reading";

/** Texto da leitura de um relatório. Vão no pedido só os quadros públicos: nada do perfil, nem o nome. */

/** Cabe no limite por minuto do plano gratuito do Groq, com folga para a resposta. */
const REPORT_CHARS = 10_000;
const OUTPUT_MAX = 3_000;

export async function runMarketReading(task: AiTask, ctx: { deadline: number }): Promise<{ reportId: string; removed: number }> {
  const id = (task.params as { reportId?: unknown } | null)?.reportId;
  const report = typeof id === "string" ? await prisma.marketReport.findFirst({ where: { id, profileId: task.profileId } }) : null;
  const data = report && readReport(report.data);
  if (!data) throw new AiTaskError("O relatório não existe mais.");

  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "market",
    system: MARKET_RULES,
    prompt: [
      untrusted("relatorio", reportText(report.title, data, REPORT_CHARS)),
      "",
      "PEDIDO",
      `Escreva a leitura deste relatório: um resumo de até 4 frases, de 3 a ${POINTS_MAX} achados que só aparecem ao cruzar linhas ou quadros, e até ${CAUTIONS_MAX} cuidados com os dados.`,
    ].join("\n"),
    schemaName: "leitura_do_relatorio",
    schema: ReadingOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const checked = checkReading(res.data, reportReference(report.title, data));
  if (!checked) throw new AiTaskError("A IA escreveu números que não estão no relatório, e nada do resumo pôde ser usado. Peça de novo ou troque o modelo em Provedores de IA.");
  const reading: Reading = { ...checked, model: modelLabel(res.provider, res.model) };
  await prisma.marketReport.update({ where: { id: report.id }, data: { analysis: reading as unknown as Prisma.InputJsonValue, analyzedAt: new Date() } });
  return { reportId: report.id, removed: checked.removed.length };
}
