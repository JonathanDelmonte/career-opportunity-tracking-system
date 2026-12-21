import "server-only";
import type { z } from "zod";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { adapterFor } from "./adapters";
import { finishCall, reserveCall } from "./budget";
import { PROVIDER_INFO, TASK_EFFORT, costMicroUsd, formatUsd, maxPriceOf, priceOf, supportsRefusalFallback, type AiProvider, type AiTaskKind } from "./catalog";
import { loadAiCredentials, markAiCredential, type LoadedAiCredential } from "./credentials";
import { parseStructured, portableSchema } from "./schema";
import { effectiveRoute, getAiSettings, type RouteEntry } from "./settings";
import { AiProviderError, ERROR_MESSAGES, RETRIABLE, type AdapterResponse, type AiErrorKind } from "./types";

/**
 * Porta única para os provedores de IA: escolhe a rota da tarefa, reserva o custo no limite do mês,
 * chama o provedor, valida a resposta no esquema e registra tokens e custo. Se um provedor falhar,
 * passa para o próximo da rota; se todos falharem por algo passageiro, a tarefa volta para a fila.
 */

/** Plano gratuito do Groq no gpt-oss: 8 mil tokens por minuto, contando entrada e saída pedida. */
export const GROQ_FREE_TPM = 8_000;
const MIN_OUTPUT_TOKENS = 1_200;

export function estimateTokens(text: string): number {
  // Conservador para português com JSON: cerca de 3 caracteres por token.
  return Math.ceil(text.length / 3);
}

export interface Attempt {
  provider: AiProvider;
  model: string;
  kind: AiErrorKind | "budget" | "skipped";
  message: string;
}

/** Nenhum provedor pôde atender agora por um motivo passageiro: a tarefa tenta de novo mais tarde. */
export class AiRetryLaterError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs: number,
    readonly attempts: Attempt[],
  ) {
    super(message);
    this.name = "AiRetryLaterError";
  }
}

/** Falha definitiva (sem chave, sem créditos, limite do mês, recusa...). */
export class AiFailedError extends Error {
  constructor(
    message: string,
    readonly attempts: Attempt[],
    readonly reason: "no_provider" | "budget" | "provider" = "provider",
  ) {
    super(message);
    this.name = "AiFailedError";
  }
}

export interface StructuredRequest<T> {
  userId: string;
  profileId: string | null;
  taskId: string | null;
  kind: AiTaskKind;
  system: string;
  prompt: string;
  schemaName: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  /** Momento (epoch ms) em que a tarefa precisa parar (limite de duração da função). */
  deadline?: number;
}

export interface StructuredResult<T> {
  data: T;
  provider: AiProvider;
  model: string;
  servedModels: string[];
  costMicroUsd: number;
  free: boolean;
}

function isFree(entry: RouteEntry, cred: LoadedAiCredential): boolean {
  if (entry.provider === "groq") return cred.settings.plan === "free";
  if (entry.provider === "openrouter") return entry.model.endsWith(":free");
  return false;
}

function priceFor(entry: RouteEntry, cred: LoadedAiCredential): { input: number; output: number } {
  if (entry.provider === "openrouter") {
    if (entry.model.endsWith(":free")) return { input: 0, output: 0 };
    if (entry.model === cred.settings.model && cred.settings.price) return cred.settings.price;
  }
  return priceOf(entry.provider, entry.model) ?? maxPriceOf(entry.provider);
}

export function responseCost(provider: AiProvider, out: Pick<AdapterResponse, "iterations" | "reportedCostMicroUsd" | "inputTokens" | "outputTokens">, price: { input: number; output: number }): number {
  if (out.reportedCostMicroUsd !== null) return out.reportedCostMicroUsd;
  if (out.iterations.length) {
    let total = 0;
    for (const it of out.iterations) {
      const p = (provider === "anthropic" ? priceOf("anthropic", it.model) : null) ?? price;
      total += p.input * it.inputTokens + p.input * 1.25 * it.cacheWriteTokens + p.input * 0.1 * it.cacheReadTokens + p.output * it.outputTokens;
    }
    return Math.ceil(total);
  }
  return costMicroUsd(price, out.inputTokens, out.outputTokens);
}

