import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { exportAccountData } from "@/modules/account/service";
import { untilUtcMidnight } from "@/modules/ai/adapters/cloudflare";
import { neuronsOf, type AiProvider } from "@/modules/ai/catalog";
import { aiAccess, grantAiConsent } from "@/modules/ai/consent";
import { loadAiCredentials } from "@/modules/ai/credentials";
import { AiFailedError, runStructured } from "@/modules/ai/gateway";
import { deleteAiCredentialAction, loadModelsAction, pauseAiProviderAction, saveAiCredentialAction, saveAiSettingsAction, saveProviderOrderAction, testAiCredentialAction } from "@/modules/ai/provider-actions";
import { enqueueTask, processDueTasks, processTask } from "@/modules/ai/queue";
import { getAiSettings } from "@/modules/ai/settings";
import { aiProviderPageData } from "@/modules/ai/views";
import { runTick } from "@/modules/search/scheduler";
import { FAKE_ACCOUNT, FAKE_KEYS, fakeAiEnv, startFakeAi, type FakeAi } from "../fake-ai";
import { makeJob, setupPerson } from "./applications-fixture";
import { META, resetDatabase } from "./helpers";

/**
 * Cadastro e uso dos provedores de IA pelas ações da tela, falando por HTTP com provedores de mentira
 * (tests/fake-ai.ts): conferência da chave, ordem, pausa, cota esgotada, modelo local e retomada da fila.
 */

const later = vi.hoisted(() => [] as (() => Promise<void>)[]);
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("@/modules/auth/dal", () => ({ requireUser: async () => ({ id: session.userId }) }));
vi.mock("@/modules/audit/request-meta", () => ({ requestMeta: async () => ({ ipAddress: "203.0.113.10", userAgent: "vitest/ia" }) }));

/** Executa o que ficou para depois da resposta. */
const flush = async () => {
  while (later.length) await later.shift()!();
};

let fake: Awaited<ReturnType<typeof startFakeAi>>;
let ai: FakeAi;
let userId: string;
let profileId: string;
const AI_ENV = ["AI_GROQ_BASE_URL", "AI_OPENROUTER_BASE_URL", "AI_CLOUDFLARE_BASE_URL", "AI_VERCEL_BASE_URL", "AI_LOCAL_HOSTS"];
const setEnv = (values: Record<string, string>) => {
  for (const k of AI_ENV) delete process.env[k];
  Object.assign(process.env, values);
  resetEnvCache();
};

beforeAll(async () => {
  fake = await startFakeAi();
});
afterAll(async () => {
  setEnv({});
  await fake.close();
});
beforeEach(async () => {
  setEnv(fakeAiEnv(fake.origin));
  await resetDatabase();
  later.length = 0;
  ai = fake.reset();
  ({ userId, profileId } = await setupPerson({ email: "provedores@example.com" }));
  await grantAiConsent(userId, profileId, META);
  session.userId = userId;
});

const form = (values: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
};
const save = async (provider: AiProvider, values: Record<string, string> = {}) => (await saveAiCredentialAction(undefined, form({ provider, ...values })))!;
const FIELDS = {
  groq: { apiKey: FAKE_KEYS.groq, plan: "free", model: "openai/gpt-oss-120b" },
  cloudflare: { apiKey: FAKE_KEYS.cloudflare, accountId: FAKE_ACCOUNT, plan: "free", model: "@cf/openai/gpt-oss-120b" },
  openrouter: { apiKey: FAKE_KEYS.openrouter, model: "meta/modelo:free" },
  vercel: { apiKey: FAKE_KEYS.vercel, plan: "free", model: "openai/gpt-oss-120b" },
};
/** Cadastra o servidor da pessoa, no jeito do Ollama. */
const server = (values: Record<string, string> = {}) => save("compatible", { baseUrl: new URL(fake.origin).host, model: "qwen3:14b", plan: "free", ...values });
const row = (provider: AiProvider) => prisma.aiCredential.findUnique({ where: { userId_provider: { userId, provider } } });

