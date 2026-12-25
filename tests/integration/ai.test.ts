import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { calculateAge } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import type { RequirementResult } from "@/modules/ai/analysis/scoring";
import { latestAnalysis } from "@/modules/ai/analysis/service";
import { monthUsage } from "@/modules/ai/budget";
import { AI_PROVIDERS, type AiProvider } from "@/modules/ai/catalog";
import { aiAccess, grantAiConsent, revokeAiConsent } from "@/modules/ai/consent";
import { aiCredentialStatus, loadAiCredentials, saveAiCredential } from "@/modules/ai/credentials";
import { AiAccessError } from "@/modules/ai/errors";
import { AiFailedError, runStructured } from "@/modules/ai/gateway";
import { MAX_ATTEMPTS, PATIENCE_MS, cancelTask, enqueueAutoAnalyses, enqueueTask, processDueTasks, processTask, retryTask } from "@/modules/ai/queue";
import { effectiveRoute, getAiSettings, saveAiSettings } from "@/modules/ai/settings";
import type { AnswerReport } from "@/modules/ai/tasks/answers";
import type { LetterReport } from "@/modules/ai/tasks/letter";
import type { TailoredReport } from "@/modules/ai/tasks/tailored";
import type { TermsResult } from "@/modules/ai/tasks/terms";
import { AiProviderError, type AdapterRequest, type AdapterResponse, type ProviderAdapter } from "@/modules/ai/types";
import { createOperation } from "@/modules/operations/service";
import { evaluationData, evaluatorFor } from "@/modules/opportunities/evaluations";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import type { CollectionKind } from "@/modules/profiles/fields";
import { createProfile, saveGuardian, updatePersonal } from "@/modules/profiles/profile-service";
import { createProfileSchema } from "@/modules/profiles/schemas";
import { normalizeResumeConfig } from "@/modules/resumes/config";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { jobOperation, META, exportedAccount, makeUser, personalInput, resetDatabase } from "./helpers";

/**
 * Inteligência artificial de ponta a ponta no banco de testes. Os provedores são trocados por
 * adaptadores falsos (setAdapterForTests): nenhum teste chama uma API de IA de verdade.
 */

const GROQ_KEY = `gsk_${"t".repeat(40)}`;
const OPENROUTER_KEY = `sk-or-v1-${"o".repeat(40)}`;

type Handler = (req: AdapterRequest) => AdapterResponse | Promise<AdapterResponse>;

/** Provedor falso: anota cada pedido e responde com o handler. */
function stubProvider(provider: AiProvider, handler: Handler): AdapterRequest[] {
  const calls: AdapterRequest[] = [];
  const adapter: ProviderAdapter = {
    async complete(req) {
      calls.push(req);
      return handler(req);
    },
    async verifyKey() {},
  };
  setAdapterForTests(provider, adapter);
  return calls;
}

const reply = (data: unknown, over: Partial<AdapterResponse> = {}): AdapterResponse => ({
  text: JSON.stringify(data),
  inputTokens: 1_000,
  outputTokens: 500,
  reportedCostMicroUsd: null,
  servedModels: ["openai/gpt-oss-120b"],
  iterations: [],
  ...over,
});

const run = (taskId: string) => processTask(taskId, { deadline: Date.now() + 280_000 });

interface Fixture {
  userId: string;
  profileId: string;
  ids: { react: string; ts: string; python: string; exp: string; project: string; edu: string };
}

