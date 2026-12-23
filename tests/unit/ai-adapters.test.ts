import { describe, expect, it } from "vitest";
import { createAnthropicAdapter } from "@/modules/ai/adapters/anthropic";
import { createCompatAdapter, listOpenRouterModels } from "@/modules/ai/adapters/openai-compatible";
import { USER_AGENT } from "@/modules/sources/http";
import { AiProviderError, type AdapterRequest } from "@/modules/ai/types";

/** Nenhuma chamada real: cada teste responde no lugar do provedor. */
function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init: init ?? {} });
    return handler(url, init ?? {});
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const REQ: AdapterRequest = {
  provider: "groq",
  model: "openai/gpt-oss-120b",
  apiKey: "gsk_teste",
  settings: {},
  system: "regras",
  prompt: "pedido",
  schemaName: "resposta",
  jsonSchema: { type: "object", properties: {}, required: [], additionalProperties: false },
  maxOutputTokens: 100,
  effort: "low",
  timeoutMs: 5_000,
};

const OK_BODY = {
  model: "openai/gpt-oss-120b",
  choices: [{ finish_reason: "stop", message: { content: '{"ok":true}' } }],
  usage: { prompt_tokens: 120, completion_tokens: 30 },
};

async function failure(promise: Promise<unknown>): Promise<AiProviderError> {
  try {
    await promise;
  } catch (err) {
    if (err instanceof AiProviderError) return err;
    throw err;
  }
  throw new Error("era para falhar");
}

