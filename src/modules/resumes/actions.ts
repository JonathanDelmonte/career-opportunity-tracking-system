"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, invalid, optStr, str, success, bool, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/dal";
import { requestMeta } from "@/modules/audit/request-meta";
import { NotFoundError } from "@/modules/profiles/access";
import type { ResumeFormat } from "./export-url";
import { suggestedTitle } from "./naming";
import {
  createResume,
  deleteResume,
  deleteVersion,
  duplicateResume,
  restoreVersion,
  resumeMetaSchema,
  ResumeRuleError,
  snapshotForDownload,
  snapshotResume,
  updateResume,
} from "./service";

function refresh() {
  revalidatePath("/", "layout");
}

function known(err: unknown): FormState | null {
  if (err instanceof NotFoundError || err instanceof ResumeRuleError) return fail(err.message);
  return null;
}

/** O nome é opcional para quem cria: em branco, sai do idioma e da área ("Currículo em inglês · Front-end"). */
function readMeta(fd: FormData) {
  const language = str(fd, "language");
  const targetArea = optStr(fd, "targetArea");
  return { title: str(fd, "title") || suggestedTitle(language, targetArea), language, template: str(fd, "template"), targetArea };
}

export async function createResumeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readMeta(fd);
  const parsed = resumeMetaSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, raw);
  let id: string;
  try {
    const resume = await createResume(
      user.id,
      { ...parsed.data, profileId: str(fd, "profileId"), baseResumeId: bool(fd, "copyMaster") ? optStr(fd, "masterId") : null },
      await requestMeta(),
    );
    id = resume.id;
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  refresh();
  redirect(`/curriculos/${id}`);
}

export async function updateResumeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = resumeMetaSchema.safeParse(readMeta(fd));
  if (!parsed.success) return invalid(parsed.error);
  let config: unknown;
  try {
    config = JSON.parse(str(fd, "config") || "{}");
  } catch {
    return fail("Configuração inválida.");
  }
  try {
    await updateResume(user.id, str(fd, "resumeId"), { ...parsed.data, config }, await requestMeta());
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  refresh();
  return success("Currículo salvo.");
}

export async function duplicateResumeAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const copy = await duplicateResume(user.id, str(fd, "resumeId"), await requestMeta());
  refresh();
  redirect(`/curriculos/${copy.id}`);
}

export async function deleteResumeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteResume(user.id, str(fd, "resumeId"), await requestMeta());
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
  refresh();
  redirect("/curriculos?excluido=1");
}

export async function snapshotResumeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const r = await snapshotResume(user.id, str(fd, "resumeId"), { label: optStr(fd, "label")?.slice(0, 80) ?? null, origin: "MANUAL_SNAPSHOT" }, await requestMeta());
    refresh();
    return success(r.kept ? `Versão ${r.version.number} guardada.` : `Nada mudou desde a versão ${r.version.number}, então ela continua valendo.`);
  } catch (err) {
    const k = known(err);
    if (k) return k;
    throw err;
  }
}

/**
 * Registra a versão que vai ser baixada, antes do download, e devolve qual é: assim a página já a mostra.
 * Nulo se não deu para registrar.
 */
export async function registerDownloadAction(resumeId: string, format: ResumeFormat): Promise<string | null> {
  const user = await requireUser();
  try {
    const { version } = await snapshotForDownload(user.id, String(resumeId), format === "docx" ? "docx" : "pdf", await requestMeta());
    refresh();
    return version.id;
  } catch (err) {
    if (known(err)) return null;
    throw err;
  }
}

export async function restoreVersionAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const resumeId = str(fd, "resumeId");
  await restoreVersion(user.id, resumeId, str(fd, "versionId"), await requestMeta());
  refresh();
  // Da página da versão, volta para o editor; de dentro dele, não precisa ir a lugar nenhum.
  if (bool(fd, "openEditor")) redirect(`/curriculos/${resumeId}?restaurado=1`);
}

export async function deleteVersionAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const resumeId = str(fd, "resumeId");
  await deleteVersion(user.id, resumeId, str(fd, "versionId"));
  refresh();
}
