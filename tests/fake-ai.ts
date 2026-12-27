import http from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Provedores de IA de mentira para os testes, com o formato de pedido, resposta e erro que a documentação de
 * cada um mostra. Nenhuma chave é real e nada sai da máquina.
 */

type Json = Record<string, unknown>;
type Name = "groq" | "openrouter" | "cloudflare" | "vercel" | "server";

export const FAKE_ACCOUNT = "0123456789abcdef0123456789abcdef";
export const FAKE_KEYS = {
  groq: `gsk_${"t".repeat(40)}`,
  openrouter: `sk-or-v1-${"o".repeat(40)}`,
  cloudflare: `cf_token_${"c".repeat(31)}`,
  vercel: `vck_${"v".repeat(40)}`,
};

/** Caminho de cada API de mentira, para pôr em AI_*_BASE_URL. O servidor da pessoa fica na raiz, como o Ollama. */
export const fakeAiEnv = (origin: string) => ({
  AI_GROQ_BASE_URL: `${origin}/groq/v1`,
  AI_OPENROUTER_BASE_URL: `${origin}/openrouter/v1`,
  AI_CLOUDFLARE_BASE_URL: `${origin}/cloudflare/v4`,
  AI_VERCEL_BASE_URL: `${origin}/vercel/v1`,
  AI_LOCAL_HOSTS: new URL(origin).host,
});

export interface FakeCall {
  provider: Name;
  method: string;
  path: string;
  auth: string | null;
  /** Como o Farol se identifica (User-Agent). */
  agent: string | null;
  body: Json | null;
}

/** O que o provedor faz no lugar de responder: cota do dia esgotada, fora do ar ou chave recusada. */
export type Trouble = "quota" | "down" | "denied";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** Um valor mínimo que cabe no esquema pedido. */
export function sampleOf(schema: Json): unknown {
  if (Array.isArray(schema.enum)) return schema.enum[0];
  if ("const" in schema) return schema.const;
  if (Array.isArray(schema.anyOf)) return sampleOf((schema.anyOf as Json[]).find((s) => s.type === "null") ?? (schema.anyOf[0] as Json));
  switch (schema.type) {
    case "object":
      return Object.fromEntries(Object.entries(schema.properties as Record<string, Json>).map(([k, v]) => [k, sampleOf(v)]));
    case "array":
      return [];
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return false;
    case "null":
      return null;
    default:
      return "texto de teste";
  }
}

const VERCEL_MODELS = [
  { id: "openai/gpt-oss-120b", name: "GPT OSS 120B", type: "language", tags: ["reasoning", "structured-output"], no_training: "all", pricing: { input: "0.0000001", output: "0.0000005" } },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", type: "language", tags: ["structured-output"], no_training: "all", pricing: { input: "0.00000075", output: "0.00000375" } },
  { id: "empresa/sem-esquema", name: "Sem esquema", type: "language", tags: [], no_training: "all", pricing: { input: "0.0000001", output: "0.0000001" } },
  { id: "empresa/treina", name: "Treina com o conteúdo", type: "language", tags: ["structured-output"], no_training: "none", pricing: { input: "0.0000001", output: "0.0000001" } },
];
const ROUTER_MODELS = [
  { id: "meta/modelo:free", name: "Modelo gratuito", pricing: { prompt: "0", completion: "0" }, supported_parameters: ["structured_outputs"] },
  { id: "meta/modelo", name: "Modelo pago", pricing: { prompt: "0.0000002", completion: "0.0000004" }, supported_parameters: ["structured_outputs"] },
  { id: "meta/antigo", name: "Modelo antigo", pricing: { prompt: "0.0000002", completion: "0.0000004" }, supported_parameters: [] },
];

