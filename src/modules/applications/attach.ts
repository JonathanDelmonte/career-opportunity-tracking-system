import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { Prisma } from "@/generated/prisma/client";
import { addEvent } from "./events";
import { isPreparing, type Stage } from "./stages";

/** Liga um documento recém-gerado pela IA à candidatura da vaga, se ela ainda estiver em preparação. */
export async function attachGenerated(matchId: string, doc: { resumeId?: string; coverLetterId?: string }): Promise<void> {
  try {
    const app = await prisma.application.findUnique({ where: { matchId }, include: { resume: { select: { kind: true } } } });
    if (!app || !isPreparing(app.stage)) return;
    const data: Prisma.ApplicationUpdateInput = {};
    // Um currículo da vaga que a pessoa já escolheu não é trocado; o genérico dá lugar ao da vaga.
    if (doc.resumeId && (!app.resumeId || app.resume?.kind !== "TAILORED")) data.resume = { connect: { id: doc.resumeId } };
    if (doc.coverLetterId && !app.coverLetterId) data.coverLetter = { connect: { id: doc.coverLetterId } };
    if (!Object.keys(data).length) return;
    const stage: Stage = app.stage === "SELECTED" && data.resume ? "RESUME_READY" : app.stage;
    await prisma.$transaction(async (tx) => {
      const queue = await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "Os documentos mudaram depois da aprovação." } });
      await tx.application.update({ where: { id: app.id }, data: { ...data, stage, ...(stage !== app.stage ? { stageChangedAt: new Date() } : {}) } });
      await addEvent(tx, app.id, {
        kind: "documents",
        actor: "FAROL",
        fromStage: app.stage,
        toStage: stage,
        summary: `${data.resume ? "Currículo personalizado gerado pela IA e ligado à candidatura." : "Carta gerada pela IA e ligada à candidatura."}${queue.count ? " A candidatura saiu da fila e precisa de nova aprovação." : ""}`,
      });
    });
  } catch (err) {
    // O documento já está salvo no perfil; falhar aqui não pode derrubar a tarefa de IA.
    logger.error({ err, matchId }, "falha ao ligar documento gerado à candidatura");
  }
}
