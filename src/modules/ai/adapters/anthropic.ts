import Anthropic from "@anthropic-ai/sdk";
import { supportsRefusalFallback } from "../catalog";
import { AiProviderError, type AdapterRequest, type AdapterResponse, type AiErrorKind, type ProviderAdapter, type UsageIteration } from "../types";
import { retryAfterMs } from "./chat";

/**
 * Anthropic pelo SDK oficial. Resposta estruturada com `output_config.format` (esquema JSON) e
 * esforço por tarefa em `output_config.effort`. Nos modelos que aceitam, liga a alternativa
 * automática do servidor para recusas (`fallbacks: "default"`), e o custo vem de cada tentativa
 * em `usage.iterations`, porque o uso do topo cobre só a última.
 */

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export interface AnthropicAdapterOptions {
  baseURL?: string;
  /** Só para testes: substitui o fetch do SDK (nenhuma chamada real). */
  fetch?: typeof fetch;
}

/** Paradas em que a resposta não pode ser usada, mesmo com HTTP 200 (e cobrada). */
const UNUSABLE: Record<string, [AiErrorKind, string]> = {
  max_tokens: ["invalid_output", "A resposta foi cortada no limite de tamanho."],
  schema_enforcement_failed: ["invalid_output", "A resposta não seguiu o formato pedido."],
  model_context_window_exceeded: ["too_large", "O pedido não cabe no contexto do modelo."],
};

export function mapAnthropicError(err: unknown): AiProviderError {
  if (err instanceof AiProviderError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new AiProviderError("timeout", "A Anthropic demorou demais para responder.");
  if (err instanceof Anthropic.APIConnectionError) return new AiProviderError("unavailable", "Não foi possível conectar à Anthropic.");
  if (err instanceof Anthropic.APIError) {
    const status = err.status ?? 0;
    const detail = (err.apiMessage ?? err.message ?? "").slice(0, 300);
    const opts = { status, retryAfterMs: retryAfterMs(err.headers) };
    switch (err.type) {
      case "authentication_error":
      case "permission_error":
        return new AiProviderError("auth", detail || "Chave recusada.", opts);
      case "billing_error":
        return new AiProviderError("no_credit", detail || "Sem créditos.", opts);
      case "not_found_error":
        return new AiProviderError("model_not_found", detail || "Modelo não encontrado.", opts);
      case "rate_limit_error":
        return new AiProviderError("rate_limit", detail || "Limite de uso atingido.", opts);
      case "timeout_error":
        return new AiProviderError("timeout", detail || "Tempo esgotado.", opts);
      case "api_error":
      case "overloaded_error":
        return new AiProviderError("unavailable", detail || "Serviço instável.", opts);
      default:
        break;
    }
    if (status === 401 || status === 403) return new AiProviderError("auth", detail, opts);
    if (status === 402) return new AiProviderError("no_credit", detail, opts);
    if (status === 404) return new AiProviderError("model_not_found", detail, opts);
    if (status === 413) return new AiProviderError("too_large", detail, opts);
    if (status === 429) return new AiProviderError("rate_limit", detail, opts);
    if (status >= 500) return new AiProviderError("unavailable", detail, opts);
    if (/credit balance/i.test(detail)) return new AiProviderError("no_credit", detail, opts);
    if (/too long|too large|context/i.test(detail)) return new AiProviderError("too_large", detail, opts);
    return new AiProviderError("bad_request", detail || "Pedido recusado.", opts);
  }
  return new AiProviderError("unavailable", err instanceof Error ? err.message.slice(0, 200) : "Falha desconhecida.");
}

interface IterationLike {
  type?: string;
  model?: string;
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Consumo por tentativa (inclui a recusada, que também é cobrada, e a da alternativa). */
export function anthropicIterations(message: { model: string; usage: object }): UsageIteration[] {
  const usage = message.usage as IterationLike & { iterations?: IterationLike[] | null };
  const list = (usage.iterations ?? []).filter((it) => it.type === "message" || it.type === "fallback_message");
  if (list.length) {
    return list.map((it) => ({
      model: it.model || message.model,
      inputTokens: it.input_tokens ?? 0,
      outputTokens: it.output_tokens ?? 0,
      cacheWriteTokens: it.cache_creation_input_tokens ?? 0,
      cacheReadTokens: it.cache_read_input_tokens ?? 0,
    }));
  }
  return [
    {
      model: message.model,
      inputTokens: usage.input_tokens ?? 0,
      outputTokens: usage.output_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    },
  ];
}

export function createAnthropicAdapter(opts: AnthropicAdapterOptions = {}): ProviderAdapter {
  const client = (apiKey: string, timeoutMs: number) =>
    new Anthropic({
      apiKey,
      baseURL: opts.baseURL,
      // Uma nova tentativa no próprio SDK; depois disso, a rota passa para o próximo provedor.
      maxRetries: 1,
      timeout: timeoutMs,
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
    });

  return {
    async complete(req: AdapterRequest): Promise<AdapterResponse> {
      const fallback = supportsRefusalFallback(req.model);
      let message;
      try {
        message = await client(req.apiKey, req.timeoutMs).beta.messages.create({
          model: req.model,
          max_tokens: req.maxOutputTokens,
          system: req.system,
          messages: [{ role: "user", content: req.prompt }],
          output_config: { effort: req.effort, format: { type: "json_schema", schema: req.jsonSchema } },
          ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
        });
      } catch (err) {
        throw mapAnthropicError(err);
      }
      const iterations = anthropicIterations(message);
      const servedModels = [...new Set(iterations.map((i) => i.model))];
      const inputTokens = iterations.reduce((n, i) => n + i.inputTokens + i.cacheWriteTokens + i.cacheReadTokens, 0);
      const outputTokens = iterations.reduce((n, i) => n + i.outputTokens, 0);
      const usage = { inputTokens, outputTokens, servedModels };
      if (message.stop_reason === "refusal") {
        const category = message.stop_details?.type === "refusal" ? message.stop_details.category : null;
        throw new AiProviderError("refusal", category ? `Recusa do modelo (categoria: ${category}).` : "Recusa do modelo.", { usage });
      }
      const unusable = UNUSABLE[message.stop_reason ?? ""];
      if (unusable) throw new AiProviderError(...unusable, { usage });
      const text = message.content
        .filter((b): b is Extract<typeof b, { type: "text" }> => b.type === "text")
        .map((b) => b.text)
        .join("");
      return { text, inputTokens, outputTokens, reportedCostMicroUsd: null, servedModels, iterations };
    },

    async verifyKey(apiKey: string): Promise<void> {
      try {
        await client(apiKey, 20_000).models.list({ limit: 1 });
      } catch (err) {
        throw mapAnthropicError(err);
      }
    },
  };
}