/** Uma análise de vaga de verdade, pela fila. */
const analyze = async () => {
  const { match } = await makeJob(profileId);
  const { id } = await enqueueTask({ userId, profileId, type: "MATCH_ANALYSIS", matchId: match.id });
  await processTask(id, { deadline: Date.now() + 280_000 });
  return id;
};
const task = (id: string) => prisma.aiTask.findUniqueOrThrow({ where: { id } });
const used = async () => (await prisma.aiCall.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((c) => `${c.provider}:${c.status === "ok" ? "ok" : c.errorKind}`);

describe("cadastro", () => {
  it("Cloudflare: confere o token e o Account ID antes de salvar", async () => {
    expect(await save("cloudflare", { ...FIELDS.cloudflare, accountId: "curto" })).toMatchObject({ ok: false, fieldErrors: { accountId: expect.anything() } });
    const other = await save("cloudflare", { ...FIELDS.cloudflare, accountId: "f".repeat(32) });
    expect(other).toMatchObject({ ok: false, fieldErrors: { accountId: ["Confira este campo"] } });
    expect(other.message).toMatch(/não reconheceu o Account ID.*Nada foi salvo\./);
    const wrong = await save("cloudflare", { ...FIELDS.cloudflare, apiKey: `errado_${"x".repeat(33)}` });
    expect(wrong).toMatchObject({ ok: false, fieldErrors: { apiKey: expect.anything() } });
    expect(await prisma.aiCredential.count()).toBe(0);

    const saved = await save("cloudflare", FIELDS.cloudflare);
    expect(saved).toMatchObject({ ok: true, message: "Cloudflare Workers AI: chave aceita." });
    expect(await row("cloudflare")).toMatchObject({ lastStatus: "ok", settings: { plan: "free", model: "@cf/openai/gpt-oss-120b", accountId: FAKE_ACCOUNT } });
    const { configured } = await aiProviderPageData(userId);
    expect(configured[0]!.status).toMatchObject({ hint: "…cccc", accountId: FAKE_ACCOUNT, free: true, today: { used: 0, max: 10_000, unit: "neurons" } });
    expect(JSON.stringify(configured)).not.toContain(FAKE_KEYS.cloudflare);
  });

  it("Vercel: mostra o saldo e, no plano pago, guarda o preço lido na Vercel, e não o do formulário", async () => {
    expect((await save("vercel", FIELDS.vercel)).message).toBe("Vercel AI Gateway: chave aceita. Saldo na Vercel: US$ 4,72.");
    await save("vercel", { ...FIELDS.vercel, apiKey: "", plan: "paid", priceInput: "0", priceOutput: "0" });
    // O provedor mais caro que pode atender, porque é a Vercel quem escolhe.
    expect((await row("vercel"))!.settings).toMatchObject({ plan: "paid", price: { input: 0.35, output: 0.75 } });
    expect(await save("vercel", { ...FIELDS.vercel, model: "empresa/treina" })).toMatchObject({ ok: false, fieldErrors: { model: expect.anything() } });
    expect(await save("vercel", { ...FIELDS.vercel, model: "empresa/sem-esquema" })).toMatchObject({ ok: false, message: expect.stringMatching(/resposta estruturada/) });
  });

  it("mudar só o plano ou o modelo não confere a chave de novo", async () => {
    await save("groq", FIELDS.groq);
    const before = ai.calls.length;
    expect((await save("groq", { ...FIELDS.groq, apiKey: "", plan: "paid", model: "openai/gpt-oss-20b" })).message).toBe("Ajustes salvos.");
    expect(ai.calls).toHaveLength(before);
    expect(await row("groq")).toMatchObject({ lastStatus: "ok", settings: { plan: "paid", model: "openai/gpt-oss-20b" } });
    expect((await loadAiCredentials(userId))[0]!.apiKey).toBe(FAKE_KEYS.groq);
  });

  it("listas de modelos: só os que devolvem resposta estruturada, com os gratuitos primeiro", async () => {
    const names = async (provider: AiProvider, more = {}) => {
      const res = await loadModelsAction(form({ provider, ...more }));
      return res.ok ? res.models.map((m) => m.id) : res.message;
    };
    expect(await names("openrouter")).toEqual(["meta/modelo:free", "meta/modelo"]);
    expect(await names("vercel")).toEqual(["google/gemini-3.8-flash", "openai/gpt-oss-120b"]);
    expect(await names("compatible", { baseUrl: new URL(fake.origin).host })).toEqual(["qwen3:14b", "llama3.2:latest"]);
  });

  it("remover apaga a chave e fica no histórico", async () => {
    await save("groq", FIELDS.groq);
    expect(await deleteAiCredentialAction(undefined, form({ provider: "groq" }))).toMatchObject({ ok: true, message: "Removido: Groq." });
    expect(await row("groq")).toBeNull();
    const log = await prisma.auditLog.findMany({ where: { userId, action: { startsWith: "ai.credential" } }, orderBy: { createdAt: "asc" } });
    expect(log.map((l) => l.action)).toEqual(["ai.credential.save", "ai.credential.delete"]);
    expect(JSON.stringify(log)).not.toContain(FAKE_KEYS.groq);
  });
});

describe("modelo no computador da pessoa", () => {
  it("testa o modelo com um pedido curto e guarda o formato e o contexto que descobriu", async () => {
    const saved = await server();
    expect(saved.message).toMatch(/^Servidor conectado\. O modelo respondeu em .* s\. Contexto carregado: 32\.768 tokens\.$/);
    expect(await row("compatible")).toMatchObject({ lastStatus: "ok", settings: { plan: "free", model: "qwen3:14b", baseUrl: `${fake.origin}/v1`, format: "schema", contextTokens: 32_768 } });
    expect(ai.calls.every((c) => c.auth === null)).toBe(true);

    const id = await analyze();
    expect(await task(id)).toMatchObject({ status: "DONE" });
    expect(await prisma.aiCall.findFirstOrThrow()).toMatchObject({ provider: "compatible", model: "qwen3:14b", free: true, costMicroUsd: 0 });
  });

  it("endereço que a instalação não liberou é recusado sem nenhuma conexão", async () => {
    setEnv({ ...fakeAiEnv(fake.origin), AI_LOCAL_HOSTS: "" });
    // O endereço vem antes do modelo na tela e nas mensagens.
    const res = await server({ model: "" });
    expect(res).toMatchObject({ ok: false, fieldErrors: { baseUrl: expect.anything() } });
    expect(res.message).toMatch(/AI_LOCAL_HOSTS/);
    expect(await server({ baseUrl: "http://169.254.169.254/latest" })).toMatchObject({ ok: false });
    expect(await loadModelsAction(form({ provider: "compatible", baseUrl: fake.origin }))).toMatchObject({ ok: false, field: "baseUrl" });
    expect(ai.calls).toHaveLength(0);
    expect(await prisma.aiCredential.count()).toBe(0);
  });

  it("modelo que não está instalado e servidor desligado", async () => {
    const missing = await server({ model: "gemma4:e4b" });
    expect(missing).toMatchObject({ ok: false, fieldErrors: { model: expect.anything() } });
    expect(missing.message).toMatch(/Ele oferece: qwen3:14b, llama3\.2:latest\./);
    expect(await prisma.aiCredential.count()).toBe(0);

    // Desligado agora não impede o cadastro: o computador pode ligar depois.
    setEnv({ ...fakeAiEnv(fake.origin), AI_LOCAL_HOSTS: "127.0.0.1:9" });
    const off = await server({ baseUrl: "127.0.0.1:9" });
    expect(off).toMatchObject({ ok: true, message: expect.stringMatching(/^Servidor salvo, mas a conferência não terminou: Nada respondeu/) });
    const id = await analyze();
    expect(await task(id)).toMatchObject({ status: "QUEUED", attempts: 0, error: expect.stringMatching(/Nada respondeu no endereço/) });
  });

  it("a chave guardada nunca vai para outro servidor", async () => {
    ai.server.key = "chave-do-servidor";
    expect(await server({ apiKey: "chave-do-servidor" })).toMatchObject({ ok: true });
    const other = await startFakeAi();
    try {
      setEnv({ ...fakeAiEnv(fake.origin), AI_LOCAL_HOSTS: `${new URL(fake.origin).host},${new URL(other.origin).host}` });
      const moved = await server({ baseUrl: other.origin });
      expect(moved).toMatchObject({ ok: false, fieldErrors: { apiKey: ["Digite de novo"] } });
      await loadModelsAction(form({ provider: "compatible", baseUrl: other.origin }));
      expect(other.ai().calls.map((c) => c.auth)).toEqual([null]);
      // No mesmo servidor, a lista usa a chave guardada.
      ai.calls.length = 0;
      expect(await loadModelsAction(form({ provider: "compatible", baseUrl: fake.origin }))).toMatchObject({ ok: true });
      expect(ai.calls.map((c) => c.auth)).toEqual(["chave-do-servidor"]);
    } finally {
      await other.close();
    }
  });

  it("contexto pequeno: o pedido que não cabe segue para o próximo provedor e a tela explica", async () => {
    ai.server.context = 2_048;
    expect((await server()).message).toMatch(/OLLAMA_CONTEXT_LENGTH=16000/);
    ai.calls.length = 0;
    const id = await analyze();
    expect(await task(id)).toMatchObject({ status: "FAILED", error: expect.stringMatching(/contexto de 2\.048 do seu modelo; aumente o contexto/) });
    expect(ai.chats("server")).toHaveLength(0);

    await save("groq", FIELDS.groq);
    expect(await task(await analyze())).toMatchObject({ status: "DONE" });
    expect(await used()).toEqual(["groq:ok"]);
  });

  it("servidor pago por uso precisa do preço, que entra no limite do mês", async () => {
    expect(await server({ plan: "paid" })).toMatchObject({ ok: false, fieldErrors: { priceInput: expect.anything() } });
    expect(await server({ plan: "paid", priceInput: "0,5", priceOutput: "1,5" })).toMatchObject({ ok: true });
    await analyze();
    const call = await prisma.aiCall.findFirstOrThrow();
    expect(call.free).toBe(false);
    expect(call.costMicroUsd).toBe(Math.ceil(call.inputTokens * 0.5 + call.outputTokens * 1.5));
  });
});

describe("ordem e pausa", () => {
  it("as tarefas seguem a ordem que a pessoa arrastou; o provedor pausado não recebe nada", async () => {
    await save("groq", FIELDS.groq);
    await save("cloudflare", FIELDS.cloudflare);
    await analyze();
    await saveProviderOrderAction(["cloudflare", "groq", "invasor"]);
    expect((await getAiSettings(userId)).providerOrder).toEqual(["cloudflare", "groq"]);
    expect((await aiProviderPageData(userId)).configured.map((v) => v.provider)).toEqual(["cloudflare", "groq"]);
    await analyze();
    expect(await pauseAiProviderAction(undefined, form({ provider: "cloudflare", pause: "1" }))).toMatchObject({ ok: true, message: "Pausado: as tarefas seguem com os outros provedores." });
    await analyze();
    expect(await used()).toEqual(["groq:ok", "cloudflare:ok", "groq:ok"]);
    // Salvar os limites não mexe na ordem.
    await saveAiSettingsAction(undefined, form({ monthlyLimit: "3,5", autoAnalysisDailyMax: "10" }));
    expect(await getAiSettings(userId)).toMatchObject({ monthlyLimitMicroUsd: 3_500_000, providerOrder: ["cloudflare", "groq"] });
  });

  it("tudo pausado: nada roda, a tela diz o motivo e, na volta, a tarefa pode ser retomada", async () => {
    await save("groq", FIELDS.groq);
    const { match } = await makeJob(profileId);
    const { id } = await enqueueTask({ userId, profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    expect((await pauseAiProviderAction(undefined, form({ provider: "groq", pause: "1" })))!.message).toMatch(/nada de IA roda/);
    await processTask(id, { deadline: Date.now() + 280_000 });
    expect(await task(id)).toMatchObject({ status: "FAILED", error: expect.stringMatching(/pausados/) });
    expect(await aiAccess(userId, profileId)).toMatchObject({ ok: false, reason: "no_provider", message: expect.stringMatching(/pausados/) });
    expect(ai.chats("groq")).toHaveLength(0);
    await pauseAiProviderAction(undefined, form({ provider: "groq", pause: "0" }));
    expect(await aiAccess(userId, profileId)).toEqual({ ok: true });
    expect(await prisma.auditLog.count({ where: { userId, action: { in: ["ai.credential.pause", "ai.credential.resume"] } } })).toBe(2);
  });
});

describe("cota esgotada", () => {
  it("o provedor fica de fora até a cota voltar, sem gastar chamadas à toa", async () => {
    await save("cloudflare", FIELDS.cloudflare);
    await save("groq", FIELDS.groq);
    ai.trouble.cloudflare = "quota";
    expect(await task(await analyze())).toMatchObject({ status: "DONE" });
    expect(await task(await analyze())).toMatchObject({ status: "DONE" });
    expect(await used()).toEqual(["cloudflare:rate_limit", "groq:ok", "groq:ok"]);
    const until = (await row("cloudflare"))!;
    expect(until.cooldownModel).toBeNull();
    expect(Math.abs(until.cooldownUntil!.getTime() - Date.now() - untilUtcMidnight() - 60_000)).toBeLessThan(30_000);
    const views = (await aiProviderPageData(userId)).configured;
    expect(views.find((v) => v.provider === "cloudflare")!.status!.quotaBack).toMatch(/21:01$/);

    // A cota do Groq é por modelo: os outros modelos dele continuam valendo.
    ai.trouble.groq = "quota";
    await analyze();
    expect(await row("groq")).toMatchObject({ cooldownModel: "openai/gpt-oss-120b" });
    // Conferir de novo com o provedor zera a espera.
    ai.trouble = {};
    expect(await testAiCredentialAction(undefined, form({ provider: "cloudflare" }))).toMatchObject({ ok: true });
    expect((await row("cloudflare"))!.cooldownUntil).toBeNull();
  });

  it("com todos sem cota, a tarefa espera a primeira que voltar e não gasta tentativas", async () => {
    await save("cloudflare", FIELDS.cloudflare);
    await save("groq", FIELDS.groq);
    ai.trouble = { cloudflare: "quota", groq: "quota" };
    const id = await analyze();
    const waiting = await task(id);
    expect(waiting).toMatchObject({ status: "QUEUED", attempts: 0 });
    // O Groq pediu 2 horas; a Cloudflare só volta na virada do dia em UTC.
    const expected = Math.min(7_200_000, untilUtcMidnight() + 60_000);
    expect(Math.abs(waiting.nextAttemptAt.getTime() - Date.now() - expected)).toBeLessThan(30_000);
    expect(waiting.error).toMatch(/cota gratuita de hoje da Cloudflare acabou/);

    // Um provedor novo destrava a fila na hora.
    const added = await save("openrouter", FIELDS.openrouter);
    expect(added.message).toBe("OpenRouter: chave aceita. 1 tarefa que esperava volta a rodar agora.");
    await flush();
    expect(await task(id)).toMatchObject({ status: "DONE", error: null });
    expect((await used()).at(-1)).toBe("openrouter:ok");
  });

  it("conta os pedidos e os neurônios usados hoje, sem os que foram recusados por falta de cota", async () => {
    await save("groq", FIELDS.groq);
    await save("cloudflare", FIELDS.cloudflare);
    const call = (provider: string, model: string, over: object = {}) => ({ userId, task: "analysis", provider, model, status: "ok", free: true, inputTokens: 4_000, outputTokens: 1_000, ...over });
    await prisma.aiCall.createMany({
      data: [
        call("groq", "openai/gpt-oss-120b"),
        call("groq", "openai/gpt-oss-120b", { status: "error", errorKind: "invalid_output" }),
        call("groq", "openai/gpt-oss-120b", { status: "error", errorKind: "rate_limit" }),
        call("groq", "openai/gpt-oss-20b"),
        call("groq", "openai/gpt-oss-120b", { createdAt: new Date(Date.now() - 26 * 3_600_000) }),
        call("cloudflare", "@cf/openai/gpt-oss-120b"),
        call("cloudflare", "@cf/openai/gpt-oss-120b"),
      ],
    });
    const today = Object.fromEntries((await aiProviderPageData(userId)).configured.map((v) => [v.provider, v.status!.today]));
    expect(today.groq).toMatchObject({ used: 2, max: 100, unit: "requests", model: "GPT-OSS 120B" });
    expect(today.cloudflare).toMatchObject({ used: Math.round(neuronsOf("@cf/openai/gpt-oss-120b", 8_000, 2_000)!), max: 10_000, unit: "neurons" });
  });
});

describe("agendador, exportação e formato", () => {
  it("o agendador retoma a tarefa quando o servidor da pessoa volta", async () => {
    await server();
    ai.trouble.server = "down";
    const id = await analyze();
    expect(await task(id)).toMatchObject({ status: "QUEUED", attempts: 0 });
    ai.trouble = {};
    await prisma.aiTask.update({ where: { id }, data: { nextAttemptAt: new Date() } });
    const { ai: summary } = await runTick({ budgetMs: 200_000 });
    expect(summary).toMatchObject({ processed: 1, pending: 0 });
    expect(await task(id)).toMatchObject({ status: "DONE" });
  });

  it("a exportação traz os ajustes dos provedores, sem a chave", async () => {
    await save("cloudflare", FIELDS.cloudflare);
    await server();
    await saveProviderOrderAction(["compatible", "cloudflare"]);
    const exported = JSON.stringify(await exportAccountData(userId, META));
    expect(exported).toContain(FAKE_ACCOUNT);
    expect(exported).toContain('"providerOrder":["compatible","cloudflare"]');
    expect(exported).not.toContain(FAKE_KEYS.cloudflare);
    expect(exported).not.toContain((await row("cloudflare"))!.secretEnc);
  });

  it("sem espaço em nenhum provedor, a falha diz o que cada um não comporta", async () => {
    await save("groq", FIELDS.groq);
    ai.server.context = 4_096;
    await server();
    const big = runStructured({ userId, profileId, taskId: null, kind: "documents", system: "regras", prompt: "x".repeat(30_000), schemaName: "teste", schema: z.object({ ok: z.boolean() }), maxOutputTokens: 2_000 });
    await expect(big).rejects.toBeInstanceOf(AiFailedError);
    await expect(big).rejects.toThrow(/Groq: .*8 mil por minuto.* · .*contexto de 4\.096 do seu modelo/);
    expect((await processDueTasks({ deadline: Date.now() + 280_000 })).processed).toBe(0);
  });
});
