import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { latestAnalysis } from "@/modules/ai/analysis/service";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { enqueueAutoAnalyses, enqueueTask, processTask } from "@/modules/ai/queue";
import { saveAiSettings } from "@/modules/ai/settings";
import type { AdapterRequest } from "@/modules/ai/types";
import { createApplication } from "@/modules/applications/service";
import { evaluationData, evaluatorFor } from "@/modules/opportunities/evaluations";
import { parseFilters } from "@/modules/opportunities/filters";
import { AdTextError, getMatch, listMatches, setAdText } from "@/modules/opportunities/service";
import { NotFoundError } from "@/modules/profiles/access";
import { saveGuardian } from "@/modules/profiles/profile-service";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { maintenance } from "@/modules/search/scheduler";
import { FAKE_KEYS, sampleOf } from "../fake-ai";
import { makeJob, setupPerson, type Person } from "./applications-fixture";
import { exportedAccount, META, resetDatabase } from "./helpers";

/** Texto do anúncio colado pela pessoa: onde ele vale, quem o vê e o que fica de fora. */

const AD = `Pessoa Desenvolvedora Python
Buscamos quem saiba Python e PostgreSQL. Kubernetes obrigatório.
É necessário ter 18 anos ou mais e inglês fluente.
Envie o currículo para vagas@empresabeta.example.`;
/** Quem copia a página inteira traz junto o cabeçalho, com os próprios dados. */
const PAGE = `Ana Teste\nana.contato@example.com | (31) 98888-7777\n${AD}`;
const SUMMARY = "Pessoa Desenvolvedora Python. Empresa Beta, remoto.";

const yearsAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-02`;
const ALL = parseFilters({ aba: "all" });
const evaluationOf = (id: string) => prisma.opportunityMatch.findUniqueOrThrow({ where: { id }, select: { eligibilityStatus: true, eligibility: true, eligibilityKey: true } });

let p: Person;
beforeEach(async () => {
  await resetDatabase();
  p = await setupPerson({ birthDate: yearsAgo(17) });
});
afterEach(() => setAdapterForTests("groq", null));

describe("texto da vaga colado pela pessoa", () => {
  it("vale só neste perfil, refaz a elegibilidade e some quando é apagado", async () => {
    const { match, opportunity } = await makeJob(p.profileId, { source: "adzuna", description: SUMMARY });
    const other = await setupPerson({ email: "outra@example.com", birthDate: yearsAgo(17) });
    const theirs = await prisma.opportunityMatch.create({
      data: { profileId: other.profileId, opportunityId: opportunity.id, ...evaluationData(evaluatorFor(await eligibilityContextFor(other.profileId))(opportunity)) },
    });
    const before = await evaluationOf(match.id);
    expect(before.eligibilityStatus).toBe("CONDITIONAL");

    await setAdText(p.userId, p.profileId, match.id, PAGE, META);
    const mine = await getMatch(p.userId, match.id);
    expect(mine.eligibilityStatus).toBe("INELIGIBLE");
    expect(mine.opportunity).toMatchObject({ description: mine.adText, requiredLanguages: ["en:FLUENT"], restrictions: ["ADULT_ONLY"] });
    // Sai o que é da pessoa; o contato da empresa fica.
    expect(mine.adText).toBe(`[nome]\n[e-mail] | [telefone]\n${AD}`);

    // Uma mudança no perfil ou nas regras refaz a avaliação, ainda com o texto.
    await prisma.opportunityMatch.update({ where: { id: match.id }, data: { eligibilityKey: null, eligibilityStatus: null } });
    const list = await listMatches(p.userId, p.profileId, ALL);
    expect(list.eligibilityCount).toEqual({ INELIGIBLE: 1 });
    expect(list.rows[0]!.opportunity.requiredLanguages).toEqual(["en:FLUENT"]);

    // A vaga, que é de todos, e o resultado do outro perfil continuam como estavam.
    expect(await prisma.opportunity.findUniqueOrThrow({ where: { id: opportunity.id } })).toMatchObject({ description: SUMMARY, requiredLanguages: [], restrictions: [] });
    expect(await getMatch(other.userId, theirs.id)).toMatchObject({ adText: null, eligibilityStatus: "CONDITIONAL", opportunity: { description: SUMMARY } });
    expect((await exportedAccount(p.userId)).profiles[0].opportunities[0].adText).toBe(mine.adText);

    await setAdText(p.userId, p.profileId, match.id, null, META);
    expect(await getMatch(p.userId, match.id)).toMatchObject({ adText: null, adTextAt: null, opportunity: { description: SUMMARY, restrictions: [] } });
    expect(await evaluationOf(match.id)).toEqual(before);
    const audited = await prisma.auditLog.findMany({ where: { action: { startsWith: "opportunity.ad_text" } }, orderBy: { createdAt: "asc" }, select: { action: true, entityId: true } });
    expect(audited).toEqual(["save", "remove"].map((what) => ({ action: `opportunity.ad_text.${what}`, entityId: match.id })));
  });

  it("recusa a vaga de outra conta e o que não chega a ser um anúncio", async () => {
    const { match } = await makeJob(p.profileId, { source: "link", description: null });
    const other = await setupPerson({ email: "outra@example.com" });
    await expect(setAdText(other.userId, other.profileId, match.id, AD, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(setAdText(other.userId, p.profileId, match.id, AD, META)).rejects.toBeInstanceOf(NotFoundError);
    for (const text of ["", "  \n ", "Vaga de estágio", "Ana Beatriz Teste, ana.contato@example.com, (31) 98888-7777"]) {
      await expect(setAdText(p.userId, p.profileId, match.id, text, META)).rejects.toBeInstanceOf(AdTextError);
    }
    expect(await prisma.opportunityMatch.count({ where: { adText: { not: null } } })).toBe(0);
  });

  it("a IA lê o anúncio inteiro sem os dados de quem colou, e a análise feita antes fica desatualizada", async () => {
    await saveGuardian(p.userId, p.profileId, { guardianName: "Responsável Teste", guardianContact: null, consent: true }, META);
    await saveAiCredential(p.userId, "groq", FAKE_KEYS.groq, { plan: "free" }, { status: "ok" });
    await grantAiConsent(p.userId, p.profileId, META);
    await saveAiSettings(p.userId, { autoAnalysis: true, autoAnalysisDailyMax: 5 });
    const calls: AdapterRequest[] = [];
    setAdapterForTests("groq", {
      async verifyKey() {},
      async complete(req) {
        calls.push(req);
        return { text: JSON.stringify(sampleOf(req.jsonSchema)), inputTokens: 1_000, outputTokens: 100, reportedCostMicroUsd: null, servedModels: ["openai/gpt-oss-120b"], iterations: [] };
      },
    });
    const { match } = await makeJob(p.profileId, { source: "email", description: null, aiScore: null });
    const analyze = async () => {
      const task = await enqueueTask({ userId: p.userId, profileId: p.profileId, type: "MATCH_ANALYSIS", matchId: match.id });
      await processTask(task.id, { deadline: Date.now() + 280_000 });
      return calls.at(-1)!.prompt;
    };
    // Sem o anúncio, a análise só acontece quando a pessoa pede.
    expect(await enqueueAutoAnalyses()).toBe(0);
    expect(await analyze()).not.toContain("Kubernetes");
    expect(await latestAnalysis(p.userId, match.id)).toMatchObject({ stale: false });

    await setAdText(p.userId, p.profileId, match.id, PAGE, META);
    expect(await latestAnalysis(p.userId, match.id)).toMatchObject({ stale: true });
    const prompt = await analyze();
    expect(prompt).toContain("Kubernetes obrigatório");
    expect(prompt).not.toMatch(/Ana Teste|Ana Beatriz|ana\.contato|98888/);
    expect(await latestAnalysis(p.userId, match.id)).toMatchObject({ stale: false });
  });

  it("a análise automática começa quando o texto chega", async () => {
    p = await setupPerson({ email: "adulta@example.com" });
    await saveAiCredential(p.userId, "groq", FAKE_KEYS.groq, { plan: "free" }, { status: "ok" });
    await grantAiConsent(p.userId, p.profileId, META);
    await saveAiSettings(p.userId, { autoAnalysis: true, autoAnalysisDailyMax: 5 });
    const { match: alert } = await makeJob(p.profileId, { source: "email", description: null, aiScore: null });
    await makeJob(p.profileId, { source: "un", description: "Resumo montado pelo Farol com a lista da ONU.", aiScore: null });
    expect(await enqueueAutoAnalyses()).toBe(0);
    await setAdText(p.userId, p.profileId, alert.id, AD, META);
    expect(await enqueueAutoAnalyses()).toBe(1);
    expect(await prisma.aiTask.findMany({ select: { matchId: true, origin: true } })).toEqual([{ matchId: alert.id, origin: "AUTO" }]);
  });

  it("a candidatura guarda o anúncio completo, colado antes ou depois de começar", async () => {
    const first = await makeJob(p.profileId, { source: "link", url: "https://empresabeta.example/vagas/1", description: null });
    await setAdText(p.userId, p.profileId, first.match.id, AD, META);
    const early = await createApplication(p.userId, p.profileId, first.match.id, META);
    // O endereço para enviar o currículo só existe no texto colado.
    expect(await prisma.application.findUniqueOrThrow({ where: { id: early.id } })).toMatchObject({ channel: "EMAIL", description: AD });

    const second = await makeJob(p.profileId, { source: "email", url: "https://empresabeta.example/vagas/2", description: null });
    const late = await createApplication(p.userId, p.profileId, second.match.id, META);
    const saved = () => prisma.application.findUniqueOrThrow({ where: { id: late.id }, select: { description: true } });
    expect(await saved()).toEqual({ description: null });
    await setAdText(p.userId, p.profileId, second.match.id, AD, META);
    expect(await saved()).toEqual({ description: AD });
  });

  it("a limpeza mantém a vaga encerrada que tem texto, salvo se a pessoa a descartou", async () => {
    const jobs = await Promise.all(["Só vista", "Com texto", "Descartada"].map((title) => makeJob(p.profileId, { title, status: title === "Descartada" ? "DISCARDED" : "NEW" })));
    for (const { match } of jobs.slice(1)) await setAdText(p.userId, p.profileId, match.id, AD, META);
    await prisma.opportunity.updateMany({ data: { closedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await maintenance()).toMatchObject({ closedDeleted: 2 });
    expect(await prisma.opportunity.findMany({ select: { title: true } })).toEqual([{ title: "Com texto" }]);
  });
});