describe("adaptador compatível (OpenAI, Groq, OpenRouter)", () => {
  it("envia o pedido estruturado com a chave e o User-Agent genérico", async () => {
    const { fn, calls } = fakeFetch(() => json(200, OK_BODY));
    const res = await createCompatAdapter("groq", { baseURL: "http://falso.local/v1/", fetch: fn }).complete(REQ);
    expect(res).toMatchObject({ text: '{"ok":true}', inputTokens: 120, outputTokens: 30, reportedCostMicroUsd: null, servedModels: ["openai/gpt-oss-120b"] });
    expect(calls[0]!.url).toBe("http://falso.local/v1/chat/completions");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer gsk_teste");
    expect(headers["User-Agent"]).toBe(USER_AGENT);
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: "openai/gpt-oss-120b", reasoning_effort: "low", max_completion_tokens: 100 });
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.messages).toEqual([
      { role: "system", content: "regras" },
      { role: "user", content: "pedido" },
    ]);
  });

  it("no OpenRouter, exige provedores que não guardam nem treinam com os dados", async () => {
    const { fn, calls } = fakeFetch(() => json(200, { ...OK_BODY, model: "meta/modelo:free", usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0012 } }));
    const res = await createCompatAdapter("openrouter", { baseURL: "http://falso.local/api/v1", fetch: fn }).complete({ ...REQ, provider: "openrouter", model: "meta/modelo:free" });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.provider).toEqual({ data_collection: "deny", require_parameters: true });
    expect(body.max_tokens).toBe(100);
    expect(body.reasoning_effort).toBeUndefined();
    expect(res.reportedCostMicroUsd).toBe(1200);
  });

  it.each([
    [401, {}, "auth"],
    [402, {}, "no_credit"],
    [403, { error: { message: "Request flagged by moderation" } }, "refusal"],
    [404, {}, "model_not_found"],
    [413, {}, "too_large"],
    [429, { error: { code: "insufficient_quota", message: "quota" } }, "no_credit"],
    [400, { error: { code: "context_length_exceeded", message: "too long" } }, "too_large"],
    [400, { error: { code: "json_validate_failed", message: "bad json" } }, "invalid_output"],
    [503, {}, "unavailable"],
  ])("HTTP %i vira o erro certo", async (status, body, kind) => {
    const { fn } = fakeFetch(() => json(status, body));
    const err = await failure(createCompatAdapter("openai", { baseURL: "http://falso.local/v1", fetch: fn }).complete({ ...REQ, provider: "openai", model: "gpt-6.2-sol" }));
    expect(err.kind).toBe(kind);
  });

  it("respeita o tempo de espera pedido pelo provedor", async () => {
    const { fn } = fakeFetch(() => json(429, { error: { message: "slow down" } }, { "retry-after": "7" }));
    const err = await failure(createCompatAdapter("groq", { baseURL: "http://falso.local/v1", fetch: fn }).complete(REQ));
    expect(err.kind).toBe("rate_limit");
    expect(err.opts.retryAfterMs).toBe(7_000);
  });

  it("OpenRouter: sem provedor que atenda à exigência de dados, explica o motivo", async () => {
    const { fn } = fakeFetch(() => json(404, { error: { message: "No endpoints found matching your data policy" } }));
    const err = await failure(createCompatAdapter("openrouter", { baseURL: "http://falso.local/api/v1", fetch: fn }).complete({ ...REQ, provider: "openrouter", model: "x/y" }));
    expect(err.kind).toBe("model_not_found");
    expect(err.message).toMatch(/não guardar nem usar os dados para treino/);
  });

  it("OpenRouter: erro dentro de uma resposta 200", async () => {
    const { fn } = fakeFetch(() => json(200, { error: { code: 429, message: "Rate limit exceeded" } }));
    const err = await failure(createCompatAdapter("openrouter", { baseURL: "http://falso.local/api/v1", fetch: fn }).complete({ ...REQ, provider: "openrouter", model: "x/y" }));
    expect(err.kind).toBe("rate_limit");
  });

  it("recusa, corte por tamanho e falha de rede", async () => {
    const refusal = fakeFetch(() => json(200, { ...OK_BODY, choices: [{ finish_reason: "stop", message: { content: null, refusal: "Não posso ajudar." } }] }));
    const r = await failure(createCompatAdapter("openai", { fetch: refusal.fn }).complete({ ...REQ, provider: "openai", model: "gpt-6.2-sol" }));
    expect(r.kind).toBe("refusal");
    expect(r.opts.usage).toEqual({ inputTokens: 120, outputTokens: 30, servedModels: ["openai/gpt-oss-120b"] });

    const cut = fakeFetch(() => json(200, { ...OK_BODY, choices: [{ finish_reason: "length", message: { content: '{"ok":' } }] }));
    expect((await failure(createCompatAdapter("groq", { fetch: cut.fn }).complete(REQ))).kind).toBe("invalid_output");

    const down = fakeFetch(() => Promise.reject(new TypeError("fetch failed")));
    expect((await failure(createCompatAdapter("groq", { fetch: down.fn }).complete(REQ))).kind).toBe("unavailable");
  });

  it("confere a chave sem gastar tokens", async () => {
    const { fn, calls } = fakeFetch(() => json(200, { data: [] }));
    await createCompatAdapter("openrouter", { baseURL: "http://falso.local/api/v1", fetch: fn }).verifyKey("sk-or-v1-teste", {});
    await createCompatAdapter("groq", { baseURL: "http://falso.local/v1", fetch: fn }).verifyKey("gsk_teste", {});
    expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(["GET http://falso.local/api/v1/key", "GET http://falso.local/v1/models"]);
  });

  it("lista os modelos do OpenRouter com preço por milhão e os gratuitos marcados", async () => {
    const { fn } = fakeFetch(() =>
      json(200, {
        data: [
          { id: "a/gratis:free", name: "A", pricing: { prompt: "0", completion: "0" }, supported_parameters: ["structured_outputs"] },
          { id: "b/pago", name: "B", pricing: { prompt: "0.000001", completion: "0.000004" }, supported_parameters: ["tools"] },
          { id: "c/variavel", pricing: { prompt: "-1", completion: "-1" } },
        ],
      }),
    );
    const list = await listOpenRouterModels({ baseURL: "http://falso.local/api/v1", fetch: fn });
    expect(list[0]).toEqual({ id: "a/gratis:free", name: "A", price: { input: 0, output: 0 }, structured: true, free: true });
    expect(list[1]!.price!.input).toBeCloseTo(1);
    expect(list[1]!.price!.output).toBeCloseTo(4);
    expect(list[1]).toMatchObject({ structured: false, free: false });
    expect(list[2]).toEqual({ id: "c/variavel", name: "c/variavel", price: null, structured: false, free: false });
  });
});