function summarize(attempts: Attempt[]): string {
  if (!attempts.length) return "Nenhum provedor respondeu.";
  return attempts
    .map((a) => `${PROVIDER_INFO[a.provider].label}: ${a.kind === "budget" || a.kind === "skipped" ? a.message : ERROR_MESSAGES[a.kind]}`)
    .join(" · ");
}

async function notifyBudget(userId: string, spent: number, limit: number) {
  const since = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const title = "Limite mensal de IA atingido";
  const exists = await prisma.notification.findFirst({ where: { userId, type: "ai", title, createdAt: { gte: since } }, select: { id: true } });
  if (exists) return;
  await prisma.notification.create({
    data: {
      userId,
      type: "ai",
      title,
      body: `Gasto do mês: ${formatUsd(spent)} de ${formatUsd(limit)}. Tarefas pagas ficam paradas até você aumentar o limite ou o mês virar; provedores em plano gratuito continuam funcionando.`,
      link: "/configuracoes/provedores-ia",
    },
  });
}

export async function runStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
  const [settings, creds] = await Promise.all([getAiSettings(req.userId), loadAiCredentials(req.userId)]);
  const route = effectiveRoute(req.kind, settings.routes, creds);
  if (!route.length) {
    throw new AiFailedError("Nenhum provedor de IA com chave válida. Cadastre uma chave em Configurações › Provedores de IA.", [], "no_provider");
  }
  const jsonSchema = portableSchema(req.schema);
  const estInput = estimateTokens(req.system + req.prompt + JSON.stringify(jsonSchema));
  const attempts: Attempt[] = [];
  let retryAfterMs = 0;
  let budget: { spent: number; limit: number } | null = null;

  for (const entry of route) {
    const cred = creds.find((c) => c.provider === entry.provider);
    if (!cred) continue;
    const free = isFree(entry, cred);
    let maxOut = req.maxOutputTokens;
    if (entry.provider === "groq" && free) {
      const room = GROQ_FREE_TPM - estInput - 300;
      if (room < MIN_OUTPUT_TOKENS) {
        attempts.push({
          provider: entry.provider,
          model: entry.model,
          kind: "too_large",
          message: `Pedido de cerca de ${estInput.toLocaleString("pt-BR")} tokens, acima do limite por minuto do plano gratuito do Groq.`,
        });
        continue;
      }
      maxOut = Math.min(maxOut, room);
    }
    const price = priceFor(entry, cred);
    // Pior caso: entrada estimada com folga e a saída máxima; com a alternativa automática da
    // Anthropic, a tentativa recusada e a da alternativa são cobradas, e a alternativa pode custar mais.
    const fallback = entry.provider === "anthropic" && supportsRefusalFallback(entry.model);
    const worst = free ? 0 : costMicroUsd(fallback ? maxPriceOf("anthropic") : price, Math.ceil(estInput * 1.2), maxOut) * (fallback ? 2 : 1);

    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = req.deadline ? req.deadline - Date.now() : Infinity;
      if (remaining < 25_000) {
        attempts.push({ provider: entry.provider, model: entry.model, kind: "timeout", message: "Sem tempo para mais uma tentativa nesta rodada." });
        throw new AiRetryLaterError(summarize(attempts), 60_000, attempts);
      }
      const reservation = await reserveCall({
        userId: req.userId,
        profileId: req.profileId,
        taskId: req.taskId,
        task: req.kind,
        provider: entry.provider,
        model: entry.model,
        worstCaseMicroUsd: worst,
        free,
      });
      if (!reservation.ok) {
        budget = { spent: reservation.spentMicroUsd, limit: reservation.limitMicroUsd };
        attempts.push({
          provider: entry.provider,
          model: entry.model,
          kind: "budget",
          message: `limite mensal de ${formatUsd(reservation.limitMicroUsd)} não comporta esta chamada (gasto: ${formatUsd(reservation.spentMicroUsd)})`,
        });
        break;
      }
      const started = Date.now();
      let closed = false;
      try {
        const out = await adapterFor(entry.provider).complete({
          provider: entry.provider,
          model: entry.model,
          apiKey: cred.apiKey,
          settings: cred.settings,
          system: req.system,
          prompt: req.prompt,
          schemaName: req.schemaName,
          jsonSchema,
          maxOutputTokens: maxOut,
          // No plano gratuito do Groq cada token conta no limite por minuto: raciocínio curto.
          effort: entry.provider === "groq" && free ? "low" : TASK_EFFORT[req.kind],
          timeoutMs: Math.min(150_000, Math.max(20_000, remaining - 10_000)),
        });
        const cost = free ? 0 : responseCost(entry.provider, out, price);
        const end = { inputTokens: out.inputTokens, outputTokens: out.outputTokens, costMicroUsd: cost, servedModels: out.servedModels };
        let data: T;
        try {
          data = parseStructured(out.text, req.schema);
        } catch (err) {
          closed = true;
          await finishCall(reservation.callId, {
            ...end,
            status: "error",
            errorKind: "invalid_output",
            error: err instanceof Error ? err.message : "Resposta fora do formato.",
            latencyMs: Date.now() - started,
          });
          throw err;
        }
        closed = true;
        await finishCall(reservation.callId, { ...end, status: "ok", latencyMs: Date.now() - started });
        if (cred.lastStatus !== "ok") await markAiCredential(req.userId, entry.provider, "ok");
        return { data, provider: entry.provider, model: entry.model, servedModels: out.servedModels, costMicroUsd: cost, free };
      } catch (raw) {
        const err = raw instanceof AiProviderError ? raw : new AiProviderError("unavailable", raw instanceof Error ? raw.message.slice(0, 200) : "Falha desconhecida.");
        if (!closed) {
          const usage = err.opts.usage;
          await finishCall(reservation.callId, {
            status: "error",
            errorKind: err.kind,
            error: err.message,
            inputTokens: usage?.inputTokens ?? 0,
            outputTokens: usage?.outputTokens ?? 0,
            costMicroUsd: usage && !free ? costMicroUsd(price, usage.inputTokens, usage.outputTokens) : 0,
            servedModels: usage?.servedModels ?? [],
            latencyMs: Date.now() - started,
          }).catch(() => undefined);
        }
        attempts.push({ provider: entry.provider, model: entry.model, kind: err.kind, message: err.message });
        logger.warn({ provider: entry.provider, model: entry.model, kind: err.kind, status: err.opts.status }, "falha em chamada de IA");
        if (err.kind === "auth") await markAiCredential(req.userId, entry.provider, "invalid_key", ERROR_MESSAGES.auth);
        else if (err.kind === "no_credit") await markAiCredential(req.userId, entry.provider, "no_credit", ERROR_MESSAGES.no_credit);
        else if (err.kind === "model_not_found") await markAiCredential(req.userId, entry.provider, "error", err.message);
        if (err.kind === "invalid_output" && attempt === 0) continue;
        if (RETRIABLE.has(err.kind)) retryAfterMs = Math.max(retryAfterMs, err.opts.retryAfterMs ?? 0);
        break;
      }
    }
  }

  const retriable = attempts.some((a) => a.kind !== "budget" && a.kind !== "skipped" && RETRIABLE.has(a.kind));
  if (retriable) throw new AiRetryLaterError(summarize(attempts), retryAfterMs, attempts);
  if (budget && attempts.every((a) => a.kind === "budget" || a.kind === "too_large")) {
    await notifyBudget(req.userId, budget.spent, budget.limit);
    throw new AiFailedError(
      `Limite mensal de IA atingido: ${formatUsd(budget.spent)} de ${formatUsd(budget.limit)}. Aumente o limite em Configurações › Provedores de IA ou use um provedor em plano gratuito.`,
      attempts,
      "budget",
    );
  }
  throw new AiFailedError(summarize(attempts), attempts);
}
