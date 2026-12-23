import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { SafeFetchError, checkServerUrl, serverFetch } from "@/lib/safe-fetch";
import { createCloudflareAdapter, untilUtcMidnight } from "@/modules/ai/adapters/cloudflare";
import { createCompatibleAdapter, listServerModels, serverAddress } from "@/modules/ai/adapters/compatible";
import { createCompatAdapter } from "@/modules/ai/adapters/openai-compatible";
import { createVercelAdapter, listVercelModels, vercelModelPrice } from "@/modules/ai/adapters/vercel";
import { retryAfterMs } from "@/modules/ai/adapters/chat";
import { MODEL_ID, PROVIDER_INFO, neuronsOf } from "@/modules/ai/catalog";
import { cleanProviderSettings } from "@/modules/ai/credentials";
import { parseStructured } from "@/modules/ai/schema";
import { effectiveRoute, isFreeUse, normalizeOrder, type ConfiguredProvider } from "@/modules/ai/settings";
import { AiProviderError, ERROR_MESSAGES, type AdapterRequest } from "@/modules/ai/types";

// Um nome público que aponta para dentro da rede: a troca do DNS só vale para a proteção, não para o resto do Node.
vi.mock("node:dns", async (original) => ({
  ...(await original<typeof import("node:dns")>()),
  lookup: (_host: string, _opts: unknown, done: (err: null, list: { address: string; family: number }[]) => void) => done(null, [{ address: "10.0.0.5", family: 4 }]),
}));

/** Nenhuma chamada real: cada teste responde no lugar do provedor, no formato que a documentação dele mostra. */
type Reply = Response | Promise<Response>;
function fakeFetch(handler: (url: string, body: Record<string, unknown>) => Reply) {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body });
    return handler(url, body);
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const answer = (content: string, model = "modelo") => json(200, { model, choices: [{ finish_reason: "stop", message: { content } }], usage: { prompt_tokens: 40, completion_tokens: 8 } });

