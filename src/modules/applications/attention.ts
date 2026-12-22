import "server-only";
import { prisma } from "@/lib/db";

/** Envios do perfil que ainda pedem alguma coisa: conferir, abrir a extensão ou só esperar a hora. */
export async function sendingAttention(userId: string, profileId: string) {
  const [rows, browsers] = await Promise.all([
    prisma.applicationSubmission.findMany({
      where: { profileId, application: { profile: { userId } }, status: { in: ["QUEUED", "SENDING", "UNCERTAIN"] } },
      orderBy: { createdAt: "asc" },
      take: 300,
      select: { method: true, status: true, notBefore: true, application: { select: { id: true, title: true, company: true } } },
    }),
    prisma.extensionConnection.count({ where: { profileId, profile: { userId } } }),
  ]);
  const emails = rows.filter((r) => r.method === "EMAIL" && r.status === "QUEUED");
  const waits = emails.flatMap((r) => (r.notBefore ? [r.notBefore] : []));
  return {
    uncertain: rows.filter((r) => r.status === "UNCERTAIN").map((r) => r.application),
    sending: rows.filter((r) => r.status === "SENDING").length,
    forms: rows.filter((r) => r.method === "EXTENSION" && r.status === "QUEUED").length,
    emails: emails.length,
    /** Quando sai o próximo e-mail da fila; nulo se a hora ainda não foi marcada. */
    nextEmailAt: waits.length === emails.length && waits.length ? new Date(Math.min(...waits.map((d) => d.getTime()))) : null,
    extensionConnected: browsers > 0,
  };
}
