import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { DocumentKind } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { FILE_KIND_INFO, sanitizeFileName, sniffFile, type FileKind } from "./sniff";
import { maxUploadBytes, megabytesLabel, storageQuotaBytes } from "./limits";
import { newStorageKey, storage } from "./storage";

export const MAX_DOCUMENTS_PER_PROFILE = 200;

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  RESUME_IMPORT: "Currículo importado",
  CERTIFICATE: "Certificado",
  TRANSCRIPT: "Histórico / declaração escolar",
  ID_DOCUMENT: "Documento de identificação",
  COVER_LETTER: "Carta de apresentação",
  PORTFOLIO: "Portfólio",
  OTHER: "Outro",
};

/** Formatos aceitos por tipo de documento (verificados pela assinatura do arquivo). */
export const ALLOWED_BY_KIND: Record<DocumentKind, FileKind[]> = {
  RESUME_IMPORT: ["pdf", "docx"],
  CERTIFICATE: ["pdf", "png", "jpg"],
  TRANSCRIPT: ["pdf", "png", "jpg"],
  ID_DOCUMENT: ["pdf", "png", "jpg"],
  COVER_LETTER: ["pdf", "docx"],
  PORTFOLIO: ["pdf", "png", "jpg"],
  OTHER: ["pdf", "docx", "png", "jpg"],
};

export class DocumentRuleError extends Error {}

export async function storeDocument(params: {
  userId: string;
  profileId: string;
  kind: DocumentKind;
  fileName: string;
  data: Buffer;
  notes?: string | null;
  meta: RequestMeta;
}) {
  const { userId, profileId, kind, data, meta } = params;
  await assertProfileOwner(userId, profileId);
  if (data.length === 0) throw new DocumentRuleError("O arquivo está vazio.");
  const maxBytes = maxUploadBytes();
  if (data.length > maxBytes) throw new DocumentRuleError(`O arquivo excede o limite de ${megabytesLabel(maxBytes)}.`);
  const type = sniffFile(data);
  if (!type || !ALLOWED_BY_KIND[kind].includes(type)) {
    const allowed = ALLOWED_BY_KIND[kind].map((k) => FILE_KIND_INFO[k].label).join(", ");
    throw new DocumentRuleError(`Formato não aceito para este tipo de documento. Use: ${allowed}.`);
  }
  const [count, used] = await Promise.all([
    prisma.document.count({ where: { profileId } }),
    prisma.document.aggregate({ where: { profile: { userId } }, _sum: { sizeBytes: true } }),
  ]);
  if (count >= MAX_DOCUMENTS_PER_PROFILE) throw new DocumentRuleError(`Limite de ${MAX_DOCUMENTS_PER_PROFILE} documentos por perfil atingido.`);
  const quota = storageQuotaBytes();
  if ((used._sum.sizeBytes ?? 0) + data.length > quota)
    throw new DocumentRuleError(`Espaço de armazenamento da conta esgotado (${megabytesLabel(quota)}).`);

  const info = FILE_KIND_INFO[type];
  const base = sanitizeFileName(params.fileName.replace(/\.[a-z0-9]{1,5}$/i, ""), "documento");
  const key = newStorageKey();
  await storage().put(key, data);
  try {
    const doc = await prisma.document.create({
      data: {
        profileId,
        kind,
        name: `${base}.${info.ext}`,
        mimeType: info.mime,
        sizeBytes: data.length,
        sha256: createHash("sha256").update(data).digest("hex"),
        storageKey: key,
        notes: params.notes?.trim() ? params.notes.trim().slice(0, 500) : null,
      },
    });
    await audit({ action: "document.upload", userId, profileId, entityType: "document", entityId: doc.id, metadata: { kind, sizeBytes: data.length, type }, ...meta });
    return doc;
  } catch (err) {
    await storage().delete(key).catch(() => {});
    throw err;
  }
}

export async function listDocuments(userId: string, profileId?: string) {
  return prisma.document.findMany({
    where: { profile: { userId }, ...(profileId ? { profileId } : {}) },
    orderBy: { createdAt: "desc" },
    include: { profile: { select: { id: true, label: true, accentColor: true, personal: { select: { fullName: true } } } } },
  });
}

async function ownedDocument(userId: string, documentId: string) {
  const doc = await prisma.document.findFirst({ where: { id: documentId, profile: { userId } } });
  if (!doc) throw new NotFoundError("Documento não encontrado");
  return doc;
}

export async function readDocument(userId: string, documentId: string, meta: RequestMeta) {
  const doc = await ownedDocument(userId, documentId);
  const data = await storage().get(doc.storageKey);
  await audit({ action: "document.download", userId, profileId: doc.profileId, entityType: "document", entityId: doc.id, ...meta });
  return { doc, data };
}

export async function deleteDocument(userId: string, documentId: string, meta: RequestMeta) {
  const doc = await ownedDocument(userId, documentId);
  await prisma.document.delete({ where: { id: doc.id } });
  try {
    await storage().delete(doc.storageKey);
  } catch (err) {
    logger.error({ err, documentId: doc.id }, "falha ao remover arquivo do armazenamento");
  }
  await audit({ action: "document.delete", userId, profileId: doc.profileId, entityType: "document", entityId: doc.id, ...meta });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