async function setup(opts: { consent?: boolean; credential?: boolean; birthDate?: string; email?: string } = {}): Promise<Fixture> {
  const userId = await makeUser(opts.email ?? "ia@example.com");
  const profile = await createProfile(
    userId,
    createProfileSchema.parse({
      label: "Perfil de teste",
      relation: "SELF",
      fullName: "Ana Beatriz Teste",
      birthDate: opts.birthDate ?? "2000-05-10",
      countryOfResidence: "BR",
      state: "MG",
      city: "Belo Horizonte",
      nationalities: ["BR", "IT"],
    }),
    META,
  );
  const profileId = profile.id;
  await updatePersonal(
    userId,
    profileId,
    personalInput({
      birthDate: opts.birthDate ?? "2000-05-10",
      linkedinUrl: "linkedin.com/in/ana-teste-farol",
      headline: "Desenvolvedora front-end em formação",
      summary: "Estudante de computação. Contato: ana.contato@example.com.",
    }),
    META,
  );
  const add = async (kind: CollectionKind, raw: Record<string, unknown>) => {
    const r = await saveCollectionItem({ userId, profileId, kind, itemId: null, raw, meta: META });
    if (!r.ok) throw new Error(`${kind}: ${r.message} ${JSON.stringify(r.fieldErrors)}`);
    return r.id;
  };
  const react = await add("skill", { name: "React", category: "TECHNOLOGY", group: "Front-end", status: "PRACTICED", level: "INTERMEDIATE" });
  const ts = await add("skill", { name: "TypeScript", category: "TECHNOLOGY", group: "Front-end", status: "PRACTICED" });
  const python = await add("skill", { name: "Python", category: "TECHNOLOGY", group: "Back-end", status: "LEARNING" });
  const exp = await add("experience", {
    type: "INTERNSHIP",
    title: "Estagiária de Desenvolvimento",
    organization: "Empresa Alfa",
    startDate: "2024-03",
    isCurrent: true,
    description: "Desenvolvimento de telas do sistema interno.",
    highlights: ["Criei telas em React e TypeScript", "Reduzi o tempo de carregamento em 40%"],
    technologies: ["React", "TypeScript"],
    skillIds: [react, ts],
  });
  const project = await add("project", {
    name: "Farolete",
    kind: "PERSONAL",
    isOngoing: true,
    isLive: false,
    description: "Aplicativo de estudos.",
    highlights: ["Painel com gráficos"],
    technologies: ["Node.js", "PostgreSQL"],
    skillIds: [],
  });
  const edu = await add("education", {
    level: "GRADUACAO",
    status: "IN_PROGRESS",
    institution: "Universidade Gama",
    course: "Ciência da Computação",
    startDate: "2023-02",
    endDate: "2027-12",
    highlights: [],
  });
  await add("language", { language: "en", level: "B1" });
  if (opts.credential !== false) await saveAiCredential(userId, "groq", GROQ_KEY, { plan: "free" }, { status: "ok" });
  if (opts.consent !== false) await grantAiConsent(userId, profileId, META);
  return { userId, profileId, ids: { react, ts, python, exp, project, edu } };
}

let counter = 0;
async function makeMatch(profileId: string, over: { title?: string; description?: string; remoteScope?: string[]; firstMatchedAt?: Date } = {}) {
  const n = ++counter;
  const o = await prisma.opportunity.create({
    data: {
      source: "remotive",
      externalId: `vaga-${n}`,
      url: `https://example.com/vagas/${n}`,
      title: over.title ?? "Estágio em Desenvolvimento Front-end",
      company: "Empresa Beta",
      locationText: "Remoto (Brasil)",
      countryCodes: ["BR"],
      remoteScope: over.remoteScope ?? ["BR"],
      workMode: "REMOTE",
      contractType: "INTERNSHIP",
      category: "INTERNSHIP",
      seniority: "INTERN",
      language: "pt",
      description: over.description ?? "Buscamos estagiária(o) para desenvolver interfaces com React e TypeScript. Desejável: Kubernetes. Inglês intermediário.",
      dedupKey: `dedup-${n}`,
      contentHash: `hash-${n}`,
    },
  });
  return prisma.opportunityMatch.create({
    data: { profileId, opportunityId: o.id, ...evaluationData(evaluatorFor(await eligibilityContextFor(profileId))(o)), firstMatchedAt: over.firstMatchedAt ?? new Date() },
  });
}

const ANALYSIS = {
  summary: "Estágio remoto em front-end com React e TypeScript.",
  role: "Estagiário de front-end",
  seniority: "intern",
  minYearsExperience: 0,
  education: { level: "bachelor", area: "Computação", required: false },
  languages: [{ code: "en", level: "intermediate", required: true }],
  requirements: [
    { text: "React", kind: "skill", importance: "required", terms: ["React"], evidence: ["S1", "E1"], assessment: "met", note: "O perfil usa React no estágio." },
    { text: "TypeScript", kind: "skill", importance: "required", terms: ["TypeScript"], evidence: ["S2", "S99"], assessment: "met", note: "" },
    { text: "Kubernetes", kind: "skill", importance: "preferred", terms: ["Kubernetes"], evidence: ["E1"], assessment: "met", note: "Experiência com Kubernetes em produção." },
    { text: "Inglês intermediário", kind: "language", importance: "required", terms: ["en"], evidence: ["L1"], assessment: "met", note: "" },
  ],
  attention: ["Exige 10 anos de Terraform.", "Vaga remota para o Brasil."],
};

