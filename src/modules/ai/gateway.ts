import "server-only";
import type { z } from "zod";
import { logger } from "@/lib/logger";
import { notify } from "@/modules/notifications/service";
import { adapterFor } from "./adapters";
import { finishCall, reserveCall } from "./budget";
import { PROVIDER_INFO, TASK_EFFORT, costMicroUsd, formatUsd, maxPriceOf, priceOf, supportsRefusalFallback, type AiProvider, type AiTaskKind } from "./catalog";
import { coolDownAiCredential, loadAiCredentials, markAiCredential, type LoadedAiCredential } from "./credentials";
import { parseStructured, portableSchema } from "./schema";
import { effectiveRoute, getAiSettings, isFreeUse, type RouteEntry } from "./settings";
import { AiProviderError, RETRIABLE, type AdapterResponse, type AiErrorKind } from "./types";

/**
 * Porta única para os provedores de IA: escolhe a rota da tarefa, reserva o custo no limite do mês,
 * chama o provedor, valida a resposta no esquema e registra tokens e custo. Se um provedor falhar,
 * passa para o próximo da rota; se todos falharem por algo passageiro, a tarefa volta para a fila. Quem
 * avisa que a cota acabou fica de fora até a hora em que ela volta, sem gastar chamadas à toa.
 */

/** Plano gratuito do Groq no gpt-oss: 8 mil tokens por minuto, contando entrada e saída pedida. */
export const GROQ_FREE_TPM = 8_000;
const MIN_OUTPUT_TOKENS = 1_200;
/** Espera a partir da qual o provedor fica de fora até a cota voltar (menos que isso, a própria tarefa espera). */
const COOLDOWN_MIN_MS = 2 * 60_000;
const COOLDOWN_MAX_MS = 24 * 3_600_000;
const CALL_MAX_MS = 150_000;
/** Um modelo no computador da pessoa pode ser lento: usa o tempo que a execução tiver. */
const OWN_SERVER_MAX_MS = 15 * 60_000;

export function estimateTokens(text: string): number {
  // Conservador para português com JSON: cerca de 3 caracteres por token.
  return Math.ceil(text.length / 3);
}

export interface Attempt {
  provider: AiProvider;
  model: string;
  kind: AiErrorKind | "budget";
  /** O motivo, como a pessoa lê. */
  message: string;
}

