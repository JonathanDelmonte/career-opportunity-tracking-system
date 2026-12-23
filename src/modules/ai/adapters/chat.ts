import { SafeFetchError } from "@/lib/safe-fetch";
import { USER_AGENT } from "@/modules/sources/http";
import { AiProviderError, type AdapterRequest, type AdapterResponse, type AiErrorKind, type AiErrorOptions, type KeyCheck, type ProviderAdapter, type ProviderSettings } from "../types";

/**
 * Chat Completions: o formato da OpenAI, que os outros provedores e os servidores de modelos locais também
 * falam. O que muda de um para outro (endereço, corpo do pedido, erros e conferência da chave) fica no
 * "dialeto" de cada um; enviar, ler a resposta e contar os tokens é igual para todos.
 */

export interface ChatOptions {
  /** Endereço alternativo da API (testes e desenvolvimento). */
  baseURL?: string;
  fetch?: typeof fetch;
}

/** Uma resposta de erro, já com a mensagem e o código onde quer que o provedor os tenha posto. */
export interface ChatFailure {
  status: number;
  message: string;
  code: string;
  retryAfterMs?: number;
}

/** Chamada à API do provedor: caminho a partir do endereço dele ou um endereço completo no mesmo servidor. */
export type ChatCall = (path: string, init: { method?: "GET" | "POST"; body?: unknown; timeoutMs: number }) => Promise<unknown>;

export interface ChatDialect {
  name: string;
  baseUrl(settings: ProviderSettings): string;
  /** Caminho da conversa a partir do endereço (padrão: /chat/completions). */
  chatPath?: string;
  body(req: AdapterRequest): Record<string, unknown>;
  /** Erros que só este provedor tem; null = o tratamento comum. */
  mapError?(failure: ChatFailure): AiProviderError | null;
  verify(call: ChatCall, settings: ProviderSettings): Promise<KeyCheck | void>;
  /** A resposta traz o custo em dólares (`usage.cost`). */
  reportsCost?: boolean;
  /** Mensagem para a pessoa quando nada responde no endereço. */
  offline?: string;
}

interface ErrorBody {
  error?: { message?: string; code?: string | number; type?: string } | string | null;
  /** Formato da Cloudflare. */
  errors?: { message?: string; code?: string | number }[] | null;
  message?: string;
}