beforeEach(async () => {
  await resetDatabase();
});
afterEach(() => {
  for (const p of AI_PROVIDERS) setAdapterForTests(p, null);
});

describe("acesso à IA", () => {
  it("sem autorização do perfil, nada é enviado", async () => {
    const f = await setup({ consent: false });
    const match = await makeMatch(f.profileId);
    expect(await aiAccess(f.userId, f.profileId)).toMatchObject({ ok: false, reason: "no_consent" });
    await expect(enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id })).rejects.toBeInstanceOf(AiAccessError);
    expect(await prisma.aiTask.count()).toBe(0);
  });

  it("sem chave de provedor, nada é enviado", async () => {
    const f = await setup({ credential: false });
    expect(await aiAccess(f.userId, f.profileId)).toMatchObject({ ok: false, reason: "no_provider", message: expect.stringMatching(/^Cadastre um provedor/) });
  });

  it("perfil de menor exige a autorização do responsável", async () => {
    const birth = new Date();
    birth.setUTCFullYear(birth.getUTCFullYear() - 16);
    const f = await setup({ birthDate: birth.toISOString().slice(0, 10) });
    expect(await aiAccess(f.userId, f.profileId)).toMatchObject({ ok: false, reason: "minor_without_guardian" });
    await saveGuardian(f.userId, f.profileId, { guardianName: "Responsável Teste", guardianContact: null, consent: true }, META);
    expect(await aiAccess(f.userId, f.profileId)).toEqual({ ok: true });
  });

  it("revogar a autorização cancela o que está na fila", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply(ANALYSIS));
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id }, META);
    expect(await revokeAiConsent(f.userId, f.profileId, META)).toBe(1);
    await run(task.id);
    expect(calls).toHaveLength(0);
    expect(await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: "CANCELED" });
  });

  it("a chave nunca volta para a tela nem sai na exportação", async () => {
    const f = await setup();
    const [view] = await aiCredentialStatus(f.userId);
    expect(view).toMatchObject({ provider: "groq", hint: "…tttt", settings: { plan: "free", model: "openai/gpt-oss-120b" } });
    expect(JSON.stringify(view)).not.toContain(GROQ_KEY);
    const row = await prisma.aiCredential.findFirstOrThrow({ where: { userId: f.userId } });
    expect(row.secretEnc).not.toContain(GROQ_KEY);
    expect((await loadAiCredentials(f.userId))[0]!.apiKey).toBe(GROQ_KEY);
    const exported = JSON.stringify(await exportedAccount(f.userId));
    expect(exported).not.toContain(GROQ_KEY);
    expect(exported).not.toContain(row.secretEnc);
    expect(exported).toContain('"provider":"groq"');
  });
});

