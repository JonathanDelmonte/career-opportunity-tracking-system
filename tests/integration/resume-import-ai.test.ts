import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { grantAiConsent, revokeAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { AiProviderError, type AdapterRequest, type AdapterResponse } from "@/modules/ai/types";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { readResumeWithAi } from "@/modules/resumes/import/ai/read";
import type { ResumeReading } from "@/modules/resumes/import/ai/request";
import { applyImport, importPayloadSchema } from "@/modules/resumes/import/apply";
import { reviewItems } from "@/modules/resumes/import/items";
import { knownItems } from "@/modules/resumes/import/known";
import { parseResumeText } from "@/modules/resumes/import/parse";
import { META, makeProfile, makeUser, personalInput, resetDatabase } from "./helpers";

/** Leitura de currículo com IA no banco de testes. O provedor é falso: nenhuma API de IA é chamada. */

const RESUME = `Ana Beatriz Teste
ana.nova@example.com | (31) 97777-6666 | Belo Horizonte, MG
Escola Horizonte, de março de 2024 até hoje, desenvolvedora
• Refiz a área do aluno com React.
Inglês C1`;

const READING: ResumeReading = {
  headline: "",
  summary: [],
  experiences: [
    {
      lines: "3-4", type: "EMPLOYMENT", title: "desenvolvedora", organization: "Escola Horizonte", projectName: "", client: "", location: "", workMode: "NONE",
      start: "2024-03", end: "", current: true, technologies: ["React", "Kubernetes"], description: [], highlights: ["4"],
    },
  ],
  projects: [],
  education: [],
  courses: [],
  skills: [],
  languages: [{ lines: "5", code: "en", name: "Inglês", level: "C1" }],
};

function stub(handler: () => AdapterResponse): AdapterRequest[] {
  const calls: AdapterRequest[] = [];
  setAdapterForTests("groq", {
    async complete(req) {
      calls.push(req);
      return handler();
    },
    async verifyKey() {},
  });
  return calls;
}
const reply = (data: unknown): AdapterResponse => ({
  text: JSON.stringify(data), inputTokens: 1_000, outputTokens: 500, reportedCostMicroUsd: null, servedModels: ["openai/gpt-oss-120b"], iterations: [],
});

async function setup(opts: { consent: boolean; credential: boolean } = { consent: true, credential: true }) {
  const userId = await makeUser("ana@example.com");
  const { id: profileId } = await makeProfile(userId);
  await updatePersonal(userId, profileId, personalInput(), META);
  if (opts.credential) await saveAiCredential(userId, "groq", `gsk_${"t".repeat(40)}`, { plan: "free" }, { status: "ok" });
  if (opts.consent) await grantAiConsent(userId, profileId, META);
  const read = async () => readResumeWithAi({ userId, profile: await loadProfileAggregate(userId, profileId), text: RESUME, local: parseResumeText(RESUME) });
  return { userId, profileId, read };
}

beforeEach(resetDatabase);
afterEach(() => setAdapterForTests("groq", null));

describe("leitura de currículo com IA", () => {
  it("envia sem identificação, confere o que volta e registra o uso", async () => {
    const calls = stub(() => reply(READING));
    const { userId, profileId, read } = await setup();
    const r = await read();
    expect(r).toMatchObject({ ok: true, model: expect.stringContaining("GPT-OSS") });
    expect(calls).toHaveLength(1);
    const sent = JSON.stringify(calls[0]);
    for (const secret of ["Ana", "Beatriz", "example.com", "97777", "Belo Horizonte", "2000-05-10", "Rua Exemplo"]) expect(sent).not.toContain(secret);
    expect(sent).toContain("Refiz a área do aluno com React.");
    if (!r.ok) return;
    expect(r.parsed.experiences[0]).toMatchObject({ technologies: ["React"], startDate: "2024-03", highlights: ["Refiz a área do aluno com React."] });
    expect(r.parsed.personal).toMatchObject({ fullName: "Ana Beatriz Teste", contactEmail: "ana.nova@example.com" });
    const usage = await prisma.aiCall.findMany({ where: { userId } });
    expect(usage).toMatchObject([{ task: "resumes", status: "ok", profileId, taskId: null, provider: "groq" }]);
  });

  it("o que a IA separou entra no perfil pelo mesmo caminho da importação", async () => {
    stub(() => reply(READING));
    const { userId, profileId, read } = await setup();
    const r = await read();
    if (!r.ok) throw new Error(r.problem);
    const items = reviewItems(r.parsed, knownItems(await loadProfileAggregate(userId, profileId)));
    expect(items.every((i) => !i.errors)).toBe(true);
    await applyImport(userId, importPayloadSchema.parse({ profileId, items: items.map((i) => ({ key: i.key, kind: i.kind, data: i.data })) }), META);
    const after = await loadProfileAggregate(userId, profileId);
    expect(after.experiences.map((e) => [e.title, e.organization])).toEqual([["Desenvolvedora", "Escola Horizonte"]]);
    expect(after.languages.map((l) => l.language)).toEqual(["en"]);
  });

  it("sem autorização, sem chave ou com a autorização revogada, nada sai do Farol", async () => {
    const calls = stub(() => reply(READING));
    const { userId, profileId, read } = await setup({ consent: false, credential: true });
    expect(await read()).toMatchObject({ ok: false, canRetry: false });
    await grantAiConsent(userId, profileId, META);
    await revokeAiConsent(userId, profileId, META);
    expect(await read()).toMatchObject({ ok: false, canRetry: false });
    await resetDatabase();
    const other = await setup({ consent: true, credential: false });
    expect(await other.read()).toMatchObject({ ok: false, canRetry: false });
    expect(calls).toHaveLength(0);
  });

  it("falha passageira pode ser repetida, e resposta vazia fica com a leitura simples", async () => {
    stub(() => {
      throw new AiProviderError("unavailable", "fora do ar", { status: 503 });
    });
    const { read } = await setup();
    expect(await read()).toMatchObject({ ok: false, canRetry: true });
    stub(() => reply({ ...READING, experiences: [], languages: [] }));
    expect(await read()).toMatchObject({ ok: false, canRetry: false, problem: expect.stringContaining("não encontrou") });
  });
});
