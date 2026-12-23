import { USER_AGENT } from "@/modules/sources/http";
import { AiProviderError, type AdapterRequest, type ProviderAdapter } from "../types";
import { chatMessages, createChatAdapter, explained, perMillion, strictSchema, type ChatDialect, type ChatOptions } from "./chat";

/**
 * OpenAI, Groq e OpenRouter, com resposta estruturada em modo estrito. No OpenRouter, o pedido exige
 * provedores que não guardam nem treinam com os dados (`data_collection: "deny"`) e que aceitam todos os
 * parâmetros enviados.
 */

type CompatProvider = "openai" | "groq" | "openrouter";

/** Esforço de raciocínio, só onde o modelo aceita o parâmetro. */
function reasoning(provider: CompatProvider, { model, effort }: AdapterRequest): Record<string, unknown> {
  const accepted = provider === "openai" ? /^gpt-6/ : provider === "groq" ? /^openai\/gpt-oss/ : null;
  return accepted?.test(model) ? { reasoning_effort: effort } : {};
}

const DIALECTS: Record<CompatProvider, ChatDialect> = {
  openai: {
    name: "OpenAI",
    baseUrl: () => "https://api.openai.com/v1",
    body: (req) => ({ model: req.model, messages: chatMessages(req), response_format: strictSchema(req), ...reasoning("openai", req), max_completion_tokens: req.maxOutputTokens }),
    verify: async (call) => void (await call("/models", { timeoutMs: 20_000 })),
  },
  groq: {
    name: "Groq",
    baseUrl: () => "https://api.groq.com/openai/v1",
    body: (req) => ({ model: req.model, messages: chatMessages(req), response_format: strictSchema(req), ...reasoning("groq", req), max_completion_tokens: req.maxOutputTokens }),
    verify: async (call) => void (await call("/models", { timeoutMs: 20_000 })),
  },
  openrouter: {
    name: "OpenRouter",
    baseUrl: () => "https://openrouter.ai/api/v1",
    reportsCost: true,
    body: (req) => ({
      model: req.model,
      messages: chatMessages(req),
      response_format: strictSchema(req),
      max_tokens: req.maxOutputTokens,
      provider: { data_collection: "deny", require_parameters: true },
    }),
    mapError: (f) =>
      f.status === 404 && /data policy|endpoints found/i.test(f.message)
        ? explained(f, "model_not_found", "Nenhum provedor deste modelo no OpenRouter atende à exigência de não guardar nem usar os dados para treino.")
        : null,
    // A lista de modelos é pública; quem confere a chave é /key.
    verify: async (call) => void (await call("/key", { timeoutMs: 20_000 })),
  },
};

export function createCompatAdapter(provider: CompatProvider, opts: ChatOptions = {}): ProviderAdapter {
  const dialect = DIALECTS[provider];
  return createChatAdapter(opts.baseURL ? { ...dialect, baseUrl: () => opts.baseURL! } : dialect, opts);
}

/** Um modelo da lista ao vivo de um provedor. */
export interface ListedModel {
  id: string;
  name: string;
  /** US$ por milhão de tokens; null = preço variável ou desconhecido. */
  price: { input: number; output: number } | null;
  structured: boolean;
  free: boolean;
}

/** Lista pública de modelos do OpenRouter (sem chave), com preço e suporte a resposta estruturada. */
export async function listOpenRouterModels(opts: ChatOptions = {}): Promise<ListedModel[]> {
  const base = (opts.baseURL ?? DIALECTS.openrouter.baseUrl({})).replace(/\/+$/, "");
  const res = await (opts.fetch ?? fetch)(`${base}/models`, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new AiProviderError("unavailable", `O OpenRouter não enviou a lista de modelos (HTTP ${res.status}).`);
  const json = (await res.json()) as { data?: { id?: string; name?: string; pricing?: { prompt?: string; completion?: string }; supported_parameters?: string[] }[] };
  return (json.data ?? [])
    .filter((m): m is { id: string; name?: string; pricing?: { prompt?: string; completion?: string }; supported_parameters?: string[] } => typeof m.id === "string")
    .map((m) => {
      const input = perMillion(m.pricing?.prompt);
      const output = perMillion(m.pricing?.completion);
      // Preço negativo é "variável" no OpenRouter.
      const known = input >= 0 && output >= 0;
      const params = m.supported_parameters ?? [];
      return {
        id: m.id,
        name: m.name ?? m.id,
        price: known ? { input, output } : null,
        structured: params.includes("structured_outputs"),
        free: known && input === 0 && output === 0,
      };
    });
}