describe("análise de compatibilidade", () => {
  it("só dados profissionais vão para a IA; a nota é do código e o uso fica registrado", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply(ANALYSIS));
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id }, META);
    await run(task.id);

    const done = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(done).toMatchObject({ status: "DONE", attempts: 1, error: null });

    // Minimização: nada de nome, contatos, endereço, nascimento, cidade, nacionalidades ou links.
    expect(calls).toHaveLength(1);
    const sent = `${calls[0]!.system}\n${calls[0]!.prompt}`;
    for (const secret of ["Ana Beatriz", "ana.contato@example.com", "98888", "Rua Exemplo", "Belo Horizonte", "linkedin", "2000-05-10", "10/05/2000", "Itália", "italian"])
      expect(sent).not.toContain(secret);
    expect(sent).not.toMatch(/\bMG\b|\bIT\b/);
    expect(sent).toContain("[e-mail]");
    expect(sent).toContain("[S1] React");
    expect(calls[0]).toMatchObject({ provider: "groq", model: "openai/gpt-oss-120b", effort: "low", apiKey: GROQ_KEY });

    const analysis = await prisma.matchAnalysis.findFirstOrThrow({ where: { matchId: match.id } });
    const reqs = analysis.requirements as unknown as RequirementResult[];
    expect(reqs[1]!.evidence.map((e) => e.alias)).toEqual(["S2"]);
    // A IA disse "atende" para Kubernetes citando o estágio, que não menciona Kubernetes.
    expect(reqs[2]).toMatchObject({ status: "missing", aiAssessment: "met", note: "" });
    // Inglês: perfil B1 e a vaga pede intermediário (B1).
    expect(reqs[3]).toMatchObject({ status: "met" });
    expect((analysis.extraction as { attention: string[] }).attention).toEqual(["Vaga remota para o Brasil."]);
    expect(analysis).toMatchObject({ provider: "groq", model: "openai/gpt-oss-120b" });

    const updated = await prisma.opportunityMatch.findUniqueOrThrow({ where: { id: match.id } });
    expect(updated.aiScore).toBe(analysis.score);
    expect(updated.aiRecommendation).toBe(analysis.recommendation);
    expect(updated.aiAnalyzedAt).not.toBeNull();

    const call = await prisma.aiCall.findFirstOrThrow({ where: { taskId: task.id } });
    expect(call).toMatchObject({ provider: "groq", model: "openai/gpt-oss-120b", status: "ok", inputTokens: 1_000, outputTokens: 500, costMicroUsd: 0, free: true, reservedMicroUsd: 0 });
    expect(call.latencyMs).not.toBeNull();
  });

  it("a análise fica desatualizada quando o perfil muda", async () => {
    const f = await setup();
    stubProvider("groq", () => reply(ANALYSIS));
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    await run(task.id);
    expect((await latestAnalysis(f.userId, match.id))!.stale).toBe(false);
    await saveCollectionItem({ userId: f.userId, profileId: f.profileId, kind: "skill", itemId: null, raw: { name: "Kubernetes", category: "TECHNOLOGY", status: "LEARNING" }, meta: META });
    expect((await latestAnalysis(f.userId, match.id))!.stale).toBe(true);
  });
});

