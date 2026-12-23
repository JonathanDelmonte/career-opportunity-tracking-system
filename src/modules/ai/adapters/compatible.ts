import { z } from "zod";
import { SafeFetchError, checkServerUrl } from "@/lib/safe-fetch";
import { parseStructured, portableSchema } from "../schema";
import { AiProviderError, type AdapterRequest, type AnswerFormat, type KeyCheck, type ProviderAdapter, type ProviderSettings } from "../types";
import { chatMessages, createChatAdapter, explained, strictSchema, type ChatCall, type ChatDialect, type ChatOptions } from "./chat";

/**
 * Modelo local ou outro servidor com a API no formato da OpenAI (Ollama, LM Studio, llama.cpp, vLLM). O
 * endereço é da pessoa, e cada servidor aceita uma parte do formato: por isso a conferência faz um pedido
 * curto de verdade, descobre como pedir JSON e, no Ollama e no LM Studio, com quanto contexto o modelo está
 * carregado.
 */

/** Abaixo disso, análises e currículos podem não caber. */
export const COMFORTABLE_CONTEXT = 16_000;
/** Conferência inteira: a primeira resposta pode esperar o modelo ser carregado na memória. */
const CHECK_MS = 150_000;

const tokens = (n: number) => n.toLocaleString("pt-BR");