export function fakeAi() {
  const state = {
    calls: [] as FakeCall[],
    trouble: {} as Partial<Record<Name, Trouble>>,
    /** Resposta própria para o esquema que tem este campo; sem ela, um valor mínimo que cabe no esquema. */
    answers: {} as Record<string, (prompt: string) => unknown>,
    /** O servidor da pessoa, no jeito do Ollama. */
    server: { models: ["qwen3:14b", "llama3.2:latest"], context: 32_768, formats: ["json_schema", "json_object"], key: "", loaded: "" },
  };

  /** O esquema vem no response_format (de três jeitos) ou escrito nas regras. */
  function schemaOf(body: Json): Json {
    const format = body.response_format as { json_schema?: Json & { schema?: Json } } | undefined;
    if (format?.json_schema) return format.json_schema.schema ?? format.json_schema;
    const rules = (body.messages as { content: string }[])[0]!.content;
    return JSON.parse(rules.slice(rules.indexOf("neste esquema:\n") + 15)) as Json;
  }

  function chat(body: Json, content?: string): Response {
    const schema = schemaOf(body);
    const prompt = (body.messages as { content: string }[]).at(-1)!.content;
    const own = Object.entries(state.answers).find(([field]) => field in (schema.properties as Json));
    const text = content ?? JSON.stringify(own ? own[1](prompt) : sampleOf(schema));
    return json(200, {
      id: "chatcmpl-teste",
      object: "chat.completion",
      model: body.model,
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: text } }],
      usage: { prompt_tokens: Math.ceil(JSON.stringify(body.messages).length / 4), completion_tokens: Math.ceil(text.length / 4) },
    });
  }

  function groq(path: string, call: FakeCall): Response {
    if (state.trouble.groq === "denied" || call.auth !== FAKE_KEYS.groq) return json(401, { error: { message: "Invalid API Key", type: "invalid_request_error", code: "invalid_api_key" } });
    if (path === "/models") return json(200, { object: "list", data: [{ id: "openai/gpt-oss-120b" }] });
    if (state.trouble.groq === "quota") return json(429, { error: { message: "Rate limit reached for requests per day (RPD)", type: "requests", code: "rate_limit_exceeded" } }, { "retry-after": "7200" });
    if (state.trouble.groq === "down") return json(503, { error: { message: "Service Unavailable" } });
    return chat(call.body!);
  }

  function openrouter(path: string, call: FakeCall): Response {
    if (path === "/models") return json(200, { data: ROUTER_MODELS });
    if (state.trouble.openrouter === "denied" || call.auth !== FAKE_KEYS.openrouter) return json(401, { error: { message: "No auth credentials found", code: 401 } });
    if (path === "/key") return json(200, { data: { label: "teste" } });
    if (state.trouble.openrouter) return json(429, { error: { message: "Rate limit exceeded: free-models-per-day", code: 429 } });
    return chat(call.body!);
  }

  function cloudflare(path: string, call: FakeCall): Response {
    const [, account, rest] = /^\/accounts\/([^/]*)\/ai(\/.*)$/.exec(path) ?? [];
    const refuse = (status: number, code: number, message: string) => json(status, { success: false, errors: [{ code, message }], result: null });
    if (account !== FAKE_ACCOUNT) return refuse(404, 7003, `Could not route to ${path}, perhaps your object identifier is invalid?`);
    if (state.trouble.cloudflare === "denied" || call.auth !== FAKE_KEYS.cloudflare) return refuse(401, 10000, "Authentication error");
    if (rest === "/models/search") return json(200, { success: true, errors: [], result: [{ name: "@cf/openai/gpt-oss-120b" }] });
    if (state.trouble.cloudflare === "quota") return refuse(429, 3036, "you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan");
    if (state.trouble.cloudflare === "down") return refuse(429, 3040, "No more data centers to forward the request to");
    return chat(call.body!);
  }

  function vercel(path: string, call: FakeCall): Response {
    if (path === "/models") return json(200, { object: "list", data: VERCEL_MODELS });
    const model = /^\/models\/(.+)\/endpoints$/.exec(path)?.[1];
    if (model)
      return json(200, {
        data: {
          id: model,
          endpoints: [
            { provider_name: "barato", has_no_training: true, pricing: { prompt: "0.0000001", completion: "0.0000005" } },
            { provider_name: "caro", has_no_training: true, pricing: { prompt: "0.00000035", completion: "0.00000075" } },
          ],
        },
      });
    if (state.trouble.vercel === "denied" || call.auth !== FAKE_KEYS.vercel) return json(401, { error: { message: "Invalid API key", type: "authentication_error" } });
    if (path === "/credits") return json(200, { balance: "4.72", total_used: "0.28" });
    if (state.trouble.vercel) return json(402, { error: { message: "Budget exceeded", type: "quota_for_entity_exceeded" } });
    const options = call.body?.providerOptions as { gateway?: Json } | undefined;
    if (options?.gateway?.disallowPromptTraining !== true) return json(400, { error: { message: "o pedido precisa recusar treino com o conteúdo" } });
    return chat(call.body!);
  }

  function server(path: string, call: FakeCall): Response | null {
    const s = state.server;
    if (path === "/api/ps") return json(200, { models: s.loaded ? [{ name: s.loaded, model: s.loaded, context_length: s.context }] : [] });
    if (!path.startsWith("/v1/")) return null;
    if (state.trouble.server === "denied" || (s.key && call.auth !== s.key)) return json(401, { error: "unauthorized" });
    if (path === "/v1/models") return json(200, { object: "list", data: s.models.map((id) => ({ id, object: "model" })) });
    if (path !== "/v1/chat/completions") return null;
    if (state.trouble.server) return json(500, { error: { message: "llama runner process has terminated" } });
    const model = String(call.body!.model);
    if (!s.models.includes(model) && !s.models.includes(`${model}:latest`)) return json(404, { error: { message: `model "${model}" not found` } });
    s.loaded = model;
    const format = (call.body!.response_format as { type?: string } | undefined)?.type;
    if (format && !s.formats.includes(format)) return json(400, { error: { message: `response_format ${format} is not supported` } });
    return chat(call.body!);
  }

  return Object.assign(state, {
    chats: (provider: Name) => state.calls.filter((c) => c.provider === provider && c.path.endsWith("/chat/completions")),
    /** Responde a um pedido; nulo quando o endereço não é de nenhum provedor. */
    answer(url: URL, init: { method?: string; headers: Headers; body?: string }): Response | null {
      const [, prefix, rest] = /^\/(groq|openrouter|vercel)\/v1(\/.*)$/.exec(url.pathname) ?? /^\/(cloudflare)\/v4(\/.*)$/.exec(url.pathname) ?? [];
      const provider = (prefix ?? "server") as Name;
      const path = rest ?? url.pathname;
      const call: FakeCall = {
        provider,
        method: init.method ?? "GET",
        path,
        auth: init.headers.get("authorization")?.replace(/^Bearer /, "") ?? null,
        agent: init.headers.get("user-agent"),
        body: init.body ? (JSON.parse(init.body) as Json) : null,
      };
      const out = { groq, openrouter, cloudflare, vercel, server }[provider](path, call);
      if (out) state.calls.push(call);
      return out;
    },
  });
}

export type FakeAi = ReturnType<typeof fakeAi>;

/** Os provedores num servidor de verdade, em 127.0.0.1. */
export async function startFakeAi(): Promise<{ ai: () => FakeAi; reset: () => FakeAi; origin: string; close: () => Promise<void> }> {
  let current = fakeAi();
  const listener = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += (chunk as Buffer).toString();
    const out = current.answer(new URL(req.url!, "http://127.0.0.1"), { method: req.method, headers: new Headers(req.headers as Record<string, string>), body: body || undefined }) ?? new Response("", { status: 404 });
    res.writeHead(out.status, Object.fromEntries(out.headers)).end(Buffer.from(await out.arrayBuffer()));
  });
  await new Promise<void>((ok) => listener.listen(0, "127.0.0.1", ok));
  return {
    ai: () => current,
    reset: () => (current = fakeAi()),
    origin: `http://127.0.0.1:${(listener.address() as AddressInfo).port}`,
    close: () => new Promise((ok) => (listener.closeAllConnections(), listener.close(() => ok()))),
  };
}