describe("fila, rotas e limites", () => {
  it("o mesmo pedido não entra duas vezes na fila", async () => {
    const f = await setup();
    const match = await makeMatch(f.profileId);
    const a = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    const b = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    expect(b).toEqual({ id: a.id, existing: true });
    expect(await cancelTask(f.userId, a.id, META)).toBe(true);
    expect(await cancelTask(f.userId, a.id, META)).toBe(false);
    const c = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    expect(c.existing).toBe(false);
  });

  it("se um provedor falha, o próximo da rota responde", async () => {
    const f = await setup();
    await saveAiCredential(f.userId, "openrouter", OPENROUTER_KEY, { model: "meta/modelo:free" }, { status: "ok" });
    const groq = stubProvider("groq", () => {
      throw new AiProviderError("unavailable", "fora do ar", { status: 503 });
    });
    const openrouter = stubProvider("openrouter", () => reply(ANALYSIS, { servedModels: ["meta/modelo:free"] }));
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    await run(task.id);
    expect(groq).toHaveLength(1);
    expect(openrouter).toHaveLength(1);
    expect(await prisma.matchAnalysis.findFirstOrThrow({ where: { matchId: match.id } })).toMatchObject({ provider: "openrouter", model: "meta/modelo:free" });
    const calls = await prisma.aiCall.findMany({ where: { taskId: task.id }, orderBy: { createdAt: "asc" } });
    expect(calls.map((c) => [c.provider, c.status, c.errorKind])).toEqual([
      ["groq", "error", "unavailable"],
      ["openrouter", "ok", null],
    ]);
  });

  it("limite por minuto: a tarefa volta para a fila sem gastar tentativas e desiste só depois de dois dias", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => {
      throw new AiProviderError("rate_limit", "limite por minuto", { status: 429, retryAfterMs: 20_000 });
    });
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    const before = Date.now();
    await run(task.id);
    const queued = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(queued).toMatchObject({ status: "QUEUED", attempts: 0 });
    expect(queued.error).toMatch(/Groq/);
    expect(queued.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 19_000);
    // Ainda não venceu: o agendador não pega.
    await run(task.id);
    expect(calls).toHaveLength(1);

    // Passados os dois dias de paciência, valem as tentativas contadas.
    await prisma.aiTask.update({ where: { id: task.id }, data: { attempts: MAX_ATTEMPTS - 1, createdAt: new Date(Date.now() - PATIENCE_MS - 1_000), nextAttemptAt: new Date(Date.now() - 1_000) } });
    await processDueTasks({ deadline: Date.now() + 280_000 });
    const failed = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toMatch(/desisti depois de 5 tentativas/);

    // Tentar de novo zera as tentativas.
    expect(await retryTask(f.userId, task.id)).toBe(task.id);
    expect(await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: "QUEUED", attempts: 0, error: null });
  });

  it("resposta fora do formato: uma nova tentativa e depois falha", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply("não é o formato", { text: "isto não é JSON" }));
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    await run(task.id);
    expect(calls).toHaveLength(2);
    expect(await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: "FAILED" });
    const rows = await prisma.aiCall.findMany({ where: { taskId: task.id } });
    expect(rows.map((r) => r.errorKind)).toEqual(["invalid_output", "invalid_output"]);
  });

  it("chave recusada fica marcada e sai da rota", async () => {
    const f = await setup();
    stubProvider("groq", () => {
      throw new AiProviderError("auth", "invalid api key", { status: 401 });
    });
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
    await run(task.id);
    expect(await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.aiCredential.findFirstOrThrow({ where: { userId: f.userId } })).toMatchObject({ lastStatus: "invalid_key" });
    expect(await aiAccess(f.userId, f.profileId)).toMatchObject({ ok: false, reason: "no_provider", message: expect.stringMatching(/recusou a sua chave/) });
  });

  it("plano pago: o custo é registrado e o limite mensal é respeitado", async () => {
    const f = await setup();
    await saveAiCredential(f.userId, "groq", GROQ_KEY, { plan: "paid" }, { status: "ok" });
    const calls = stubProvider("groq", () => reply(ANALYSIS));
    const first = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: (await makeMatch(f.profileId)).id });
    await run(first.id);
    const call = await prisma.aiCall.findFirstOrThrow({ where: { taskId: first.id } });
    // GPT-OSS 120B no Groq: US$ 0,33 por milhão de entrada e US$ 0,71 por milhão de saída.
    expect(call).toMatchObject({ free: false, costMicroUsd: 330 + 355 });
    expect(await monthUsage(f.userId)).toMatchObject({ spentMicroUsd: 685, reservedMicroUsd: 0, calls: 1 });

    await saveAiSettings(f.userId, { monthlyLimitMicroUsd: 1_000 });
    const second = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "MATCH_ANALYSIS", matchId: (await makeMatch(f.profileId)).id });
    await run(second.id);
    expect(calls).toHaveLength(1);
    const failed = await prisma.aiTask.findUniqueOrThrow({ where: { id: second.id } });
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toMatch(/Limite mensal de IA atingido/);
    expect(await prisma.notification.count({ where: { userId: f.userId, type: "ai" } })).toBe(1);
  });

  it("plano gratuito do Groq: pedido grande demais nem é enviado", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply({ ok: true }));
    await expect(
      runStructured({
        userId: f.userId,
        profileId: f.profileId,
        taskId: null,
        kind: "terms",
        system: "regras",
        prompt: "x".repeat(30_000),
        schemaName: "teste",
        schema: z.object({ ok: z.boolean() }),
        maxOutputTokens: 1_000,
      }),
    ).rejects.toBeInstanceOf(AiFailedError);
    expect(calls).toHaveLength(0);
    expect(await prisma.aiCall.count()).toBe(0);
  });

  it("configurações: limites aplicados e rota só com provedores que têm chave", async () => {
    const f = await setup();
    const saved = await saveAiSettings(f.userId, {
      monthlyLimitMicroUsd: 10 ** 12,
      autoAnalysisDailyMax: 999,
      routes: {
        analysis: [
          { provider: "openrouter", model: "meta/modelo:free" },
          { provider: "inexistente" as AiProvider, model: "x" },
          { provider: "openrouter", model: "meta/modelo:free" },
        ],
      },
    });
    expect(saved).toMatchObject({ monthlyLimitMicroUsd: 500_000_000, autoAnalysisDailyMax: 50 });
    expect(saved.routes.analysis).toEqual([{ provider: "openrouter", model: "meta/modelo:free" }]);
    const settings = await getAiSettings(f.userId);
    const creds = await loadAiCredentials(f.userId);
    // Sem chave do OpenRouter, a rota escolhida não vale e entram os provedores com chave.
    expect(effectiveRoute("analysis", settings, creds)).toEqual([{ provider: "groq", model: "openai/gpt-oss-120b" }]);
    await saveAiCredential(f.userId, "openrouter", OPENROUTER_KEY, { model: "meta/modelo:free" }, { status: "ok" });
    expect(effectiveRoute("analysis", settings, await loadAiCredentials(f.userId))).toEqual([{ provider: "openrouter", model: "meta/modelo:free" }]);
  });

  it("análise automática: só vagas novas sem impedimento, dentro do limite diário", async () => {
    const f = await setup();
    await saveAiSettings(f.userId, { autoAnalysis: true, autoAnalysisDailyMax: 2 });
    await makeMatch(f.profileId, { remoteScope: ["US"] });
    await makeMatch(f.profileId, { firstMatchedAt: new Date(Date.now() - 10 * 86_400_000) });
    const a = await makeMatch(f.profileId);
    const b = await makeMatch(f.profileId);
    await makeMatch(f.profileId);
    expect(await enqueueAutoAnalyses()).toBe(2);
    const tasks = await prisma.aiTask.findMany({ where: { origin: "AUTO" } });
    expect(tasks).toHaveLength(2);
    expect(tasks.every((t) => t.type === "MATCH_ANALYSIS")).toBe(true);
    expect(tasks.map((t) => t.matchId)).not.toContain(undefined);
    expect([a.id, b.id].some((id) => tasks.some((t) => t.matchId === id))).toBe(true);
    // Limite do dia já usado.
    expect(await enqueueAutoAnalyses()).toBe(0);
    // Sem autorização do perfil, nada.
    await revokeAiConsent(f.userId, f.profileId, META);
    await prisma.aiTask.deleteMany();
    expect(await enqueueAutoAnalyses()).toBe(0);
  });
});

