"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { bool, echoValues, fail, invalid, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { requireUser } from "@/modules/auth/dal";
import { requestMeta } from "@/modules/audit/request-meta";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import type { RunSummary } from "@/modules/search/runner";
import { revokeAutomatedSearch } from "./consent";
import {
  createOperation,
  deleteOperation,
  duplicateOperation,
  OperationError,
  runOperationNow,
  setOperationStatus,
  updateOperation,
} from "./service";
import { operationSchema, readOperationForm } from "./schemas";

function refresh() {
  revalidatePath("/operacoes", "layout");
  revalidatePath("/oportunidades", "layout");
  revalidatePath("/painel");
}

/** Erros esperados viram mensagem no formulário; o resto sobe (e cai na página de erro). */
function handled(err: unknown, values?: Record<string, unknown>): FormState | null {
  if (err instanceof NotFoundError) return fail(err.message, undefined, values);
  if (err instanceof OperationError) return fail(err.message, err.field ? { [err.field]: [err.message] } : undefined, values);
  return null;
}

export async function createOperationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readOperationForm(fd);
  const values = echoValues({ ...raw, consent: bool(fd, "consent") }, [], fd);
  const parsed = operationSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  let id: string;
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const op = await createOperation(user.id, profile.id, parsed.data, { consent: bool(fd, "consent"), meta: await requestMeta() });
    id = op.id;
  } catch (err) {
    const state = handled(err, values);
    if (state) return state;
    throw err;
  }
  refresh();
  redirect(`/operacoes/${id}?criada=1`);
}

export async function updateOperationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readOperationForm(fd);
  const values = echoValues({ ...raw, consent: bool(fd, "consent") }, [], fd);
  const parsed = operationSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  try {
    await updateOperation(user.id, str(fd, "_operationId"), parsed.data, { consent: bool(fd, "consent"), meta: await requestMeta() });
  } catch (err) {
    const state = handled(err, values);
    if (state) return state;
    throw err;
  }
  refresh();
  return success("Operação salva. A próxima rodada já usa os critérios novos.");
}

export async function deleteOperationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteOperation(user.id, str(fd, "_operationId"), await requestMeta());
  } catch (err) {
    const state = handled(err);
    if (state) return state;
    throw err;
  }
  refresh();
  redirect("/operacoes?excluida=1");
}

export async function duplicateOperationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id: string;
  try {
    id = (await duplicateOperation(user.id, str(fd, "_operationId"), await requestMeta())).id;
  } catch (err) {
    const state = handled(err);
    if (state) return state;
    throw err;
  }
  refresh();
  redirect(`/operacoes/${id}/editar?copia=1`);
}

export async function setOperationStatusAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const status = str(fd, "status") === "ACTIVE" ? "ACTIVE" : "PAUSED";
  try {
    await setOperationStatus(user.id, str(fd, "_operationId"), status, await requestMeta());
  } catch (err) {
    const state = handled(err);
    if (state) return state;
    throw err;
  }
  refresh();
  return success(status === "ACTIVE" ? "Operação retomada. Ela entra na próxima rodada do agendador." : "Operação pausada.");
}

function runMessage(r: RunSummary): string {
  const found = r.matched === 1 ? "1 vaga compatível" : `${r.matched} vagas compatíveis`;
  const fresh = r.created === 0 ? "nenhuma nova" : r.created === 1 ? "1 nova" : `${r.created} novas`;
  if (r.status === "FAILED") return "A busca falhou em todas as fontes. Veja o motivo de cada uma abaixo.";
  if (r.status === "PARTIAL") return `Busca parcial: ${found} (${fresh}). Nem todas as fontes foram consultadas — veja o motivo de cada uma abaixo.`;
  return `Busca concluída: ${found} (${fresh}).`;
}

export async function runOperationNowAction(_prev: FormState<RunSummary>, fd: FormData): Promise<FormState<RunSummary>> {
  const user = await requireUser();
  try {
    const result = await runOperationNow(user.id, str(fd, "_operationId"), await requestMeta());
    refresh();
    return { ok: result.status !== "FAILED", message: runMessage(result), data: result, nonce: Date.now() };
  } catch (err) {
    const state = handled(err);
    if (state) return state as FormState<RunSummary>;
    logger.error({ err }, "falha ao executar operação manualmente");
    return fail("Não foi possível executar a busca agora. Tente de novo em instantes.");
  }
}

export async function revokeAutomatedSearchAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const paused = await revokeAutomatedSearch(user.id, profile.id, await requestMeta());
    refresh();
    revalidatePath("/configuracoes/privacidade");
    return success(paused ? `Autorização revogada. ${paused === 1 ? "1 operação parou" : `${paused} operações pararam`} de rodar sozinhas.` : "Autorização revogada.");
  } catch (err) {
    const state = handled(err);
    if (state) return state;
    throw err;
  }
}
