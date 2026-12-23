"use server";

import { revalidatePath } from "next/cache";
import { env } from "@/lib/env";
import { bool, fail, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { SafeFetchError } from "@/lib/safe-fetch";
import { pluralize } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { adapterFor } from "./adapters";
import { serverAddress } from "./adapters/compatible";
import { AI_TASK_KINDS, MODEL_ID, PROVIDER_INFO, isAiProvider, type AiProvider } from "./catalog";
import { ACCOUNT_ID, aiCredentialStatus, deleteAiCredential, loadAiCredentials, saveAiCredential, setAiProviderPaused, validContext, validKey } from "./credentials";
import { liveModels, livePrice, ownServerModels } from "./live-models";
import { resumeWaiting } from "./run-soon";
import { MAX_ROUTE_ENTRIES, normalizeOrder, saveAiSettings, type RouteEntry } from "./settings";
import { AiProviderError, type KeyCheck, type ProviderSettings } from "./types";

/** Provedores de IA da conta: cadastrar, conferir, pausar, ordenar e definir limites e rotas. */

const PAGE = "/configuracoes/provedores-ia";

/** Algo no formulário que a pessoa precisa corrigir antes de salvar. */
class FormProblem extends Error {
  constructor(
    message: string,
    readonly field: string,
    readonly label = "Confira este campo",
  ) {
    super(message);
  }
}

function providerOf(fd: FormData): AiProvider | null {
  const p = str(fd, "provider");
  return isAiProvider(p) ? p : null;
}

function decimal(fd: FormData, name: string): number {
  const text = str(fd, name).replace(/\s/g, "").replace(",", ".");
  return text ? Number(text) : NaN;
}

const resumed = (count: number) => (count ? ` ${pluralize(count, "tarefa que esperava volta", "tarefas que esperavam voltam")} a rodar agora.` : "");

/** Endereço do servidor da pessoa, com a explicação de quando ele não pode ser usado. */
function readServerAddress(fd: FormData): string {
  const raw = str(fd, "baseUrl").trim();
  if (!raw) throw new FormProblem("Informe o endereço do servidor.", "baseUrl", "Obrigatório");
  try {
    return serverAddress(raw, env().AI_LOCAL_HOSTS);
  } catch (err) {
    if (!(err instanceof SafeFetchError)) throw err;
    const internal = env().ON_VERCEL
      ? "Este endereço é da rede do seu computador, e o Farol publicado na internet não chega até ele. Use um endereço https:// público que leve ao servidor ou rode o Farol no mesmo computador."
      : "Este é um endereço interno. Quem administra esta instalação do Farol precisa liberá-lo em AI_LOCAL_HOSTS (ex.: localhost:11434).";
    throw new FormProblem(err.kind === "blocked" ? internal : err.message, "baseUrl");
  }
}

/** Modelo de uma lista ao vivo, com o preço lido no provedor (nunca o que o navegador mandar). */
async function readLiveModel(provider: "openrouter" | "vercel", model: string, plan: "free" | "paid"): Promise<Pick<ProviderSettings, "price">> {
  const listed = await liveModels(provider).catch(() => null);
  const found = listed?.find((m) => m.id === model);
  if (found && !found.structured) throw new FormProblem("Este modelo não devolve resposta estruturada, e o Farol precisa dela. Escolha outro da lista.", "model");
  if (provider === "vercel" && listed && !found)
    throw new FormProblem("Este modelo não está entre os que a Vercel atende sem treinar com o conteúdo. Escolha um da lista.", "model");
  const price = await livePrice(provider, model).catch(() => null);
  if (provider === "vercel" && plan === "paid" && !price)
    throw new FormProblem("Não foi possível ler o preço deste modelo na Vercel, e sem ele o limite de gasto não funciona. Tente de novo em alguns minutos ou escolha outro.", "model");
  return price ? { price } : {};
}

async function readSettings(fd: FormData, provider: AiProvider): Promise<ProviderSettings> {
  const plan = str(fd, "plan") === "paid" ? "paid" : "free";
  const model = str(fd, "model").trim();
  const settings: ProviderSettings = { plan, model: model || undefined };
  // Na ordem da tela: um endereço errado é apontado antes de pedir o modelo.
  if (provider === "compatible") settings.baseUrl = readServerAddress(fd);
  if (!PROVIDER_INFO[provider].models.length) {
    if (!model) throw new FormProblem("Escolha o modelo.", "model", "Obrigatório");
    if (!MODEL_ID.test(model)) throw new FormProblem("O nome do modelo tem caracteres que não são aceitos.", "model");
  }
  if (provider === "openrouter" || provider === "vercel") return { ...settings, ...(await readLiveModel(provider, model, plan)) };
  if (provider === "cloudflare") {
    const accountId = str(fd, "accountId").trim().toLowerCase();
    if (!ACCOUNT_ID.test(accountId)) throw new FormProblem("O Account ID da Cloudflare tem 32 caracteres, com números e letras de a até f.", "accountId");
    return { ...settings, accountId };
  }
  if (provider === "compatible") {
    const context = str(fd, "contextTokens").replace(/\D/g, "");
    if (context && !validContext(Number(context))) throw new FormProblem("O contexto vai de 1.000 a 2.000.000 de tokens.", "contextTokens");
    if (context) settings.contextTokens = Number(context);
    if (plan === "paid") {
      const price = { input: decimal(fd, "priceInput"), output: decimal(fd, "priceOutput") };
      if (!(price.input >= 0 && price.output >= 0 && price.input <= 1_000 && price.output <= 1_000))
        throw new FormProblem("Informe os preços do serviço, em dólares por milhão de tokens: é com eles que o limite de gasto funciona.", "priceInput");
      settings.price = price;
    }
  }
  return settings;
}

interface KeyResult extends KeyCheck {
  status: string;
  error: string | null;
  /** Não adianta salvar: a pessoa precisa corrigir algo. */
  fatal: boolean;
  field?: string;
}

async function checkKey(provider: AiProvider, apiKey: string, settings: ProviderSettings): Promise<KeyResult> {
  try {
    const found = (await adapterFor(provider).verifyKey(apiKey, settings)) ?? {};
    return { status: "ok", error: null, fatal: false, ...found };
  } catch (err) {
    if (!(err instanceof AiProviderError)) {
      logger.warn({ provider }, "falha ao conferir chave de IA");
      return { status: "error", error: "Não foi possível conferir a chave agora.", fatal: false };
    }
    const status = err.kind === "auth" ? "invalid_key" : err.kind === "no_credit" ? "no_credit" : err.kind === "rate_limit" ? "rate_limited" : "error";
    return { status, error: err.forPerson, fatal: err.kind === "auth" || Boolean(err.opts.field), field: err.opts.field };
  }
}

const originOf = (address: string | undefined) => (address ? new URL(address).origin : "");

/**
 * Salva a chave (conferida com o provedor antes) e os ajustes. Quando nada muda na conexão, salva só os
 * ajustes (plano e modelo), sem conferir de novo.
 */
export async function saveAiCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const provider = providerOf(fd);
  if (!provider) return fail("Provedor inválido.");
  const info = PROVIDER_INFO[provider];
  const own = provider === "compatible";
  const typed = str(fd, "apiKey").trim();
  const current = (await loadAiCredentials(user.id)).find((c) => c.provider === provider);
  if (!typed && !current && !own) return fail(`Cole a chave de API (${info.label}).`, { apiKey: ["Obrigatório"] });
  if (typed && !validKey(provider, typed)) return fail(`Confira a chave. ${info.keyHint}.`, { apiKey: ["Formato inválido"] });

  let settings: ProviderSettings;
  try {
    settings = await readSettings(fd, provider);
  } catch (err) {
    if (err instanceof FormProblem) return fail(err.message, { [err.field]: [err.label] });
    throw err;
  }
  // A chave guardada só vai para o servidor em que foi cadastrada.
  if (own && !typed && current?.apiKey && originOf(current.settings.baseUrl) !== originOf(settings.baseUrl))
    return fail("O servidor mudou. Por segurança, digite de novo a chave dele.", { apiKey: ["Digite de novo"] });

  const apiKey = typed || current?.apiKey || "";
  const before = current?.settings;
  const sameConnection = before && !typed && before.accountId === settings.accountId && (!own || (before.baseUrl === settings.baseUrl && before.model === settings.model && Boolean(before.format)));
  let check: KeyResult;
  if (sameConnection) {
    if (own) settings = { ...settings, format: before.format, contextTokens: settings.contextTokens ?? before.contextTokens };
    const known = current!.lastStatus === "ok" || current!.lastStatus === "invalid_key";
    check = { status: known ? current!.lastStatus! : "unchecked", error: null, fatal: false };
  } else {
    check = await checkKey(provider, apiKey, settings);
    if (check.fatal) return fail(`${check.error} Nada foi salvo.`, { [check.field ?? "apiKey"]: ["Confira este campo"] });
  }
  await saveAiCredential(user.id, provider, apiKey, { ...settings, ...check.settings }, { status: check.status, error: check.error });
  await audit({
    action: current ? "ai.credential.update" : "ai.credential.save",
    userId: user.id,
    entityType: "aiCredential",
    subject: provider,
    metadata: { status: check.status, plan: settings.plan ?? null, model: settings.model ?? null },
    ...(await requestMeta()),
  });
  const waiting = current?.disabledAt ? 0 : await resumeWaiting(user.id);
  revalidatePath(PAGE);
  if (sameConnection) return success(`Ajustes salvos.${resumed(waiting)}`);
  if (check.status !== "ok") return success(`${own ? "Servidor salvo" : "Chave salva"}, mas a conferência não terminou: ${check.error}`);
  return success(`${own ? "Servidor conectado." : `${info.label}: chave aceita.`}${check.note ? ` ${check.note}` : ""}${resumed(waiting)}`);
}