describe("currículo personalizado", () => {
  const OUTPUT = (ids: { a: string }) => ({
    headline: "Desenvolvedora sênior de front-end",
    summary:
      "Estudante de computação com estágio em front-end. No estágio, criei telas em React e TypeScript. Tenho experiência com Kubernetes em produção.",
    skillOrder: ["S2", "S1", "S99"],
    projectOrder: ["P1"],
    certificationOrder: [],
    hide: ["P1", "E1"],
    items: [
      {
        ref: ids.a,
        title: "",
        description: "",
        highlights: ["Criei telas em React e TypeScript para o sistema interno", "Configurei clusters Kubernetes em produção"],
      },
    ],
    skillGroups: [],
    changes: ["Resumo voltado para front-end", "Competências reordenadas"],
  });

  it("cria uma versão nova, conferida, sem tocar no currículo principal nem no perfil", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply(OUTPUT({ a: "E1" })));
    const match = await makeMatch(f.profileId);
    const master = await prisma.resume.findFirstOrThrow({ where: { profileId: f.profileId, kind: "MASTER" } });
    const masterVersions = await prisma.resumeVersion.count({ where: { resumeId: master.id } });
    const skillsBefore = await prisma.skill.findMany({ where: { profileId: f.profileId }, orderBy: { id: "asc" } });

    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "TAILORED_RESUME", matchId: match.id, params: { language: "pt-BR" } });
    await run(task.id);
    const done = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(done.status).toBe("DONE");
    expect(calls[0]!.prompt).not.toContain("Ana Beatriz");

    const resumeId = (done.result as { resumeId: string }).resumeId;
    const tailored = await prisma.resume.findUniqueOrThrow({ where: { id: resumeId } });
    expect(tailored).toMatchObject({ kind: "TAILORED", matchId: match.id, baseResumeId: master.id, language: "pt-BR" });
    const config = normalizeResumeConfig(tailored.config);
    // O título "sênior" e a frase sobre Kubernetes não se sustentam no perfil: saíram.
    expect(config.headline).toBeNull();
    expect(config.summary).toBe("Estudante de computação com estágio em front-end. No estágio, criei telas em React e TypeScript.");
    expect(config.itemTexts[f.ids.exp]).toEqual({ highlights: ["Criei telas em React e TypeScript para o sistema interno"] });
    expect(config.itemOrder.skills!.slice(0, 2)).toEqual([f.ids.ts, f.ids.react]);
    // Esconder o único projeto deixaria a seção vazia; experiências nunca são escondidas.
    expect(config.hiddenItems).toEqual([]);

    const report = tailored.aiReport as unknown as TailoredReport;
    expect(report.removed.map((r) => r.where)).toEqual(expect.arrayContaining(["Título profissional", "Resumo"]));
    expect(report.removed.some((r) => r.text.includes("Kubernetes") && r.where.startsWith("Estagiária de Desenvolvimento"))).toBe(true);
    expect(report).toMatchObject({ provider: "groq", model: "openai/gpt-oss-120b", free: true, baseResumeId: master.id });
    expect(await prisma.resumeVersion.count({ where: { resumeId, origin: "AI_TAILORED" } })).toBe(1);

    // O principal e o perfil continuam iguais.
    const masterAfter = await prisma.resume.findUniqueOrThrow({ where: { id: master.id } });
    expect(masterAfter.config).toEqual(master.config);
    expect(await prisma.resumeVersion.count({ where: { resumeId: master.id } })).toBe(masterVersions);
    expect(await prisma.skill.findMany({ where: { profileId: f.profileId }, orderBy: { id: "asc" } })).toEqual(skillsBefore);
    const exp = await prisma.experience.findUniqueOrThrow({ where: { id: f.ids.exp } });
    expect(exp.highlights).toEqual(["Criei telas em React e TypeScript", "Reduzi o tempo de carregamento em 40%"]);
  });
});

