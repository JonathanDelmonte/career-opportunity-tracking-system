"use server";

import { revalidatePath } from "next/cache";
import { fail, str, success, type FormState } from "@/lib/forms";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import type { DocumentKind } from "@/generated/prisma/client";
import { maxUploadBytes, megabytesLabel } from "./limits";
import { DOCUMENT_KIND_LABELS, DocumentRuleError, deleteDocument, storeDocument } from "./service";

export async function uploadDocumentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  const kind = str(fd, "kind") as DocumentKind;
  const notes = str(fd, "notes");
  const file = fd.get("file");
  if (!(kind in DOCUMENT_KIND_LABELS)) return fail("Selecione o tipo de documento.", { kind: ["Selecione o tipo"] });
  if (!(file instanceof File) || file.size === 0) return fail("Selecione um arquivo.", { file: ["Selecione um arquivo"] });
  const maxBytes = maxUploadBytes();
  if (file.size > maxBytes)
    return fail(`O arquivo excede o limite de ${megabytesLabel(maxBytes)}.`, { file: [`Máximo de ${megabytesLabel(maxBytes)}`] });
  try {
    await storeDocument({
      userId: user.id,
      profileId,
      kind,
      fileName: file.name,
      data: Buffer.from(await file.arrayBuffer()),
      notes,
      meta: await requestMeta(),
    });
  } catch (err) {
    if (err instanceof DocumentRuleError) return fail(err.message, { file: [err.message] });
    if (err instanceof NotFoundError) return fail("Perfil não encontrado.");
    throw err;
  }
  revalidatePath("/", "layout");
  return success("Documento guardado com criptografia.");
}

export async function deleteDocumentAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  try {
    await deleteDocument(user.id, str(fd, "documentId"), await requestMeta());
  } catch (err) {
    if (!(err instanceof NotFoundError)) throw err;
  }
  revalidatePath("/", "layout");
}
