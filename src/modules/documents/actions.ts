"use server";

import { revalidatePath } from "next/cache";
import { fail, str, success, type FormState } from "@/lib/forms";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import type { DocumentKind } from "@/generated/prisma/client";
import { DOCUMENT_KIND_LABELS } from "./kinds";
import { maxUploadBytes, megabytesLabel } from "./limits";
import { DocumentRuleError, deleteDocument, storeDocument, updateDocument } from "./service";

const refresh = () => revalidatePath("/", "layout");

const asKind = (value: string): DocumentKind | null => (Object.hasOwn(DOCUMENT_KIND_LABELS, value) ? (value as DocumentKind) : null);
const missingKind = () => fail("Diga o que é este arquivo.", { kind: ["Escolha uma opção"] });

export async function uploadDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const kind = asKind(str(fd, "kind"));
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Escolha um arquivo.", { file: ["Escolha um arquivo"] });
  const maxBytes = maxUploadBytes();
  if (file.size > maxBytes)
    return fail(`O arquivo excede o limite de ${megabytesLabel(maxBytes)}.`, { file: [`Máximo de ${megabytesLabel(maxBytes)}`] });
  if (!kind) return missingKind();
  try {
    await storeDocument({
      userId: user.id,
      profileId: str(fd, "profileId"),
      kind,
      fileName: file.name,
      name: str(fd, "name"),
      data: Buffer.from(await file.arrayBuffer()),
      notes: str(fd, "notes"),
      meta: await requestMeta(),
    });
  } catch (err) {
    if (err instanceof DocumentRuleError) return fail("O arquivo não foi guardado.", { file: [err.message] });
    if (err instanceof NotFoundError) return fail("Perfil não encontrado.");
    throw err;
  }
  refresh();
  return success("Documento guardado.");
}

export async function updateDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const kind = asKind(str(fd, "kind"));
  if (!kind) return missingKind();
  try {
    await updateDocument(user.id, str(fd, "documentId"), { name: str(fd, "name"), kind, notes: str(fd, "notes") }, await requestMeta());
  } catch (err) {
    if (err instanceof DocumentRuleError) return fail("As mudanças não foram salvas.", { kind: [err.message] });
    if (err instanceof NotFoundError) return fail("Este documento não existe mais.");
    throw err;
  }
  refresh();
  return success("Alterações salvas.");
}

export async function deleteDocumentAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  try {
    await deleteDocument(user.id, str(fd, "documentId"), await requestMeta());
  } catch (err) {
    // Já excluído em outra aba: o resultado é o que a pessoa queria.
    if (!(err instanceof NotFoundError)) throw err;
  }
  refresh();
}