/** "localhost:11434" → "http://localhost:11434/v1". Lança SafeFetchError se o endereço não puder ser usado. */
export function serverAddress(raw: string, trusted: readonly string[]): string {
  const typed = raw.trim();
  const bare = typed.replace(/^https?:\/\//i, "").split(/[/?#]/)[0]!.toLowerCase();
  const url = checkServerUrl(/^[a-z]+:\/\//i.test(typed) ? typed : `${trusted.includes(bare) ? "http" : "https"}://${typed}`, trusted);
  if (url.search || url.hash) throw new SafeFetchError("Informe o endereço sem “?” nem “#”.", "invalid_url");
  const path = url.pathname.replace(/\/+$/, "").replace(/\/(chat\/completions|completions|models)$/, "");
  return `${url.origin}${path || "/v1"}`;
}

function answerFormat(req: AdapterRequest, format: AnswerFormat): Record<string, unknown> {
  if (format === "schema") return { response_format: strictSchema(req) };
  return format === "object" ? { response_format: { type: "json_object" } } : {};
}

const chatBody = (req: AdapterRequest, format: AnswerFormat) => ({
  model: req.model,
  messages: chatMessages(req, true),
  // Temperatura baixa: modelos menores saem menos do formato.
  temperature: 0.2,
  max_tokens: req.maxOutputTokens,
  stream: false,
  ...answerFormat(req, format),
});

/** Modelos que o servidor diz ter; null = ele não publica a lista. */
async function serverModels(call: ChatCall): Promise<string[] | null> {
  try {
    const json = (await call("/models", { timeoutMs: 20_000 })) as { data?: { id?: unknown }[] } | null;
    return Array.isArray(json?.data) ? json.data.flatMap((m) => (typeof m.id === "string" && m.id ? [m.id] : [])) : null;
  } catch (err) {
    if (err instanceof AiProviderError && (err.kind === "model_not_found" || err.opts.status === 405)) return null;
    throw err;
  }
}

/** No Ollama, "llama3.2" e "llama3.2:latest" são o mesmo modelo. */
const sameModel = (listed: unknown, model: string) => listed === model || listed === `${model}:latest`;

/** Contexto com que o modelo está carregado, pela API própria do Ollama ou do LM Studio. */
async function loadedContext(call: ChatCall, base: string, model: string): Promise<number | undefined> {
  const root = base.replace(/\/v1$/, "");
  const read = (path: string) => call(`${root}${path}`, { timeoutMs: 5_000 }).catch(() => null) as Promise<{ models?: Record<string, unknown>[] } | null>;
  const found = (value: unknown) => (typeof value === "number" && value > 0 ? value : undefined);
  const ollama = (await read("/api/ps"))?.models?.find?.((m) => sameModel(m.name, model) || sameModel(m.model, model));
  if (ollama) return found(ollama.context_length);
  const listed = (await read("/api/v1/models"))?.models;
  if (!Array.isArray(listed)) return undefined;
  for (const m of listed) {
    const loaded = (Array.isArray(m.loaded_instances) ? m.loaded_instances : []) as { id?: string; config?: { context_length?: number } }[];
    const instance = loaded.find((i) => i.id === model) ?? (m.key === model ? loaded[0] : undefined);
    if (instance) return found(instance.config?.context_length);
  }
  return undefined;
}

const PROBE = z.object({ capital: z.string() });

/** Descobre, com um pedido curto, como este servidor devolve JSON: pelo esquema, por json_object ou só pelo texto. */
async function findFormat(call: ChatCall, model: string, deadline: number): Promise<{ format: AnswerFormat; ms: number }> {
  const req: AdapterRequest = {
    provider: "compatible",
    model,
    apiKey: "",
    settings: {},
    system: "Responda à pergunta com uma palavra.",
    prompt: "Qual é a capital do Brasil?",
    schemaName: "teste",
    jsonSchema: portableSchema(PROBE),
    maxOutputTokens: 1_500,
    effort: "low",
    timeoutMs: CHECK_MS,
  };
  let last: AiProviderError | null = null;
  for (const format of ["schema", "object", "text"] as const) {
    const started = Date.now();
    if (deadline - started < 5_000) break;
    try {
      const json = (await call("/chat/completions", { method: "POST", body: chatBody(req, format), timeoutMs: deadline - started })) as { choices?: { message?: { content?: string | null } }[] };
      parseStructured(json?.choices?.[0]?.message?.content ?? "", PROBE);
      return { format, ms: Date.now() - started };
    } catch (err) {
      // Formato recusado ou resposta sem JSON: tenta o jeito seguinte. O resto é problema do servidor.
      if (!(err instanceof AiProviderError) || (err.kind !== "bad_request" && err.kind !== "invalid_output" && err.opts.status !== 500)) throw err;
      last = err;
    }
  }
  const answer = last && last.kind !== "invalid_output" ? ` O servidor disse: “${last.message}”` : " Tente um modelo maior ou um que aceite resposta estruturada.";
  throw new AiProviderError("invalid_output", `O servidor respondeu, mas o modelo não devolveu o JSON que o Farol precisa.${answer}`, { explained: true, field: "model" });
}

async function verify(call: ChatCall, settings: ProviderSettings): Promise<KeyCheck> {
  const { model = "", baseUrl = "" } = settings;
  const deadline = Date.now() + CHECK_MS;
  const listed = await serverModels(call);
  if (listed && !listed.some((id) => sameModel(id, model))) {
    const names = listed.length ? `Ele oferece: ${listed.slice(0, 8).join(", ")}${listed.length > 8 ? "…" : ""}.` : "Ele não listou nenhum modelo instalado.";
    throw new AiProviderError("model_not_found", `O servidor respondeu, mas não tem o modelo “${model}”. ${names}`, { explained: true, field: "model" });
  }
  const { format, ms } = await findFormat(call, model, deadline);
  const contextTokens = (await loadedContext(call, baseUrl, model)) ?? settings.contextTokens;
  const notes = [`O modelo respondeu em ${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s.`];
  if (contextTokens) notes.push(`Contexto carregado: ${tokens(contextTokens)} tokens.`);
  if (contextTokens && contextTokens < COMFORTABLE_CONTEXT)
    notes.push(`Análises e currículos costumam pedir ${tokens(COMFORTABLE_CONTEXT)}: no Ollama, aumente com OLLAMA_CONTEXT_LENGTH=${COMFORTABLE_CONTEXT}; no LM Studio, ao carregar o modelo.`);
  return { settings: { format, ...(contextTokens ? { contextTokens } : {}) }, note: notes.join(" ") };
}

const DIALECT: ChatDialect = {
  name: "O servidor",
  baseUrl: (settings) => settings.baseUrl ?? "",
  body: (req) => chatBody(req, req.settings.format ?? "schema"),
  mapError: (f) =>
    f.status === 404
      ? explained(f, "model_not_found", "O servidor não encontrou o modelo ou o endereço. Confira se o modelo está instalado e se o endereço termina em /v1.")
      : f.status === 401 || f.status === 403
        ? explained(f, "auth", "O servidor recusou a chave.")
        : null,
  verify,
  offline: "Nada respondeu no endereço do seu servidor. Confira se ele está ligado e se o Farol consegue alcançá-lo.",
};

export function createCompatibleAdapter(opts: ChatOptions = {}): ProviderAdapter {
  return createChatAdapter(DIALECT, opts);
}

/** Modelos do servidor da pessoa, para ela escolher na tela. */
export async function listServerModels(baseUrl: string, apiKey: string, opts: ChatOptions = {}): Promise<string[]> {
  let models: string[] | null = [];
  const adapter = createChatAdapter({ ...DIALECT, verify: async (call) => void (models = await serverModels(call)) }, opts);
  await adapter.verifyKey(apiKey, { baseUrl });
  return models ?? [];
}
