import "server-only";
import { prisma } from "@/lib/db";
import type { ApplicationStage, Prisma } from "@/generated/prisma/client";

/** Quem fez: a pessoa no Farol, a extensão do navegador, o modo automático ou o próprio Farol. */
export type Actor = "PERSON" | "EXTENSION" | "AUTOMATION" | "FAROL";
export type EventKind = "created" | "stage" | "documents" | "answers" | "note" | "reminder" | "queue" | "sent" | "error" | "form" | "reply";

export const ACTOR_LABELS: Record<Actor, string> = {
  PERSON: "Você",
  EXTENSION: "Extensão do navegador",
  AUTOMATION: "Modo automático",
  FAROL: "Farol",
};

export type Db = Prisma.TransactionClient | typeof prisma;

/** Registra no histórico da candidatura. O resumo não pode ter dados pessoais (vai para a exportação). */
export async function addEvent(
  db: Db,
  applicationId: string,
  event: { kind: EventKind; summary: string; actor?: Actor; fromStage?: ApplicationStage | null; toStage?: ApplicationStage | null; at?: Date },
): Promise<void> {
  await db.applicationEvent.create({
    data: {
      applicationId,
      kind: event.kind,
      actor: event.actor ?? "PERSON",
      summary: event.summary.slice(0, 400),
      fromStage: event.fromStage ?? null,
      toStage: event.toStage ?? null,
      ...(event.at ? { createdAt: event.at } : {}),
    },
  });
}