export interface ModelOption {
  id: string;
  name: string;
  input: number | null;
  output: number | null;
  free: boolean;
}

/** Modelos para escolher: a lista pública do OpenRouter ou da Vercel, ou os instalados no servidor da pessoa. */
export async function loadModelsAction(fd: FormData): Promise<{ ok: true; models: ModelOption[] } | { ok: false; message: string; field?: string }> {
  const user = await requireUser();
  const provider = providerOf(fd);
  try {
    if (provider === "openrouter" || provider === "vercel") {
      const models = (await liveModels(provider))
        .filter((m) => m.structured)
        .map((m) => ({ id: m.id, name: m.name, input: m.price?.input ?? null, output: m.price?.output ?? null, free: m.free }))
        .sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name, "pt-BR"));
      return { ok: true, models };
    }
    if (provider !== "compatible") return { ok: false, message: "Provedor inválido." };
    const baseUrl = readServerAddress(fd);
    const saved = (await loadAiCredentials(user.id)).find((c) => c.provider === provider);
    const key = str(fd, "apiKey").trim() || (originOf(saved?.settings.baseUrl) === originOf(baseUrl) ? (saved?.apiKey ?? "") : "");
    const models = await ownServerModels(baseUrl, key);
    return { ok: true, models: models.map((id) => ({ id, name: id, input: null, output: null, free: false })) };
  } catch (err) {
    if (err instanceof FormProblem) return { ok: false, message: err.message, field: err.field };
    if (provider === "compatible" && err instanceof AiProviderError) return { ok: false, message: err.forPerson, field: err.opts.field };
    logger.warn({ provider, err: err instanceof Error ? err.message : String(err) }, "lista de modelos de IA indisponível");
    return { ok: false, message: "Não foi possível carregar a lista agora. Digite o nome do modelo, como aparece no site do provedor." };
  }
}

