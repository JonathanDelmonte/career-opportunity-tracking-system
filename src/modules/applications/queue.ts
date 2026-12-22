import "server-only";
import type { ApplicationSubmission, Prisma } from "@/generated/prisma/client";
import { ApplicationError } from "./errors";
import { addEvent, type Db } from "./events";

/**
 * Regras comuns a tudo o que mexe nos envios. Uma candidatura tem no máximo um envio sem desfecho: enquanto
 * ele estiver saindo, ou ninguém souber se saiu, nada novo entra na fila nem sai.
 */

/**
 * Trava dos envios do perfil, até o fim da transação. Aprovar, reservar, conferir e registrar passam por
 * ela: o que uma decidiu não muda no meio da outra, e dois envios não passam juntos pelo mesmo limite.
 */
export async function lockSending(tx: Db, profileId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`farol:send:${profileId}`}, 0))`;
}

/** O envio que está saindo agora ou que ninguém sabe se saiu, se houver. */
export async function unresolvedSend(db: Db, applicationId: string): Promise<ApplicationSubmission | null> {
  return db.applicationSubmission.findFirst({ where: { applicationId, status: { in: ["SENDING", "UNCERTAIN"] } }, orderBy: { createdAt: "desc" } });
}

export const unresolvedMessage = (send: Pick<ApplicationSubmission, "status">) =>
  send.status === "SENDING" ? "Esta candidatura está sendo enviada agora." : "Confira antes se o último envio saiu.";

/**
 * A pessoa registrou que a candidatura saiu: se havia um envio sem confirmação, é dele que ela fala. Devolve
 * a data dele, ou nulo se não havia nenhum. Com um envio em andamento, é preciso esperar.
 */
export async function confirmUnresolved(tx: Db, applicationId: string, at: Date | null): Promise<Date | null> {
  const open = await unresolvedSend(tx, applicationId);
  if (!open) return null;
  if (open.status === "SENDING") throw new ApplicationError("Esta candidatura está sendo enviada agora. Espere terminar.", "conflict");
  const sentAt = at ?? open.sentAt ?? new Date();
  await tx.applicationSubmission.update({ where: { id: open.id }, data: { status: "SENT", evidence: "person", sentAt, error: null } });
  return sentAt;
}

/** Tira envios da fila e diz por quê no histórico. As candidaturas voltam a esperar a aprovação da pessoa. */
export async function cancelQueued(tx: Db, where: Pick<Prisma.ApplicationSubmissionWhereInput, "id" | "applicationId" | "profileId" | "method" | "approvedBy">, reason: string): Promise<number> {
  const rows = await tx.applicationSubmission.findMany({ where: { ...where, status: "QUEUED" }, select: { id: true, applicationId: true } });
  let canceled = 0;
  for (const row of rows) {
    const { count } = await tx.applicationSubmission.updateMany({ where: { id: row.id, status: "QUEUED" }, data: { status: "CANCELED", error: reason.slice(0, 400) } });
    if (!count) continue;
    await addEvent(tx, row.applicationId, { kind: "queue", actor: "FAROL", summary: `${reason} A candidatura saiu da fila e espera a sua aprovação.` });
    canceled++;
  }
  return canceled;
}