/** Tentativas em que o provedor chegou a trabalhar no pedido (e pode ter cobrado por isso). */
const WORKED: ReadonlySet<Attempt["kind"]> = new Set(["timeout", "refusal", "invalid_output", "bad_request"]);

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

  /** Nenhum provedor chegou a trabalhar (cota esgotada, servidor desligado): esperar não custa nada. */
  get idle(): boolean {
    return !this.attempts.some((a) => WORKED.has(a.kind));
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

function priceFor(entry: RouteEntry, cred: LoadedAiCredential): { input: number; output: number } {
  const saved = entry.model === cred.settings.model ? cred.settings.price : undefined;
  return priceOf(entry.provider, entry.model) ?? saved ?? maxPriceOf(entry.provider);
}

/** Quantos tokens cabem num pedido, somando a resposta: o limite por minuto do Groq gratuito ou o contexto do modelo. */
function capacityOf(entry: RouteEntry, cred: LoadedAiCredential, free: boolean): { tokens: number; limit: string } | null {
  if (entry.provider === "groq" && free) return { tokens: GROQ_FREE_TPM, limit: "passa do limite de 8 mil por minuto do plano gratuito" };
  const own = entry.provider === "compatible";
  const context = own ? cred.settings.contextTokens : PROVIDER_INFO[entry.provider].models.find((m) => m.id === entry.model)?.context;
  if (!context) return null;
  const size = context.toLocaleString("pt-BR");
  return { tokens: context, limit: own ? `não cabe, com a resposta, no contexto de ${size} do seu modelo; aumente o contexto no servidor e confira de novo` : `não cabe, com a resposta, no contexto de ${size} deste modelo` };
}

/** Quanto falta para a cota do provedor voltar (0 = pode usar). */
function quotaWait(entry: RouteEntry, cred: LoadedAiCredential): number {
  if (!cred.cooldownUntil || (cred.cooldownModel && cred.cooldownModel !== entry.model)) return 0;
  return Math.max(0, cred.cooldownUntil.getTime() - Date.now());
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
  return attempts.map((a) => `${PROVIDER_INFO[a.provider].label}: ${a.message}`).join(" · ");
}

async function notifyBudget(userId: string, spent: number, limit: number) {
  await notify({
    userId,
    kind: "ai_limit",
    title: "Limite mensal de IA atingido",
    body: `Gasto do mês: ${formatUsd(spent)} de ${formatUsd(limit)}. Tarefas pagas ficam paradas até você aumentar o limite ou o mês virar; provedores em plano gratuito continuam funcionando.`,
    link: "/configuracoes/provedores-ia",
    dedupeKey: `limite-ia:${new Date().toISOString().slice(0, 7)}`,
  });
}

export async function runStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
  const [settings, creds] = await Promise.all([getAiSettings(req.userId), loadAiCredentials(req.userId)]);
  const route = effectiveRoute(req.kind, settings, creds);
  if (!route.length) {
    throw new AiFailedError("Nenhum provedor de IA em uso com chave válida. Confira em Configurações › Provedores de IA.", [], "no_provider");
  }
  const jsonSchema = portableSchema(req.schema);
  const estInput = estimateTokens(req.system + req.prompt + JSON.stringify(jsonSchema));
  const attempts: Attempt[] = [];
  /** Espera pedida por cada falha passageira; vale a menor, porque basta um provedor voltar. */
  const waits: number[] = [];
  let budget: { spent: number; limit: number } | null = null;

  for (const [index, entry] of route.entries()) {
    const cred = creds.find((c) => c.provider === entry.provider);
    if (!cred) continue;
    const skip = (kind: Attempt["kind"], message: string) => attempts.push({ ...entry, kind, message });
    const quota = quotaWait(entry, cred);
    if (quota > 0) {
      skip("rate_limit", "cota esgotada por enquanto.");
      waits.push(quota);
      continue;
    }
    const free = isFreeUse(cred, entry.model);
    let maxOut = req.maxOutputTokens;
    const capacity = capacityOf(entry, cred, free);
    if (capacity) {
      const room = capacity.tokens - estInput - 300;
      if (room < MIN_OUTPUT_TOKENS) {
        skip("too_large", `o pedido, de cerca de ${estInput.toLocaleString("pt-BR")} tokens, ${capacity.limit}.`);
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
        skip("timeout", "sem tempo para mais uma tentativa nesta rodada.");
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
        skip("budget", `limite mensal de ${formatUsd(reservation.limitMicroUsd)} não comporta esta chamada (gasto: ${formatUsd(reservation.spentMicroUsd)})`);
        break;
      }
      const started = Date.now();
      // Com outro provedor na rota, o servidor da pessoa deixa tempo para ele, caso não termine.
      const own = entry.provider === "compatible";
      const spare = own && index < route.length - 1 ? 100_000 : 10_000;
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
          // No Groq e na Cloudflare gratuitos, cada token conta na cota: raciocínio curto.
          effort: free && (entry.provider === "groq" || entry.provider === "cloudflare") ? "low" : TASK_EFFORT[req.kind],
          timeoutMs: Math.min(own ? OWN_SERVER_MAX_MS : CALL_MAX_MS, Math.max(20_000, remaining - spare)),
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
        skip(err.kind, err.forPerson);
        logger.warn({ provider: entry.provider, model: entry.model, kind: err.kind, status: err.opts.status }, "falha em chamada de IA");
        if (err.kind === "auth") await markAiCredential(req.userId, entry.provider, "invalid_key", err.forPerson);
        else if (err.kind === "no_credit") await markAiCredential(req.userId, entry.provider, "no_credit", err.forPerson);
        else if (err.kind === "model_not_found" || err.opts.field) await markAiCredential(req.userId, entry.provider, "error", err.opts.explained ? err.message : err.message.slice(0, 200));
        if (err.kind === "invalid_output" && attempt === 0) continue;
        if (RETRIABLE.has(err.kind)) {
          const wait = Math.min(COOLDOWN_MAX_MS, err.opts.retryAfterMs ?? 0);
          waits.push(wait);
          if (err.kind === "rate_limit" && wait >= COOLDOWN_MIN_MS)
            await coolDownAiCredential(req.userId, entry.provider, new Date(Date.now() + wait), err.opts.wholeAccount ? null : entry.model);
        }
        break;
      }
    }
  }

  if (waits.length) throw new AiRetryLaterError(summarize(attempts), Math.min(...waits), attempts);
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