export async function testAiCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const provider = providerOf(fd);
  const cred = provider && (await loadAiCredentials(user.id)).find((c) => c.provider === provider);
  if (!cred) return fail("Chave não encontrada.");
  const check = await checkKey(cred.provider, cred.apiKey, cred.settings);
  await saveAiCredential(user.id, cred.provider, cred.apiKey, { ...cred.settings, ...check.settings }, { status: check.status, error: check.error });
  const waiting = check.status === "ok" && !cred.disabledAt ? await resumeWaiting(user.id) : 0;
  revalidatePath(PAGE);
  if (check.status !== "ok") return fail(check.error ?? "Falha ao conferir.");
  return success(`${cred.provider === "compatible" ? "Servidor conferido." : "Chave conferida: o provedor aceitou."}${check.note ? ` ${check.note}` : ""}${resumed(waiting)}`);
}

export async function deleteAiCredentialAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const provider = providerOf(fd);
  if (!provider) return fail("Provedor inválido.");
  const removed = await deleteAiCredential(user.id, provider);
  if (removed) await audit({ action: "ai.credential.delete", userId: user.id, entityType: "aiCredential", subject: provider, ...(await requestMeta()) });
  revalidatePath(PAGE);
  return success(`Removido: ${PROVIDER_INFO[provider].label}.`);
}