/** `Retry-After` em segundos ou como data. */
export function retryAfterMs(headers: Headers | undefined): number | undefined {
  const value = headers?.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

export function failureOf(status: number, body: unknown, retry?: number): ChatFailure {
  const b = (body && typeof body === "object" ? body : {}) as ErrorBody;
  const detail = (typeof b.error === "object" && b.error) || b.errors?.[0] || {};
  const message = typeof b.error === "string" ? b.error : detail.message ?? b.message;
  const code = detail.code ?? ("type" in detail ? detail.type : undefined);
  return { status, message: String(message || `HTTP ${status}`).slice(0, 300), code: String(code ?? ""), retryAfterMs: retry };
}

/** Erro com a mensagem já escrita para a pessoa. */
export function explained(failure: ChatFailure, kind: AiErrorKind, message: string, more: AiErrorOptions = {}): AiProviderError {
  return new AiProviderError(kind, message, { status: failure.status, retryAfterMs: failure.retryAfterMs, explained: true, ...more });
}

/** O que cada código HTTP quer dizer em todos os provedores deste formato. */
export function mapChatError(failure: ChatFailure): AiProviderError {
  const { status, message, code } = failure;
  const make = (kind: AiErrorKind) => new AiProviderError(kind, message, { status, retryAfterMs: failure.retryAfterMs });
  if (status === 401) return make("auth");
  if (status === 402) return make("no_credit");
  if (status === 403) return make(/moderation|flagged/i.test(message) ? "refusal" : "auth");
  if (status === 404) return make("model_not_found");
  if (status === 413) return make("too_large");
  if (status === 429) return make(code === "insufficient_quota" ? "no_credit" : "rate_limit");
  if (status === 408 || status >= 500) return make("unavailable");
  if (code === "context_length_exceeded" || /context length|too large|maximum context/i.test(message)) return make("too_large");
  if (code === "json_validate_failed") return make("invalid_output");
  return make("bad_request");
}

/** Mensagens do pedido. Onde o provedor não garante o formato, o esquema também vai escrito nas regras. */
export function chatMessages(req: AdapterRequest, withSchema = false) {
  const format = withSchema ? `\n\nResponda só com um JSON válido, sem nenhum texto antes ou depois, neste esquema:\n${JSON.stringify(req.jsonSchema)}` : "";
  return [
    { role: "system", content: req.system + format },
    { role: "user", content: req.prompt },
  ];
}

/** Preço por token, publicado como texto ("0.0000001"), em US$ por milhão. NaN = sem preço. */
export const perMillion = (v: string | undefined) => (v === undefined || v === "" ? NaN : Math.round(Number(v) * 1e12) / 1e6);

/** Resposta estruturada em modo estrito, no formato da OpenAI. */
export const strictSchema = (req: AdapterRequest) => ({ type: "json_schema", json_schema: { name: req.schemaName, strict: true, schema: req.jsonSchema } });

interface ChatResponse {
  model?: string;
  choices?: { finish_reason?: string | null; message?: { content?: string | null; refusal?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number | string | null };
  error?: { code?: string | number } | string | null;
}

function readChat(json: unknown, dialect: ChatDialect, model: string): AdapterResponse {
  const data = (json ?? {}) as ChatResponse;
  const choice = data.choices?.[0];
  const inputTokens = data.usage?.prompt_tokens ?? 0;
  const outputTokens = data.usage?.completion_tokens ?? 0;
  const servedModels = [data.model || model];
  const stop = (kind: AiErrorKind, message: string) => new AiProviderError(kind, message, { usage: { inputTokens, outputTokens, servedModels } });
  if (!choice) throw stop("invalid_output", `${dialect.name} respondeu sem conteúdo.`);
  if (choice.message?.refusal) throw stop("refusal", choice.message.refusal.slice(0, 300));
  if (choice.finish_reason === "content_filter") throw stop("refusal", "Resposta bloqueada pelo filtro de conteúdo do provedor.");
  if (choice.finish_reason === "length") throw stop("invalid_output", "A resposta foi cortada no limite de tamanho.");
  const cost = dialect.reportsCost ? parseFloat(String(data.usage?.cost ?? "")) : NaN;
  return {
    text: choice.message?.content ?? "",
    inputTokens,
    outputTokens,
    reportedCostMicroUsd: Number.isFinite(cost) ? Math.round(cost * 1_000_000) : null,
    servedModels,
    iterations: [],
  };
}

export function createChatAdapter(dialect: ChatDialect, opts: ChatOptions = {}): ProviderAdapter {
  const doFetch = opts.fetch ?? fetch;
  const failed = (failure: ChatFailure) => dialect.mapError?.(failure) ?? mapChatError(failure);

  const caller = (apiKey: string, settings: ProviderSettings): ChatCall => {
    const base = dialect.baseUrl(settings).replace(/\/+$/, "");
    return async (path, init) => {
      let res: Response;
      let text: string;
      try {
        res = await doFetch(/^https?:/.test(path) ? path : `${base}${path}`, {
          method: init.method ?? "GET",
          headers: {
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
            Accept: "application/json",
            "User-Agent": USER_AGENT,
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          signal: AbortSignal.timeout(init.timeoutMs),
          redirect: "error",
        });
        text = await res.text();
      } catch (err) {
        if (err instanceof SafeFetchError) throw new AiProviderError("bad_request", err.message, { explained: true, field: "baseUrl" });
        const late = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
        if (late) throw new AiProviderError("timeout", `${dialect.name} demorou demais para responder.`);
        throw new AiProviderError("unavailable", dialect.offline ?? `Não foi possível conectar (${dialect.name}).`, { explained: Boolean(dialect.offline) });
      }
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = { error: { message: text.slice(0, 200) } };
      }
      if (!res.ok) throw failed(failureOf(res.status, json, retryAfterMs(res.headers)));
      return json;
    };
  };

  return {
    async complete(req) {
      const json = await caller(req.apiKey, req.settings)(dialect.chatPath ?? "/chat/completions", { method: "POST", body: dialect.body(req), timeoutMs: req.timeoutMs });
      // O OpenRouter pode responder 200 com um erro no corpo.
      if (json && typeof json === "object" && "error" in json && json.error) {
        const failure = failureOf(502, json);
        throw failed({ ...failure, status: Number(failure.code) || 502 });
      }
      return readChat(json, dialect, req.model);
    },
    async verifyKey(apiKey, settings) {
      return (await dialect.verify(caller(apiKey, settings), settings)) ?? {};
    },
  };
}