describe("carta de apresentação", () => {
  it("frases sem base no perfil saem, e a assinatura é posta pelo código", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () =>
      reply({
        greeting: "Olá, equipe da Empresa Beta,",
        paragraphs: [
          "Tenho interesse no estágio em front-end da Empresa Beta.",
          "No estágio, criei telas em React e TypeScript. Também liderei uma equipe de 10 pessoas.",
          "Estou estudando Python para ampliar meus conhecimentos.",
        ],
        closing: "Atenciosamente, [nome]",
      }),
    );
    const match = await makeMatch(f.profileId);
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "COVER_LETTER", matchId: match.id, params: { language: "pt-BR" } });
    await run(task.id);
    const done = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(done.status).toBe("DONE");
    expect(`${calls[0]!.system}${calls[0]!.prompt}`).not.toMatch(/Ana Beatriz|ana\.contato/);

    const letter = await prisma.coverLetter.findUniqueOrThrow({ where: { id: (done.result as { letterId: string }).letterId } });
    expect(letter.body).toBe(
      [
        "Olá, equipe da Empresa Beta,",
        "Tenho interesse no estágio em front-end da Empresa Beta.",
        "No estágio, criei telas em React e TypeScript.",
        "Estou estudando Python para ampliar meus conhecimentos.",
        "Atenciosamente,",
        "Ana Beatriz Teste",
      ].join("\n\n"),
    );
    expect(letter.generatedBody).toBe(letter.body);
    const report = letter.report as unknown as LetterReport;
    expect(report.removed).toEqual([{ text: "Também liderei uma equipe de 10 pessoas.", reasons: ["o número 10 não aparece no perfil"] }]);
  });
});

describe("banco de respostas", () => {
  it("perguntas sobre dados sensíveis nunca vão para a IA", async () => {
    const f = await setup();
    const calls = stubProvider("groq", () => reply({ answer: "x", needsUserInput: false, missingInfo: [] }));
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "ANSWER_DRAFT", params: { question: "Qual é a sua raça ou cor?" } });
    await run(task.id);
    expect(calls).toHaveLength(0);
    const failed = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    expect(failed.status).toBe("FAILED");
    expect(failed.error).toMatch(/dados sensíveis/);
  });

  it("rascunho conferido: o que o perfil não sustenta sai e a resposta pede revisão", async () => {
    const f = await setup();
    stubProvider("groq", () =>
      reply({ answer: "Quero aplicar o que aprendi com React no estágio. Tenho certificação AWS.", needsUserInput: false, missingInfo: ["Disponibilidade de horário"] }),
    );
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "ANSWER_DRAFT", params: { question: "Por que você quer este estágio?", language: "pt-BR" } });
    await run(task.id);
    const done = await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } });
    const entry = await prisma.answerBankEntry.findUniqueOrThrow({ where: { id: (done.result as { entryId: string }).entryId } });
    expect(entry).toMatchObject({ origin: "AI", question: "Por que você quer este estágio?", answer: "Quero aplicar o que aprendi com React no estágio." });
    const report = entry.report as unknown as AnswerReport;
    expect(report.needsUserInput).toBe(true);
    expect(report.missingInfo).toEqual(["Disponibilidade de horário"]);
    expect(report.removed[0]!.reasons[0]).toMatch(/AWS/);
  });
});

