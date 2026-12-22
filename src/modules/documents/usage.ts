import "server-only";
import { prisma } from "@/lib/db";

/** Espaço usado pela conta: documentos enviados e arquivos guardados das candidaturas. */
export async function accountStorageUsed(userId: string): Promise<number> {
  const [documents, files] = await Promise.all([
    prisma.document.aggregate({ where: { profile: { userId } }, _sum: { sizeBytes: true } }),
    prisma.applicationFile.aggregate({ where: { profile: { userId } }, _sum: { sizeBytes: true } }),
  ]);
  return (documents._sum.sizeBytes ?? 0) + (files._sum.sizeBytes ?? 0);
}
