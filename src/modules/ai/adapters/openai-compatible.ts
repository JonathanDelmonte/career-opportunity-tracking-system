import { USER_AGENT } from "@/modules/sources/http";
import type { AiProvider } from "../catalog";
import { AiProviderError, type AdapterRequest, type AdapterResponse, type AiErrorKind, type ProviderAdapter, type ProviderSettings } from "../types";

/**
 * OpenAI, Groq e OpenRouter pela API de Chat Completions (o formato que os três aceitam), com
 * resposta estruturada em modo estrito (`response_format: json_schema`). No OpenRouter, o pedido
 * exige provedores que não guardam nem treinam com os dados (`data_collection: "deny"`) e que
 * aceitam todos os parâmetros enviados.
 */

type CompatProvider = Exclude<AiProvider, "anthropic">;

export const DEFAULT_BASE_URLS: Record<CompatProvider, string> = {
  openai: "https://api.openai.com/v1",
  groq: "https://api.groq.com/openai/v1",
  openrouter: "https://openrouter.ai/api/v1",
};

const NAMES: Record<CompatProvider, string> = { openai: "OpenAI", groq: "Groq", openrouter: "OpenRouter" };

export interface CompatAdapterOptions {
  baseURL?: string;
  /** Só para testes. */
  fetch?: typeof fetch;
}

interface ErrorBody {
  error?: { message?: string; code?: string | number; type?: string; metadata?: unknown } | string;
  message?: string;
}

function errorInfo(body: unknown): { message: string; code: string } {
  const b = (body ?? {}) as ErrorBody;
  if (typeof b.error === "string") return { message: b.error, code: "" };
  return { message: String(b.error?.message ?? b.message ?? ""), code: String(b.error?.code ?? b.error?.type ?? "") };
}

function retryAfter(res: Response): number | undefined {
  const v = res.headers.get("retry-after");
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) ? Math.max(0, s * 1000) : undefined;
}

export function mapCompatError(provider: CompatProvider, status: number, body: unknown, retryAfterMs?: number): AiProviderError {
  const { message, code } = errorInfo(body);
  const detail = (message || `HTTP ${status}`).slice(0, 300);
  const opts = { status, retryAfterMs };
  const make = (kind: AiErrorKind, text = detail) => new AiProviderError(kind, text, opts);
  if (status === 401) return make("auth");
  if (status === 402) return make("no_credit");
  if (status === 403) return /moderation|flagged/i.test(detail) ? make("refusal") : make("auth");
  if (status === 404) {
    if (provider === "openrouter" && /data policy|endpoints found/i.test(detail))
      return make("model_not_found", "Nenhum provedor deste modelo no OpenRouter atende à exigência de não guardar nem usar os dados para treino.");
    return make("model_not_found");
  }
  if (status === 413) return make("too_large");
  if (status === 429) return code === "insufficient_quota" ? make("no_credit") : make("rate_limit");
  if (status === 408 || status >= 500) return make("unavailable");
  if (code === "context_length_exceeded" || /context length|too large|maximum context/i.test(detail)) return make("too_large");
  if (code === "json_validate_failed") return make("invalid_output");
  return make("bad_request");
}

/** Esforço de raciocínio, só onde o modelo aceita o parâmetro. */
function reasoningParams(provider: CompatProvider, model: string, effort: AdapterRequest["effort"]): Record<string, unknown> {
  if (provider === "openai" && /^gpt-6/.test(model)) return { reasoning_effort: effort };
  if (provider === "groq" && model.startsWith("openai/gpt-oss")) return { reasoning_effort: effort };
  return {};
}

export function buildCompatBody(provider: CompatProvider, req: AdapterRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: req.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.prompt },
    ],
    response_format: { type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema } },
    ...reasoningParams(provider, req.model, req.effort),
  };
  if (provider === "openrouter") {
    body.max_tokens = req.maxOutputTokens;
    body.provider = { data_collection: "deny", require_parameters: true };
  } else {
    body.max_completion_tokens = req.maxOutputTokens;
  }
  return body;
}

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string | null; message?: { content?: string | null; refusal?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number | string | null };
  error?: unknown;
}

