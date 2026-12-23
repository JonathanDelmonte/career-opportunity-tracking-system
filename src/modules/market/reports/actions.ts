"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, invalid, str, type FormState } from "@/lib/forms";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { createReport, deleteReport, findReport, ReportLimitError, reportInput, type ReportInput } from "./service";

/** Criar, refazer e excluir relatórios de mercado. */

const PAGE = "/inteligencia/relatorios";

async function create(userId: string, profileId: string, input: ReportInput): Promise<FormState> {
  let id: string;
  try {
    const profile = await assertProfileOwner(userId, profileId);
    const report = await createReport(userId, profile.id, input);
    await audit({ action: "market.report.create", userId, profileId: profile.id, entityType: "marketReport", entityId: report.id, metadata: { kind: input.kind }, ...(await requestMeta()) });
    id = report.id;
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof ReportLimitError) return fail(err.message);
    throw err;
  }
  revalidatePath(PAGE);
  redirect(`${PAGE}/${id}`);
}

export async function createReportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const input = reportInput.safeParse({ kind: str(fd, "kind"), countries: str(fd, "countries").split(",").filter(Boolean), occupation: str(fd, "occupation") });
  if (!input.success) return invalid(input.error, input.error.issues[0]?.message ?? "Revise as escolhas.");
  return create(user.id, str(fd, "_profileId"), input.data);
}

/** Mesmos países e profissão, com os números de agora. O relatório antigo continua guardado. */
export async function redoReportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const report = await findReport(user.id, str(fd, "reportId"));
  if (!report?.input) return fail("Relatório não encontrado.");
  return create(user.id, report.profile.id, report.input);
}

export async function deleteReportAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const id = str(fd, "reportId");
  try {
    const { profileId } = await deleteReport(user.id, id);
    await audit({ action: "market.report.delete", userId: user.id, profileId, entityType: "marketReport", entityId: id, ...(await requestMeta()) });
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
  revalidatePath(PAGE);
  redirect(PAGE);
}