describe("adaptador da Anthropic", () => {
  const message = (over: Record<string, unknown> = {}) => ({
    id: "msg_teste",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text: '{"ok":true}' }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    ...over,
  });
  const ANTHROPIC_REQ: AdapterRequest = { ...REQ, provider: "anthropic", model: "claude-opus-5-5", apiKey: "sk-ant-teste" };

  it("pede resposta estruturada e liga a alternativa automática em recusas no Opus 5.5", async () => {
    const { fn, calls } = fakeFetch(() => json(200, message()));
    const res = await createAnthropicAdapter({ baseURL: "http://falso.local", fetch: fn }).complete(ANTHROPIC_REQ);
    expect(res).toMatchObject({ text: '{"ok":true}', inputTokens: 100, outputTokens: 50, servedModels: ["claude-opus-5-5"] });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 100, fallbacks: "default", system: "regras" });
    expect(body.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: REQ.jsonSchema } });
    expect(new Headers(calls[0]!.init.headers).get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
  });

  it("no Haiku 5.5, sem a alternativa (não é aceita)", async () => {
    const { fn, calls } = fakeFetch(() => json(200, message({ model: "claude-haiku-5-5" })));
    await createAnthropicAdapter({ baseURL: "http://falso.local", fetch: fn }).complete({ ...ANTHROPIC_REQ, model: "claude-haiku-5-5" });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.fallbacks).toBeUndefined();
    expect(new Headers(calls[0]!.init.headers).get("anthropic-beta") ?? "").not.toContain("server-side-fallback");
  });

  it("soma o consumo de cada tentativa (a recusada e a da alternativa)", async () => {
    const usage = {
      input_tokens: 100,
      output_tokens: 50,
      iterations: [
        { type: "message", model: "claude-opus-5-5", input_tokens: 100, output_tokens: 5 },
        { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 100, output_tokens: 50 },
      ],
    };
    const { fn } = fakeFetch(() => json(200, message({ model: "claude-opus-4-8", usage })));
    const res = await createAnthropicAdapter({ baseURL: "http://falso.local", fetch: fn }).complete(ANTHROPIC_REQ);
    expect(res.inputTokens).toBe(200);
    expect(res.outputTokens).toBe(55);
    expect(res.servedModels).toEqual(["claude-opus-5-5", "claude-opus-4-8"]);
  });

  it.each([
    ["schema_enforcement_failed", "invalid_output"],
    ["max_tokens", "invalid_output"],
    ["model_context_window_exceeded", "too_large"],
  ] as const)("resposta cobrada, mas parada por %s, não é usada e conta no consumo", async (stop_reason, kind) => {
    const { fn } = fakeFetch(() => json(200, message({ stop_reason })));
    const err = await failure(createAnthropicAdapter({ baseURL: "http://falso.local", fetch: fn }).complete(ANTHROPIC_REQ));
    expect(err.kind).toBe(kind);
    expect(err.opts.usage).toMatchObject({ inputTokens: 100, outputTokens: 50 });
  });

  it("recusa e chave inválida viram erros conhecidos", async () => {
    const refusal = fakeFetch(() => json(200, message({ stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, content: [] })));
    const r = await failure(createAnthropicAdapter({ baseURL: "http://falso.local", fetch: refusal.fn }).complete(ANTHROPIC_REQ));
    expect(r.kind).toBe("refusal");
    expect(r.message).toMatch(/cyber/);

    const denied = fakeFetch(() => json(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
    const a = await failure(createAnthropicAdapter({ baseURL: "http://falso.local", fetch: denied.fn }).complete(ANTHROPIC_REQ));
    expect(a.kind).toBe("auth");
    expect(denied.calls).toHaveLength(1);
  });
});