export function createCompatAdapter(provider: CompatProvider, opts: CompatAdapterOptions = {}): ProviderAdapter {
  const base = (opts.baseURL ?? DEFAULT_BASE_URLS[provider]).replace(/\/+$/, "");
  const doFetch = opts.fetch ?? fetch;
  const name = NAMES[provider];

  async function call(path: string, apiKey: string, init: { method: string; body?: unknown; timeoutMs: number }): Promise<{ res: Response; json: unknown }> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(init.timeoutMs),
        redirect: "error",
      });
    } catch (err) {
      const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      throw new AiProviderError(timeout ? "timeout" : "unavailable", timeout ? `${name} demorou demais para responder.` : `Não foi possível conectar a ${name}.`);
    }
    const text = await res.text().catch(() => "");
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { error: { message: text.slice(0, 200) } };
    }
    if (!res.ok) throw mapCompatError(provider, res.status, json, retryAfter(res));
    return { res, json };
  }

  return {
    async complete(req: AdapterRequest): Promise<AdapterResponse> {
      const { json } = await call("/chat/completions", req.apiKey, { method: "POST", body: buildCompatBody(provider, req), timeoutMs: req.timeoutMs });
      const data = (json ?? {}) as ChatResponse;
      // O OpenRouter pode responder 200 com um erro no corpo.
      if (data.error) {
        const { code } = errorInfo(data);
        const status = Number(code) || 502;
        throw mapCompatError(provider, status, data);
      }
      const choice = data.choices?.[0];
      const inputTokens = data.usage?.prompt_tokens ?? 0;
      const outputTokens = data.usage?.completion_tokens ?? 0;
      const servedModels = [data.model || req.model];
      const usage = { inputTokens, outputTokens, servedModels };
      if (!choice) throw new AiProviderError("invalid_output", `${name} respondeu sem conteúdo.`, { usage });
      if (choice.message?.refusal) throw new AiProviderError("refusal", choice.message.refusal.slice(0, 300), { usage });
      if (choice.finish_reason === "content_filter") throw new AiProviderError("refusal", "Resposta bloqueada pelo filtro de conteúdo do provedor.", { usage });
      if (choice.finish_reason === "length") throw new AiProviderError("invalid_output", "A resposta foi cortada no limite de tamanho.", { usage });
      const cost = data.usage?.cost;
      const reported = cost === undefined || cost === null || cost === "" ? null : Number(cost);
      return {
        text: choice.message?.content ?? "",
        inputTokens,
        outputTokens,
        reportedCostMicroUsd: reported !== null && Number.isFinite(reported) ? Math.round(reported * 1_000_000) : null,
        servedModels,
        iterations: [],
      };
    },

    async verifyKey(apiKey: string, _settings: ProviderSettings): Promise<void> {
      // OpenRouter: a lista de modelos é pública; quem confere a chave é /key.
      await call(provider === "openrouter" ? "/key" : "/models", apiKey, { method: "GET", timeoutMs: 20_000 });
    },
  };
}

export interface OpenRouterModel {
  id: string;
  name: string;
  /** US$ por milhão de tokens; null = preço variável. */
  price: { input: number; output: number } | null;
  structured: boolean;
  free: boolean;
}

/** Lista pública de modelos do OpenRouter (sem chave), com preço e suporte a resposta estruturada. */
export async function listOpenRouterModels(opts: CompatAdapterOptions = {}): Promise<OpenRouterModel[]> {
  const base = (opts.baseURL ?? DEFAULT_BASE_URLS.openrouter).replace(/\/+$/, "");
  const res = await (opts.fetch ?? fetch)(`${base}/models`, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new AiProviderError("unavailable", `O OpenRouter não enviou a lista de modelos (HTTP ${res.status}).`);
  const json = (await res.json()) as { data?: { id?: string; name?: string; pricing?: { prompt?: string; completion?: string }; supported_parameters?: string[] }[] };
  return (json.data ?? [])
    .filter((m): m is { id: string; name?: string; pricing?: { prompt?: string; completion?: string }; supported_parameters?: string[] } => typeof m.id === "string")
    .map((m) => {
      const pi = Number(m.pricing?.prompt);
      const po = Number(m.pricing?.completion);
      const known = Number.isFinite(pi) && Number.isFinite(po) && pi >= 0 && po >= 0;
      const params = m.supported_parameters ?? [];
      return {
        id: m.id,
        name: m.name ?? m.id,
        price: known ? { input: pi * 1_000_000, output: po * 1_000_000 } : null,
        structured: params.includes("structured_outputs"),
        free: known && pi === 0 && po === 0,
      };
    });
}
