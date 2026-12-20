import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { DocumentKind } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { FILE_KIND_INFO, sanitizeFileName, sniffFile } from "./sniff";
import { ALLOWED_BY_KIND, DOCUMENT_NAME_MAX, DOCUMENT_NOTES_MAX, withoutExtension } from "./kinds";
import { maxUploadBytes, megabytesLabel, storageQuotaBytes } from "./limits";
import { newStorageKey, storage } from "./storage";

export const MAX_DOCUMENTS_PER_PROFILE = 200;

export class DocumentRuleError extends Error {}

/** Nome guardado: o que a pessoa escreveu (ou o do arquivo), com a extensão do formato real. */
const storedName = (name: string, ext: string) => `${sanitizeFileName(name.trim().slice(0, DOCUMENT_NAME_MAX), "documento")}.${ext}`;
const cleanNotes = (notes: string | null | undefined) => notes?.trim().slice(0, DOCUMENT_NOTES_MAX) || null;

export async function storeDocument(params: {
  userId: string;
  profileId: string;
  kind: DocumentKind;
  fileName: string;
  /** Nome escolhido pela pessoa. Em branco, fica o do arquivo. */
  name?: string;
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
    const allowed = new Intl.ListFormat("pt-BR", { type: "disjunction" }).format(ALLOWED_BY_KIND[kind].map((k) => FILE_KIND_INFO[k].label));
    throw new DocumentRuleError(`${type ? "Este tipo de documento não aceita esse formato" : "O arquivo está com defeito ou é de outro formato"}. Use ${allowed}.`);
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
  const key = newStorageKey();
  await storage().put(key, data);
  try {
    const doc = await prisma.document.create({
      data: {
        profileId,
        kind,
        name: storedName(params.name?.trim() || withoutExtension(params.fileName), info.ext),
        mimeType: info.mime,
        sizeBytes: data.length,
        sha256: createHash("sha256").update(data).digest("hex"),
        storageKey: key,
        notes: cleanNotes(params.notes),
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

/** Muda o nome, o tipo e a observação. O arquivo em si não muda. */
export async function updateDocument(
  userId: string,
  documentId: string,
  input: { name: string; kind: DocumentKind; notes?: string | null },
  meta: RequestMeta,
) {
  const doc = await ownedDocument(userId, documentId);
  const format = (Object.keys(FILE_KIND_INFO) as (keyof typeof FILE_KIND_INFO)[]).find((k) => FILE_KIND_INFO[k].mime === doc.mimeType);
  if (!format || !ALLOWED_BY_KIND[input.kind].includes(format)) throw new DocumentRuleError("Este formato não serve para o tipo escolhido.");
  await prisma.document.update({
    where: { id: doc.id },
    data: { name: storedName(input.name || withoutExtension(doc.name), FILE_KIND_INFO[format].ext), kind: input.kind, notes: cleanNotes(input.notes) },
  });
  await audit({ action: "document.update", userId, profileId: doc.profileId, entityType: "document", entityId: doc.id, metadata: { kind: input.kind }, ...meta });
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