const REQ: AdapterRequest = {
  provider: "cloudflare",
  model: "@cf/openai/gpt-oss-120b",
  apiKey: "chave-de-teste",
  settings: {},
  system: "regras",
  prompt: "pedido",
  schemaName: "resposta",
  jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
  maxOutputTokens: 900,
  effort: "low",
  timeoutMs: 5_000,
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

const strict = { type: "json_schema", json_schema: { name: "resposta", strict: true, schema: REQ.jsonSchema } };

describe("Cloudflare Workers AI", () => {
  const accountId = "0123456789abcdef0123456789abcdef";
  const req = (over: Partial<AdapterRequest> = {}): AdapterRequest => ({ ...REQ, settings: { accountId }, ...over });
  const adapter = (fn: typeof fetch) => createCloudflareAdapter({ baseURL: "http://falso.local/client/v4/", fetch: fn });

  it("chama o endereço da conta e pede o formato do jeito que cada família de modelo aceita", async () => {
    const { fn, calls } = fakeFetch(() => answer('{"ok":true}'));
    const a = adapter(fn);
    expect(await a.complete(req())).toMatchObject({ text: '{"ok":true}', inputTokens: 40, outputTokens: 8 });
    await a.complete(req({ model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" }));
    await a.complete(req({ model: "@cf/google/gemma-4-26b-a4b-it" }));
    await a.complete(req({ model: "@cf/zai-org/glm-4.7-flash", effort: "medium" }));

    const [gpt, llama, gemma, glm] = calls;
    expect(gpt!.url).toBe(`http://falso.local/client/v4/accounts/${accountId}/ai/v1/chat/completions`);
    expect(gpt!.headers.Authorization).toBe("Bearer chave-de-teste");
    // O GPT-OSS não tem modo de esquema na Cloudflare: o formato vai escrito nas regras.
    expect(gpt!.body).toMatchObject({ model: "@cf/openai/gpt-oss-120b", max_tokens: 900 });
    expect(gpt!.body.response_format).toBeUndefined();
    const rules = (gpt!.body.messages as { role: string; content: string }[])[0]!.content;
    expect(rules).toContain("regras");
    expect(rules).toContain(JSON.stringify(REQ.jsonSchema));

    expect(llama!.body.response_format).toEqual({ type: "json_schema", json_schema: REQ.jsonSchema });
    expect(gemma!.body).toMatchObject({ max_completion_tokens: 900, response_format: strict, chat_template_kwargs: { enable_thinking: false } });
    expect(glm!.body).toMatchObject({ max_completion_tokens: 900, chat_template_kwargs: { enable_thinking: true } });
  });

  it("cota do dia esgotada: espera até a virada em UTC e vale para todos os modelos", async () => {
    const { fn } = fakeFetch(() => json(429, { errors: [{ code: 3036, message: "you have used up your daily free allocation of 10,000 neurons" }], success: false }));
    const err = await failure(adapter(fn).complete(req()));
    expect(err.kind).toBe("rate_limit");
    expect(err.opts.wholeAccount).toBe(true);
    expect(Math.abs(err.opts.retryAfterMs! - untilUtcMidnight() - 60_000)).toBeLessThan(2_000);
    expect(err.forPerson).toMatch(/cota gratuita de hoje/);
    expect(untilUtcMidnight(Date.parse("2026-12-23T21:00:00Z"))).toBe(3 * 3_600_000);
  });

  it.each([
    [404, 7003, "Could not route to /accounts/x/ai", "auth", "accountId"],
    [401, 10000, "Authentication error", "auth", undefined],
    [403, 5035, "This model is only available on the Workers Paid plan", "model_not_found", undefined],
    [400, 5007, "No such model", "model_not_found", undefined],
    [429, 3040, "No more data centers to forward the request to", "unavailable", undefined],
    [413, 3006, "Request is too large", "too_large", undefined],
    [408, 3007, "Request timeout", "timeout", undefined],
    [400, 5025, "JSON Mode couldn't be met", "invalid_output", undefined],
  ] as const)("HTTP %i com o código %i", async (status, code, message, kind, field) => {
    const { fn } = fakeFetch(() => json(status, { errors: [{ code, message }], success: false }));
    const err = await failure(adapter(fn).complete(req()));
    expect(err.kind).toBe(kind);
    expect(err.opts.field).toBe(field);
  });

  it("confere o token e a conta sem gastar a cota", async () => {
    const { fn, calls } = fakeFetch(() => json(200, { success: true, result: [] }));
    await adapter(fn).verifyKey("chave-de-teste", { accountId });
    expect(calls.map((c) => c.url)).toEqual([`http://falso.local/client/v4/accounts/${accountId}/ai/models/search?per_page=1`]);
  });

  it("estima o consumo em neurônios pelos preços de cada modelo", () => {
    const model = PROVIDER_INFO.cloudflare.defaultModel;
    expect(neuronsOf(model, 4_000, 3_000)).toBeGreaterThan(100);
    expect(neuronsOf(model, 0, 0)).toBe(0);
    expect(neuronsOf("@cf/outro/modelo", 1, 1)).toBeNull();
    for (const m of PROVIDER_INFO.cloudflare.models) expect(MODEL_ID.test(m.id)).toBe(true);
  });
});

describe("Vercel AI Gateway", () => {
  const req: AdapterRequest = { ...REQ, provider: "vercel", model: "openai/gpt-oss-120b" };
  const adapter = (fn: typeof fetch) => createVercelAdapter({ baseURL: "http://falso.local/v1", fetch: fn });

  it("todo pedido exige um provedor que não treine com o conteúdo", async () => {
    const { fn, calls } = fakeFetch(() => answer('{"ok":true}', "openai/gpt-oss-120b"));
    await adapter(fn).complete(req);
    await adapter(fn).complete({ ...req, model: "google/gemini-3.8-flash" });
    expect(calls[0]!.url).toBe("http://falso.local/v1/chat/completions");
    expect(calls[0]!.body).toMatchObject({ max_tokens: 900, response_format: strict, reasoning: { effort: "low" }, providerOptions: { gateway: { disallowPromptTraining: true } } });
    expect(calls[1]!.body).toMatchObject({ providerOptions: { gateway: { disallowPromptTraining: true } } });
    expect(calls[1]!.body.reasoning).toBeUndefined();
  });

  it.each([
    [402, { error: { message: "Budget exceeded", type: "quota_for_entity_exceeded" } }, "no_credit", /limite de gasto/],
    [403, { error: { message: "AI Gateway requires a valid payment method", type: "customer_verification_required" } }, "no_credit", /forma de pagamento/],
    [403, { error: { message: "Free tier users do not have access to this model" } }, "model_not_found", /créditos gratuitos/],
    [400, { error: { message: "No providers that disallow prompt training available for this model" } }, "model_not_found", /não treinar/],
    [401, { error: { message: "Invalid API key" } }, "auth", /Chave recusada/],
  ] as const)("HTTP %i vira uma explicação para a pessoa", async (status, body, kind, text) => {
    const { fn } = fakeFetch(() => json(status, body));
    const err = await failure(adapter(fn).complete(req));
    expect(err.kind).toBe(kind);
    expect(err.forPerson).toMatch(text);
  });

  it("aceita o tempo de espera em segundos ou como data", async () => {
    const at = new Date(Date.now() + 90_000).toUTCString();
    const { fn } = fakeFetch(() => json(429, { error: { message: "Rate limit exceeded", type: "rate_limit_exceeded" } }, { "retry-after": at }));
    const err = await failure(adapter(fn).complete(req));
    expect(err.kind).toBe("rate_limit");
    expect(err.opts.retryAfterMs).toBeGreaterThan(85_000);
    expect(err.opts.retryAfterMs).toBeLessThanOrEqual(90_000);
    expect(retryAfterMs(new Headers({ "retry-after": "12" }))).toBe(12_000);
    expect(retryAfterMs(new Headers({ "retry-after": "amanhã" }))).toBeUndefined();
    expect(retryAfterMs(new Headers())).toBeUndefined();
  });

  it("confere a chave pelo saldo", async () => {
    const { fn, calls } = fakeFetch(() => json(200, { balance: "4.72", total_used: "0.28" }));
    expect(await adapter(fn).verifyKey("chave-de-teste", {})).toEqual({ note: "Saldo na Vercel: US$ 4,72." });
    expect(calls[0]!.url).toBe("http://falso.local/v1/credits");
  });

  it("lista só modelos de texto que algum provedor atende sem treinar", async () => {
    const item = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      name: id,
      type: "language",
      tags: ["reasoning", "structured-output"],
      no_training: "all",
      pricing: { input: "0.0000001", output: "0.0000005" },
      ...over,
    });
    const { fn } = fakeFetch(() =>
      json(200, {
        data: [
          item("openai/gpt-oss-120b", { name: "GPT OSS 120B" }),
          item("anthropic/claude-opus-5-fast"),
          item("empresa/treina", { no_training: "none" }),
          item("empresa/alguns", { no_training: "some", tags: [], pricing: {} }),
          item("empresa/video", { type: "video" }),
        ],
      }),
    );
    expect(await listVercelModels({ baseURL: "http://falso.local/v1", fetch: fn })).toEqual([
      { id: "openai/gpt-oss-120b", name: "GPT OSS 120B", price: { input: 0.1, output: 0.5 }, structured: true, free: false },
      { id: "empresa/alguns", name: "empresa/alguns", price: null, structured: false, free: false },
    ]);
  });

  it("reserva pelo provedor mais caro entre os que não treinam, já com o adicional de horário de pico", async () => {
    const endpoints = [
      { provider_name: "baseten", has_no_training: true, pricing: { prompt: "0.0000001", completion: "0.0000005" } },
      { provider_name: "cerebras", has_no_training: true, pricing: { prompt: "0.00000035", completion: "0.00000075" } },
      { provider_name: "pico", has_no_training: true, pricing: { prompt: "0.0000003", completion: "0.0000006", peak_pricing: { multiplier: 2 } } },
      { provider_name: "treina", has_no_training: false, pricing: { prompt: "0.00009", completion: "0.00009" } },
    ];
    const { fn, calls } = fakeFetch(() => json(200, { data: { id: "openai/gpt-oss-120b", endpoints } }));
    const price = await vercelModelPrice("openai/gpt-oss-120b", { baseURL: "http://falso.local/v1", fetch: fn });
    expect(price!.input).toBeCloseTo(0.6);
    expect(price!.output).toBeCloseTo(1.2);
    expect(calls[0]!.url).toBe("http://falso.local/v1/models/openai/gpt-oss-120b/endpoints");
    const none = fakeFetch(() => json(200, { data: { endpoints: [endpoints[3]] } }));
    expect(await vercelModelPrice("empresa/treina", { baseURL: "http://falso.local/v1", fetch: none.fn })).toBeNull();
  });
});

describe("modelo local ou outro servidor", () => {
  const LOCAL = "http://localhost:11434/v1";
  const req: AdapterRequest = { ...REQ, provider: "compatible", model: "qwen3:14b", apiKey: "", settings: { baseUrl: LOCAL, format: "schema" } };

  /** Servidor de mentira: caminhos conhecidos respondem; o resto é 404. */
  function server(paths: Record<string, (body: Record<string, unknown>) => Reply>) {
    return fakeFetch((url, body) => paths[new URL(url).pathname]?.(body) ?? json(404, { error: "404 page not found" }));
  }
  const models = (...ids: string[]) => () => json(200, { object: "list", data: ids.map((id) => ({ id })) });
  const capital = () => answer('{"capital":"Brasília"}');
  const check = (fn: typeof fetch, over: Record<string, unknown> = {}) => createCompatibleAdapter({ fetch: fn }).verifyKey("", { baseUrl: LOCAL, model: "qwen3:14b", ...over });

  it("sem chave, não manda o cabeçalho de autorização, e pede o formato que o servidor aceitou", async () => {
    const { fn, calls } = fakeFetch(() => answer('{"ok":true}'));
    const a = createCompatibleAdapter({ fetch: fn });
    await a.complete(req);
    await a.complete({ ...req, apiKey: "token", settings: { baseUrl: LOCAL, format: "object" } });
    await a.complete({ ...req, settings: { baseUrl: LOCAL, format: "text" } });
    expect(calls[0]!.url).toBe(`${LOCAL}/chat/completions`);
    expect(calls[0]!.headers.Authorization).toBeUndefined();
    expect(calls[0]!.body).toMatchObject({ model: "qwen3:14b", temperature: 0.2, stream: false, max_tokens: 900, response_format: strict });
    expect(calls[1]!.headers.Authorization).toBe("Bearer token");
    expect(calls[1]!.body.response_format).toEqual({ type: "json_object" });
    expect(calls[2]!.body.response_format).toBeUndefined();
  });

  it("Ollama: testa o modelo e lê o contexto com que ele está carregado", async () => {
    const { fn } = server({
      "/v1/models": models("qwen3:14b", "llama3.2:latest"),
      "/v1/chat/completions": capital,
      "/api/ps": () => json(200, { models: [{ name: "qwen3:14b", model: "qwen3:14b", context_length: 4096 }] }),
    });
    const found = (await check(fn))!;
    expect(found.settings).toEqual({ format: "schema", contextTokens: 4096 });
    expect(found.note).toMatch(/Contexto carregado: 4\.096 tokens.*OLLAMA_CONTEXT_LENGTH=16000/);
    // "llama3.2" e "llama3.2:latest" são o mesmo modelo.
    await expect(check(fn, { model: "llama3.2" })).resolves.toBeTruthy();
  });

  it("LM Studio: lê o contexto da instância carregada", async () => {
    const { fn } = server({
      "/v1/models": models("qwen3-14b"),
      "/v1/chat/completions": capital,
      "/api/v1/models": () => json(200, { models: [{ key: "qwen3-14b", max_context_length: 131072, loaded_instances: [{ id: "qwen3-14b", config: { context_length: 32768 } }] }] }),
    });
    const found = (await check(fn, { model: "qwen3-14b" }))!;
    expect(found.settings).toEqual({ format: "schema", contextTokens: 32768 });
    expect(found.note).not.toMatch(/OLLAMA/);
  });

  it("servidor que recusa o esquema: descobre outro jeito de pedir JSON e mantém o contexto digitado", async () => {
    const asked: unknown[] = [];
    const picky = (accepts: (format: unknown) => boolean, text = '{"capital":"Brasília"}') =>
      server({
        "/v1/models": models("qwen3:14b"),
        "/v1/chat/completions": (body) => {
          const format = (body.response_format as { type?: string } | undefined)?.type;
          asked.push(format);
          return accepts(format) ? answer(text) : json(400, { error: { message: "response_format não aceito" } });
        },
      }).fn;
    expect((await check(picky((f) => f === "json_object"), { contextTokens: 20_000 }))!.settings).toEqual({ format: "object", contextTokens: 20_000 });
    expect((await check(picky((f) => f === undefined, "<think>Brasil, {capital}…</think>\nA resposta é {\"capital\":\"Brasília\"}.")))!.settings).toEqual({ format: "text" });
    expect(asked).toEqual(["json_schema", "json_object", "json_schema", "json_object", undefined]);

    const never = await failure(check(picky(() => true, "Brasília")) as Promise<unknown>);
    expect(never.kind).toBe("invalid_output");
    expect(never.opts.field).toBe("model");
    expect(never.forPerson).toMatch(/modelo maior/);
  });

  it("modelo que não está instalado, servidor desligado e chave recusada", async () => {
    const missing = await failure(check(server({ "/v1/models": models("llama3.2:latest") }).fn) as Promise<unknown>);
    expect(missing.opts.field).toBe("model");
    expect(missing.forPerson).toMatch(/não tem o modelo “qwen3:14b”\. Ele oferece: llama3\.2:latest\./);

    const off = await failure(createCompatibleAdapter({ fetch: (async () => Promise.reject(new TypeError("fetch failed"))) as typeof fetch }).complete(req));
    expect(off.kind).toBe("unavailable");
    expect(off.forPerson).toMatch(/Nada respondeu/);

    const denied = await failure(createCompatibleAdapter({ fetch: fakeFetch(() => json(401, { error: "unauthorized" })).fn }).complete(req));
    expect(denied.kind).toBe("auth");
    expect(denied.forPerson).toBe("O servidor recusou a chave.");
  });

  it("lista os modelos do servidor; sem lista publicada, devolve vazio", async () => {
    expect(await listServerModels(LOCAL, "", { fetch: server({ "/v1/models": models("a", "b") }).fn })).toEqual(["a", "b"]);
    expect(await listServerModels(LOCAL, "", { fetch: server({}).fn })).toEqual([]);
  });
});

describe("endereço do servidor da pessoa", () => {
  const trusted = ["localhost:11434", "192.168.0.10:1234"];
  const kind = (raw: string, list: string[] = trusted) => {
    try {
      serverAddress(raw, list);
      return null;
    } catch (err) {
      return err instanceof SafeFetchError ? err.kind : "outro";
    }
  };

  it("completa o endereço digitado de vários jeitos", () => {
    expect(serverAddress("localhost:11434", trusted)).toBe("http://localhost:11434/v1");
    expect(serverAddress(" http://localhost:11434/ ", trusted)).toBe("http://localhost:11434/v1");
    expect(serverAddress("http://192.168.0.10:1234/v1/chat/completions", trusted)).toBe("http://192.168.0.10:1234/v1");
    expect(serverAddress("modelo.exemplo.com", trusted)).toBe("https://modelo.exemplo.com/v1");
    expect(serverAddress("https://api.exemplo.com/openai/v1/", [])).toBe("https://api.exemplo.com/openai/v1");
  });

  it("recusa endereço interno que a instalação não liberou, HTTP na internet e endereços estranhos", () => {
    for (const raw of ["localhost:11434", "http://127.0.0.1:11434", "https://169.254.169.254/latest", "http://[::1]:1234", "https://10.0.0.5/v1", "http://servidor:11434", "https://ollama.internal"])
      expect(kind(raw, [])).toBe("blocked");
    // Liberar uma porta não libera as outras do mesmo computador.
    expect(kind("http://localhost:5432")).toBe("blocked");
    expect(kind("http://modelo.exemplo.com/v1")).toBe("invalid_url");
    expect(kind("https://modelo.exemplo.com:8443/v1")).toBe("invalid_url");
    expect(kind("https://pessoa:senha@modelo.exemplo.com/v1")).toBe("invalid_url");
    expect(kind("https://modelo.exemplo.com/v1?chave=1")).toBe("invalid_url");
    expect(kind("ftp://modelo.exemplo.com")).toBe("invalid_url");
    expect(checkServerUrl("http://localhost:11434/api/ps", trusted).pathname).toBe("/api/ps");
  });

  describe("conexão", () => {
    let server: http.Server;
    let host = "";
    beforeAll(async () => {
      server = http.createServer((q, r) => {
        if (q.url === "/muda") return void r.writeHead(302, { location: "http://169.254.169.254/" }).end();
        if (q.url === "/grande") return void r.end(Buffer.alloc(9 * 1024 * 1024, "a"));
        if (q.url === "/mudo") return;
        let body = "";
        q.on("data", (c: Buffer) => (body += c.toString()));
        q.on("end", () => r.writeHead(q.url === "/erro" ? 418 : 200, { "content-type": "application/json" }).end(JSON.stringify({ method: q.method, auth: q.headers.authorization ?? null, body })));
      });
      await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
      host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise((ok) => (server.closeAllConnections(), server.close(ok))));

    it("fala com o endereço liberado, com corpo, cabeçalhos e código de resposta", async () => {
      const get = serverFetch([host]);
      const res = await get(`http://${host}/x`, { method: "POST", headers: { Authorization: "Bearer t" }, body: '{"a":"ção"}' });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ method: "POST", auth: "Bearer t", body: '{"a":"ção"}' });
      expect((await get(`http://${host}/erro`)).status).toBe(418);
    });

    it("não segue redirecionamento, limita o tamanho, respeita o tempo e recusa o que não foi liberado", async () => {
      const get = serverFetch([host]);
      await expect(get(`http://${host}/muda`)).rejects.toThrow(/redireciona/);
      await expect(get(`http://${host}/grande`)).rejects.toThrow(/grande demais/);
      await expect(get(`http://${host}/mudo`, { signal: AbortSignal.timeout(80) })).rejects.toMatchObject({ code: "ABORT_ERR" });
      await expect(serverFetch([])(`http://${host}/x`)).rejects.toMatchObject({ kind: "blocked" });
    });

    it("barra na conexão um nome público que aponta para dentro da rede", async () => {
      await expect(serverFetch([host])("https://modelo.exemplo.com/v1/models")).rejects.toMatchObject({ kind: "blocked" });
      const err = await failure(createCompatibleAdapter({ fetch: serverFetch([]) }).complete({ ...REQ, settings: { baseUrl: "https://modelo.exemplo.com/v1", format: "text" } }));
      expect(err.kind).toBe("bad_request");
      expect(err.opts.field).toBe("baseUrl");
      expect(err.forPerson).toMatch(/interno/);
    });

    it("modelo que passa do tempo vira 'demorou demais', e não erro de conexão", async () => {
      const slow = await failure(createCompatibleAdapter({ fetch: ((_url, init) => serverFetch([host])(`http://${host}/mudo`, init)) as typeof fetch }).complete({ ...REQ, settings: { baseUrl: `http://${host}`, format: "text" }, timeoutMs: 80 }));
      expect(slow.kind).toBe("timeout");
    });
  });
});

describe("resposta em texto livre", () => {
  const Schema = z.object({ ok: z.boolean() });
  it.each([
    ['{"ok":true}'],
    ['```json\n{"ok":true}\n```'],
    ['<think>primeiro penso em {"ok":false}</think>\n{"ok":true}'],
    ['Claro! Aqui está:\n{"ok":true}\nEspero ter ajudado.'],
  ])("acha o JSON em %s", (text) => {
    expect(parseStructured(text, Schema)).toEqual({ ok: true });
  });
  it("sem JSON, recusa", () => {
    expect(() => parseStructured("não sei", Schema)).toThrow(AiProviderError);
    expect(() => parseStructured("} {", Schema)).toThrow(AiProviderError);
  });
});

describe("ordem, pausa e uso gratuito", () => {
  const cred = (provider: ConfiguredProvider["provider"], day: number, over: Partial<ConfiguredProvider> = {}): ConfiguredProvider => ({
    provider,
    settings: { plan: "free" },
    lastStatus: "ok",
    disabledAt: null,
    createdAt: new Date(Date.UTC(2026, 11, day)),
    ...over,
  });
  const route = (configured: ConfiguredProvider[], providerOrder: ConfiguredProvider["provider"][] = [], routes = {}) =>
    effectiveRoute("analysis", { routes, providerOrder }, configured).map((e) => e.provider);

  it("sem escolha, segue a ordem da pessoa e, no resto, a data do cadastro", () => {
    const all = [cred("groq", 3), cred("cloudflare", 1), cred("anthropic", 2)];
    expect(route(all)).toEqual(["cloudflare", "anthropic", "groq"]);
    expect(route(all, ["groq"])).toEqual(["groq", "cloudflare", "anthropic"]);
    expect(route(all, ["anthropic", "groq", "cloudflare"])).toEqual(["anthropic", "groq", "cloudflare"]);
    expect(normalizeOrder(["groq", "nada", "groq", "openai"])).toEqual(["groq", "openai"]);
  });

  it("pausados, com chave recusada ou sem modelo ficam de fora, mesmo numa rota escolhida", () => {
    const all = [cred("groq", 1, { disabledAt: new Date() }), cred("cloudflare", 2), cred("openai", 3, { lastStatus: "invalid_key" }), cred("compatible", 4)];
    expect(route(all)).toEqual(["cloudflare"]);
    expect(route(all, [], { analysis: [{ provider: "groq", model: "openai/gpt-oss-120b" }] })).toEqual(["cloudflare"]);
  });

  it("o que conta como gratuito", () => {
    expect(isFreeUse({ provider: "openrouter", settings: {} }, "x/y:free")).toBe(true);
    expect(isFreeUse({ provider: "openrouter", settings: { plan: "free" } }, "x/y")).toBe(false);
    expect(isFreeUse({ provider: "groq", settings: { plan: "free" } }, "openai/gpt-oss-120b")).toBe(true);
    expect(isFreeUse({ provider: "anthropic", settings: { plan: "paid" } }, "claude-haiku-5-5")).toBe(false);
  });

  it("guarda só os ajustes que valem para o provedor", () => {
    const messy = { plan: "free", model: "a/b", accountId: "0123456789abcdef0123456789abcdef", baseUrl: "http://x/v1", contextTokens: 8192, format: "text", price: { input: 1, output: 2 } } as const;
    expect(cleanProviderSettings("anthropic", messy)).toEqual({ plan: "paid", model: PROVIDER_INFO.anthropic.defaultModel });
    expect(cleanProviderSettings("cloudflare", messy)).toEqual({ plan: "free", model: PROVIDER_INFO.cloudflare.defaultModel, accountId: messy.accountId });
    expect(cleanProviderSettings("openrouter", messy)).toEqual({ plan: "paid", model: "a/b", price: messy.price });
    expect(cleanProviderSettings("compatible", messy)).toEqual({ plan: "free", model: "a/b", price: messy.price, baseUrl: messy.baseUrl, format: "text", contextTokens: 8192 });
    expect(cleanProviderSettings("compatible", { ...messy, contextTokens: 12 }).contextTokens).toBeUndefined();
  });
});

it("a mensagem para a pessoa é a explicada ou a geral, nunca o texto cru do provedor", async () => {
  const { fn } = fakeFetch(() => json(500, { error: { message: "internal stack trace" } }));
  const err = await failure(createCompatAdapter("groq", { baseURL: "http://falso.local/v1", fetch: fn }).complete({ ...REQ, provider: "groq" }));
  expect(err.message).toBe("internal stack trace");
  expect(err.forPerson).toBe(ERROR_MESSAGES.unavailable);
});