describe("termos alternativos de busca", () => {
  it("a IA lê o objetivo e os critérios da operação, sem os dados pessoais escritos neles", async () => {
    const f = await setup();
    const age = calculateAge(new Date("2000-05-10T00:00:00Z"));
    const op = await createOperation(
      f.userId,
      f.profileId,
      jobOperation({
        name: "Estágio em Belo Horizonte",
        objective: `Sou Ana Beatriz Teste, tenho ${age} anos e quero um primeiro estágio com uma equipe em Belo Horizonte/MG. Fale comigo em ana.contato@example.com.`,
        areas: ["SOFTWARE"],
        contractTypes: ["INTERNSHIP"],
        excludedCountries: ["US"],
      }),
      { consent: false, meta: META },
    );
    const calls = stubProvider("groq", () => reply({ terms: [{ term: "Estágio em desenvolvimento", language: "pt", why: "Combina com o objetivo." }], exclude: [] }));
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "SEARCH_TERMS", params: { operationId: op.id }, dedupe: op.id });
    await run(task.id);
    const sent = calls[0]!.prompt.split("<operacao>")[1]!.split("</operacao>")[0]!.trim().split("\n");
    expect(sent).toEqual([
      "Nome: Estágio em [lugar]",
      "Objetivo, nas palavras da pessoa: Sou [nome], tenho [idade] e quero um primeiro estágio com uma equipe em [lugar]/[lugar]. Fale comigo em [e-mail].",
      "Áreas: Software e sistemas",
      "Termos atuais: (nenhum)",
      "Termos excluídos: (nenhum)",
      "Países: qualquer país, menos Estados Unidos",
      "Idiomas dos anúncios: português e inglês",
      "Níveis: qualquer",
      "Contratos: Estágio",
    ]);
  });

  it("sem repetir os termos atuais e sem excluir o que a operação busca", async () => {
    const f = await setup();
    const op = await createOperation(
      f.userId,
      f.profileId,
      jobOperation({ name: "Front-end", keywords: ["full stack", "desenvolvedor front-end"], notify: false }),
      { consent: false, meta: META },
    );
    const calls = stubProvider("groq", () =>
      reply({
        terms: [
          { term: "Frontend Developer", language: "EN", why: "Nome do cargo em inglês." },
          { term: "Full Stack", language: "en", why: "Já está na operação." },
          { term: "frontend developer", language: "en", why: "Repetido." },
          { term: '"Desenvolvedor React"', language: "pt", why: "Variação comum." },
        ],
        exclude: [
          { term: "Sênior", why: "Nível acima do perfil." },
          { term: "stack", why: "Faz parte de um termo da operação." },
          { term: "Frontend Developer", why: "Já sugerido." },
        ],
      }),
    );
    const task = await enqueueTask({ userId: f.userId, profileId: f.profileId, type: "SEARCH_TERMS", params: { operationId: op.id }, dedupe: op.id });
    await run(task.id);
    expect(calls[0]!.prompt).toContain("<operacao>");
    const result = (await prisma.aiTask.findUniqueOrThrow({ where: { id: task.id } })).result as unknown as TermsResult;
    expect(result.terms.map((t) => [t.term, t.language])).toEqual([
      ["Frontend Developer", "en"],
      ["Desenvolvedor React", "pt"],
    ]);
    expect(result.exclude.map((t) => t.term)).toEqual(["Sênior"]);
    // A operação só muda quando a pessoa escolhe os termos.
    expect((await prisma.searchOperation.findUniqueOrThrow({ where: { id: op.id } })).keywords).toEqual(["full stack", "desenvolvedor front-end"]);
  });
});