/** Pausa ou volta a usar um provedor; a chave continua guardada. */
export async function pauseAiProviderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const provider = providerOf(fd);
  if (!provider) return fail("Provedor inválido.");
  const pause = str(fd, "pause") === "1";
  const changed = await setAiProviderPaused(user.id, provider, pause);
  if (changed) await audit({ action: pause ? "ai.credential.pause" : "ai.credential.resume", userId: user.id, entityType: "aiCredential", subject: provider, ...(await requestMeta()) });
  const waiting = changed && !pause ? await resumeWaiting(user.id) : 0;
  revalidatePath(PAGE);
  if (!pause) return success(`De volta ao uso.${resumed(waiting)}`);
  const inUse = (await aiCredentialStatus(user.id)).some((c) => !c.disabledAt && c.lastStatus !== "invalid_key");
  return success(inUse ? "Pausado: as tarefas seguem com os outros provedores." : "Pausado. Sem outro provedor em uso, nada de IA roda até você voltar a usar um deles.");
}

/** Ordem de preferência dos provedores, para as tarefas sem escolha própria. */
export async function saveProviderOrderAction(order: string[]): Promise<void> {
  const user = await requireUser();
  const providerOrder = normalizeOrder(Array.isArray(order) ? order.map(String) : []);
  await saveAiSettings(user.id, { providerOrder });
  await audit({ action: "ai.provider.order", userId: user.id, metadata: { order: providerOrder.join(", ") }, ...(await requestMeta()) });
  revalidatePath(PAGE);
}

export async function saveAiSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const limit = decimal(fd, "monthlyLimit");
  if (!Number.isFinite(limit) || limit < 0 || limit > 500) return fail("O limite mensal vai de US$ 0 a US$ 500.", { monthlyLimit: ["De 0 a 500"] });
  const daily = Number(str(fd, "autoAnalysisDailyMax") || "10");
  if (!Number.isInteger(daily) || daily < 1 || daily > 50) return fail("O limite diário de análises automáticas vai de 1 a 50.", { autoAnalysisDailyMax: ["De 1 a 50"] });
  const routes: Partial<Record<(typeof AI_TASK_KINDS)[number], RouteEntry[]>> = {};
  for (const kind of AI_TASK_KINDS) {
    const entries: RouteEntry[] = [];
    for (let i = 0; i < MAX_ROUTE_ENTRIES; i++) {
      const [provider, ...rest] = str(fd, `route.${kind}.${i}`).split(":");
      const model = rest.join(":");
      if (isAiProvider(provider) && model) entries.push({ provider, model });
    }
    if (entries.length) routes[kind] = entries;
  }
  const saved = await saveAiSettings(user.id, {
    monthlyLimitMicroUsd: Math.round(limit * 1_000_000),
    autoAnalysis: bool(fd, "autoAnalysis"),
    autoAnalysisDailyMax: daily,
    routes,
  });
  await audit({
    action: "ai.settings.update",
    userId: user.id,
    metadata: { monthlyLimitMicroUsd: saved.monthlyLimitMicroUsd, autoAnalysis: saved.autoAnalysis, autoAnalysisDailyMax: saved.autoAnalysisDailyMax },
    ...(await requestMeta()),
  });
  revalidatePath(PAGE);
  return success("Preferências de IA salvas.");
}
