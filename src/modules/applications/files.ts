import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { megabytesLabel, storageQuotaBytes } from "@/modules/documents/limits";
import { sanitizeFileName } from "@/modules/documents/sniff";
import { newStorageKey, storage } from "@/modules/documents/storage";
import { accountStorageUsed } from "@/modules/documents/usage";
import { NotFoundError } from "@/modules/profiles/access";
import { Prisma, type ApplicationFile } from "@/generated/prisma/client";
import { ApplicationError } from "./errors";

/**
 * Arquivos das candidaturas como foram enviados (currículo, carta, print da tela), no mesmo
 * armazenamento criptografado dos documentos e dentro da mesma cota da conta.
 */

export type ApplicationFileKind = "RESUME" | "LETTER" | "ATTACHMENT" | "SCREENSHOT";

export const sha256Buffer = (data: Buffer | Uint8Array) => createHash("sha256").update(data).digest("hex");

export async function storeApplicationFile(input: {
  userId: string;
  profileId: string;
  kind: ApplicationFileKind;
  name: string;
  mimeType: string;
  data: Buffer;
  /** Mesmo conteúdo de origem = mesmo arquivo (um currículo enviado a várias vagas é guardado uma vez). */
  sourceKey?: string | null;
}): Promise<ApplicationFile> {
  const { profileId, sourceKey = null, data } = input;
  if (sourceKey) {
    const existing = await prisma.applicationFile.findUnique({ where: { profileId_sourceKey: { profileId, sourceKey } } });
    if (existing) return existing;
  }
  const quota = storageQuotaBytes();
  if ((await accountStorageUsed(input.userId)) + data.length > quota)
    throw new ApplicationError(`Espaço de armazenamento da conta esgotado (${megabytesLabel(quota)}). Apague documentos ou candidaturas antigas para continuar.`);
  const key = newStorageKey();
  await storage().put(key, data);
  try {
    return await prisma.applicationFile.create({
      data: {
        profileId,
        kind: input.kind,
        name: sanitizeFileName(input.name),
        mimeType: input.mimeType,
        sizeBytes: data.length,
        sha256: sha256Buffer(data),
        storageKey: key,
        sourceKey,
      },
    });
  } catch (err) {
    await storage().delete(key).catch(() => {});
    // Dois envios ao mesmo tempo com o mesmo currículo: o outro guardou primeiro.
    if (sourceKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const existing = await prisma.applicationFile.findUnique({ where: { profileId_sourceKey: { profileId, sourceKey } } });
      if (existing) return existing;
    }
    throw err;
  }
}

export async function readApplicationFile(userId: string, fileId: string): Promise<{ file: ApplicationFile; data: Buffer }> {
  const file = await prisma.applicationFile.findFirst({ where: { id: fileId, profile: { userId } } });
  if (!file) throw new NotFoundError("Arquivo não encontrado");
  return { file, data: await storage().get(file.storageKey) };
}

const UNUSED = { resumeFor: { none: {} }, letterFor: { none: {} }, screenshotFor: { none: {} } } as const;

/** Apaga os arquivos que nenhum envio usa mais. `olderThan` evita apagar o que acabou de ser gravado. */
export async function deleteUnusedFiles(where: { profileId?: string; olderThan: Date }): Promise<number> {
  const files = await prisma.applicationFile.findMany({
    where: { ...UNUSED, ...(where.profileId ? { profileId: where.profileId } : {}), createdAt: { lt: where.olderThan } },
    select: { id: true, storageKey: true },
    take: 200,
  });
  let removed = 0;
  for (const f of files) {
    const { count } = await prisma.applicationFile.deleteMany({ where: { id: f.id, ...UNUSED } });
    if (!count) continue;
    removed++;
    await storage()
      .delete(f.storageKey)
      .catch((err: unknown) => logger.error({ err, fileId: f.id }, "falha ao remover arquivo de candidatura do armazenamento"));
  }
  return removed;
}
