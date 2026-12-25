import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { hasAutomatedSearchConsent, revokeAutomatedSearch } from "@/modules/operations/consent";
import { operationSchema } from "@/modules/operations/schemas";
import { runSummary, sourceDetail } from "@/modules/operations/options";
import { createOperation, deleteOperation, listOperations, listRuns, OperationError, runOperationNow, setOperationStatus, sourceHistory, successText, updateOperation } from "@/modules/operations/service";
import { listMatches, opportunitySummary, parseFilters } from "@/modules/opportunities/service";
import { saveGuardian } from "@/modules/profiles/profile-service";
import { runOperation } from "@/modules/search/runner";
import { runTick } from "@/modules/search/scheduler";
import { upsertPostings } from "@/modules/search/store";
import { usageToday } from "@/modules/search/usage";
import { USER_AGENT } from "@/modules/sources/http";
import { normalizePosting } from "@/modules/sources/normalize";
import type { NormalizedPosting, RawPosting, SourceKey } from "@/modules/sources/types";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";
import { restMarket } from "./market-fixture";

/**
 * Operações de busca de ponta a ponta no banco de testes. A internet é trocada por respostas
 * gravadas das APIs públicas (tests/fixtures/sources): nenhum teste consulta as fontes de verdade.
 */

const FIXTURES = path.join(import.meta.dirname, "../fixtures/sources");
const fixtureText = (name: string) => readFileSync(path.join(FIXTURES, name), "utf8");

interface Call {
  url: string;
  headers: Record<string, string>;
}

/** Substitui o fetch global: responde com as gravações e anota cada chamada. */
function stubSources(opts: { delayMs?: number } = {}): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ url, headers });
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    const body = url.startsWith("https://remotive.com/api/remote-jobs")
      ? fixtureText("remotive.json")
      : url.startsWith("https://www.arbeitnow.com/api/job-board-api")
        ? fixtureText("arbeitnow.json")
        : url.startsWith("https://himalayas.app/jobs/api/search")
          ? fixtureText("himalayas.json")
          : null;
    if (body === null) return new Response("não encontrado", { status: 404 });
    return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  });
  return calls;
}

const callsTo = (calls: Call[], prefix: string) => calls.filter((c) => c.url.startsWith(prefix)).length;

function operationInput(overrides: Record<string, unknown> = {}) {
  return operationSchema.parse({
    name: "Full stack remoto",
    keywords: ["full stack"],
    excludedKeywords: [],
    searchDescription: false,
    countries: [],
    cities: [],
    workModes: [],
    contractTypes: [],
    seniorities: [],
    languages: [],
    salaryMin: null,
    salaryCurrency: null,
    salaryPeriod: null,
    maxAgeDays: null,
    sources: ["remotive", "arbeitnow"],
    boards: [],
    autoRun: false,
    notify: true,
    ...overrides,
  });
}

async function matchesOf(profileId: string) {
  return prisma.opportunityMatch.findMany({
    where: { profileId },
    include: { opportunity: { select: { title: true, source: true, ownerProfileId: true } } },
    orderBy: { opportunity: { title: "asc" } },
  });
}

beforeEach(async () => {
  await resetDatabase();
  await restMarket();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("consentimento para buscas automáticas", () => {
  it("exige a autorização do perfil para ligar a busca automática e a registra uma vez só", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);

    await expect(createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: false, meta: META })).rejects.toMatchObject({
      name: "OperationError",
      field: "consent",
    });
    expect(await prisma.searchOperation.count()).toBe(0);

    // Sem busca automática, não há o que autorizar.
    await createOperation(ana, profile.id, operationInput({ name: "Manual" }), { consent: false, meta: META });
    expect(await hasAutomatedSearchConsent(ana, profile.id)).toBe(false);

    const op = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });
    expect(op.autoRun).toBe(true);
    expect(op.status).toBe("ACTIVE");
    expect(await hasAutomatedSearchConsent(ana, profile.id)).toBe(true);
    const consent = await prisma.consent.findFirstOrThrow({ where: { profileId: profile.id, kind: "automated_search" } });
    expect(consent.version).toBe("2026-12");
    expect((consent.metadata as { terms?: string }).terms).toContain("a cada 30 minutos");

    // Já autorizado: a segunda operação automática não pede de novo nem duplica o registro.
    await createOperation(ana, profile.id, operationInput({ name: "Outra", autoRun: true }), { consent: false, meta: META });
    expect(await prisma.consent.count({ where: { kind: "automated_search" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "consent.automated_search.grant", profileId: profile.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "operation.create", profileId: profile.id } })).toBe(3);
  });

  it("a autorização de um perfil não vale para outro perfil da mesma conta", async () => {
    const ana = await makeUser("ana@example.com");
    const own = await makeProfile(ana);
    const other = await makeProfile(ana, { label: "Familiar", fullName: "Carlos Teste" });
    await createOperation(ana, own.id, operationInput({ autoRun: true }), { consent: true, meta: META });
    await expect(createOperation(ana, other.id, operationInput({ autoRun: true }), { consent: false, meta: META })).rejects.toMatchObject({ field: "consent" });
  });

  it("perfil de menor sem a autorização do responsável não tem busca automática", async () => {
    const ana = await makeUser("ana@example.com");
    const minor = await makeProfile(ana, { label: "Irmão", fullName: "Pedro Teste", birthDate: "2010-06-01" });

    await expect(createOperation(ana, minor.id, operationInput({ autoRun: true }), { consent: true, meta: META })).rejects.toMatchObject({
      field: "autoRun",
    });
    expect(await hasAutomatedSearchConsent(ana, minor.id)).toBe(false);
    // Busca manual continua possível (é uma ação da própria pessoa, na hora).
    const manual = await createOperation(ana, minor.id, operationInput(), { consent: false, meta: META });
    expect(manual.autoRun).toBe(false);

    await saveGuardian(ana, minor.id, { guardianName: "Maria Responsável", guardianContact: "responsavel@example.com", consent: true }, META);
    const auto = await createOperation(ana, minor.id, operationInput({ name: "Automática", autoRun: true }), { consent: true, meta: META });
    expect(auto.autoRun).toBe(true);
  });

  it("revogar pausa na hora as buscas automáticas do perfil, e o agendador deixa de executá-las", async () => {
    const calls = stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });

    expect(await revokeAutomatedSearch(ana, profile.id, META)).toBe(1);
    const paused = await prisma.searchOperation.findUniqueOrThrow({ where: { id: op.id } });
    expect(paused.autoRun).toBe(false);
    expect(await hasAutomatedSearchConsent(ana, profile.id)).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "consent.automated_search.revoke" } })).toBe(1);

    const tick = await runTick();
    expect(tick.operations).toHaveLength(0);
    expect(tick.feeds).toHaveLength(0);
    expect(calls).toHaveLength(0);

    // Retomar uma operação automática sem nova autorização é recusado.
    await prisma.searchOperation.update({ where: { id: op.id }, data: { autoRun: true, status: "PAUSED" } });
    await expect(setOperationStatus(ana, op.id, "ACTIVE", META)).rejects.toBeInstanceOf(OperationError);
  });
});

describe("execução das operações", () => {
  it("lê os feeds, grava as vagas compatíveis com a elegibilidade de cada uma e avisa só nas rodadas agendadas", async () => {
    const calls = stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });

    const first = await runOperation(op.id, "SCHEDULE");
    expect(first.status).toBe("SUCCESS");
    expect(first.created).toBe(3);
    expect(first.sources.map((s) => [s.source, s.status, s.fetched, s.matched])).toEqual([
      ["remotive", "ok", 3, 2],
      ["arbeitnow", "ok", 3, 1],
    ]);

    const matches = await matchesOf(profile.id);
    expect(matches.map((m) => [m.opportunity.title, m.eligibilityStatus])).toEqual([
      ["Full-Stack Developer", "CONDITIONAL"],
      ["Full-Stack Entwickler (m/w/d) – Flutter & Java | KI-getriebene Softwareentwicklung", "CONDITIONAL"],
      ["Tech Lead Full-Stack Rails Engineer", "INELIGIBLE"],
    ]);
    for (const m of matches) {
      expect(m.status).toBe("NEW");
      expect(m.operationIds).toEqual([op.id]);
      expect(m.opportunity.ownerProfileId).toBeNull();
    }
    // Vaga restrita a quem mora nos EUA/Canadá: o motivo fica registrado com a base da regra.
    const lead = matches.find((m) => m.opportunity.title.startsWith("Tech Lead"))!;
    expect(JSON.stringify(lead.eligibility)).toMatch(/Estados Unidos|EUA/);

    // Aviso de vagas novas (rodada agendada).
    const notes = await prisma.notification.findMany({ where: { userId: ana, type: "opportunity" } });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ type: "opportunity", title: "3 novas vagas em “Full stack remoto”", link: `/oportunidades?operacao=${op.id}` });
    expect(notes[0]!.body).toContain("2 sem impedimento ou com condições a cumprir");

    // Identificação genérica nas fontes, sem dados da pessoa.
    for (const c of calls) expect(c.headers["user-agent"]).toBe(USER_AGENT);
    expect(callsTo(calls, "https://remotive.com/")).toBe(1);
    expect(callsTo(calls, "https://www.arbeitnow.com/")).toBe(1);
    expect(await usageToday("remotive:global")).toBe(1);

    // Segunda rodada: feeds ainda válidos (sem nova leitura) e nenhuma vaga repetida.
    const second = await runOperation(op.id, "SCHEDULE");
    expect(second).toMatchObject({ status: "SUCCESS", created: 0 });
    expect(calls).toHaveLength(2);
    expect(await prisma.opportunityMatch.count()).toBe(3);
    expect(await prisma.notification.count({ where: { type: "opportunity" } })).toBe(1);
    expect(await prisma.searchRun.count({ where: { operationId: op.id } })).toBe(2);

    const stored = await prisma.searchOperation.findUniqueOrThrow({ where: { id: op.id } });
    expect(stored.leaseUntil).toBeNull();
    expect(stored.lastRunStatus).toBe("SUCCESS");
    // Vence um pouco antes da rodada seguinte, para não perder a vez por segundos.
    expect(stored.nextRunAt!.getTime() - stored.lastRunAt!.getTime()).toBe(22.5 * 60_000);
  });

  it("vaga alterada na fonte: a elegibilidade guardada é refeita na execução seguinte e na lista", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput(), { consent: false, meta: META });
    await runOperation(op.id, "MANUAL");
    const lead = await prisma.opportunity.findFirstOrThrow({ where: { title: { startsWith: "Tech Lead" } } });
    const matchOf = () => prisma.opportunityMatch.findFirstOrThrow({ where: { profileId: profile.id, opportunityId: lead.id } });
    const statusOf = async () => (await matchOf()).eligibilityStatus;
    expect(await statusOf()).toBe("INELIGIBLE");

    // A fonte passou a aceitar candidatos de qualquer país: a próxima execução refaz a avaliação.
    await prisma.opportunity.update({ where: { id: lead.id }, data: { remoteScope: ["WORLDWIDE"], countryCodes: [] } });
    await runOperation(op.id, "MANUAL");
    expect(await statusOf()).not.toBe("INELIGIBLE");
    expect(JSON.stringify((await matchOf()).eligibility)).toContain("Remota, qualquer país");

    // E de volta, agora sem executar a operação: a lista refaz ao mostrar.
    await prisma.opportunity.update({ where: { id: lead.id }, data: { remoteScope: ["US", "CA"], countryCodes: ["US", "CA"] } });
    const list = await listMatches(ana, profile.id, parseFilters({ aba: "all" }));
    expect(list.rows.find((r) => r.opportunityId === lead.id)!.eligibilityStatus).toBe("INELIGIBLE");
    expect(await statusOf()).toBe("INELIGIBLE");
  });

  it("contagens, filtro por elegibilidade e painel usam a avaliação atual de todos os resultados, não só os da página", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput(), { consent: false, meta: META });
    await runOperation(op.id, "MANUAL");
    const lead = await prisma.opportunity.findFirstOrThrow({ where: { title: { startsWith: "Tech Lead" } } });
    await prisma.opportunityMatch.updateMany({ where: { profileId: profile.id, opportunityId: lead.id }, data: { status: "SAVED" } });

    // Avaliações feitas com outro perfil ou outras regras (chave antiga) e com resultado errado.
    const outdate = () => prisma.opportunityMatch.updateMany({ where: { profileId: profile.id }, data: { eligibilityStatus: "INELIGIBLE", eligibilityKey: "chave-antiga" } });
    await outdate();
    expect((await opportunitySummary(ana, profile.id)).eligibleNew).toBe(2);

    await outdate();
    const conditional = await listMatches(ana, profile.id, parseFilters({ elegibilidade: "CONDITIONAL" }));
    expect(conditional.total).toBe(2);
    expect(conditional.eligibilityCount).toEqual({ CONDITIONAL: 2 });
    // A vaga salva não aparece na aba de novas, mas também foi reavaliada.
    const saved = await prisma.opportunityMatch.findFirstOrThrow({ where: { profileId: profile.id, opportunityId: lead.id } });
    expect(saved).toMatchObject({ status: "SAVED", eligibilityStatus: "INELIGIBLE" });
    expect(saved.eligibilityKey).not.toBe("chave-antiga");

    // Outra conta não dispara nada no perfil de Ana.
    const bruno = await makeUser("bruno@example.com");
    await outdate();
    expect((await opportunitySummary(bruno, profile.id)).eligibleNew).toBe(0);
    expect(await prisma.opportunityMatch.count({ where: { profileId: profile.id, eligibilityKey: "chave-antiga" } })).toBe(3);
    await listMatches(ana, profile.id, parseFilters({}));

    // A vaga mudou na fonte: a chave dos resultados dela some e a avaliação é refeita na leitura seguinte.
    const fresh = normalizePosting("remotive", {
      externalId: lead.externalId,
      url: lead.url,
      sourceUrl: lead.sourceUrl,
      title: lead.title,
      company: lead.company,
      locationText: lead.locationText,
      workMode: "REMOTE",
      remoteRestriction: "Worldwide",
      description: lead.description,
    });
    await upsertPostings([fresh!]);
    const afterChange = await prisma.opportunityMatch.findFirstOrThrow({ where: { profileId: profile.id, opportunityId: lead.id } });
    expect(afterChange.eligibilityKey).toBeNull();
    await opportunitySummary(ana, profile.id);
    const reevaluated = await prisma.opportunityMatch.findFirstOrThrow({ where: { profileId: profile.id, opportunityId: lead.id } });
    expect(reevaluated.eligibilityStatus).not.toBe("INELIGIBLE");
    expect(JSON.stringify(reevaluated.eligibility)).toContain("Remota, qualquer país");
  });

  it("palavras excluídas, país e modalidade filtram as vagas", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ excludedKeywords: ["rails"], countries: ["DE"] }), { consent: false, meta: META });

    const run = await runOperation(op.id, "MANUAL");
    expect(run.status).toBe("SUCCESS");
    const titles = (await matchesOf(profile.id)).map((m) => m.opportunity.title);
    // "Worldwide" atende quem está na Alemanha; a vaga de Rails foi excluída.
    expect(titles).toEqual(["Full-Stack Developer", "Full-Stack Entwickler (m/w/d) – Flutter & Java | KI-getriebene Softwareentwicklung"]);

    const onsiteOnly = await createOperation(ana, profile.id, operationInput({ name: "Presencial", workModes: ["REMOTE"], sources: ["arbeitnow"] }), {
      consent: false,
      meta: META,
    });
    const r2 = await runOperation(onsiteOnly.id, "MANUAL");
    expect(r2.matched).toBe(0);
  });

  it("um perfil nunca vê as vagas encontradas para outro perfil", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const pa = await makeProfile(ana);
    const pb = await makeProfile(bruno, { fullName: "Bruno Teste" });
    const op = await createOperation(ana, pa.id, operationInput(), { consent: false, meta: META });
    await runOperation(op.id, "MANUAL");
    expect(await prisma.opportunityMatch.count({ where: { profileId: pa.id } })).toBe(3);
    expect(await prisma.opportunityMatch.count({ where: { profileId: pb.id } })).toBe(0);
    await expect(runOperationNow(bruno, op.id, META)).rejects.toMatchObject({ name: "NotFoundError" });
  });

  it("Buscar agora: executa na hora, sem aviso, e respeita o intervalo de um minuto", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput(), { consent: false, meta: META });

    const run = await runOperationNow(ana, op.id, META);
    expect(run).toMatchObject({ status: "SUCCESS", created: 3 });
    expect(await prisma.notification.count({ where: { type: "opportunity" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "operation.run", entityId: op.id } })).toBe(1);

    await expect(runOperationNow(ana, op.id, META)).rejects.toThrow("Aguarde um minuto");
    expect(await prisma.searchRun.count({ where: { operationId: op.id } })).toBe(1);
  });

  it("fonte que exige chave e não tem chave: execução parcial, com o motivo", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ sources: ["remotive", "adzuna"] }), { consent: false, meta: META });

    const run = await runOperation(op.id, "MANUAL");
    expect(run.status).toBe("PARTIAL");
    const adzuna = run.sources.find((s) => s.source === "adzuna")!;
    expect(adzuna).toMatchObject({ status: "not_configured", fetched: 0 });
    expect(adzuna.message).toContain("Configurações › Integrações");
    expect(run.sources.find((s) => s.source === "remotive")!.status).toBe("ok");
  });

  it("Himalayas sem chave: consulta com as palavras-chave, sem cabeçalho de autorização, dentro da cota", async () => {
    const calls = stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ sources: ["himalayas"] }), { consent: false, meta: META });

    const run = await runOperation(op.id, "MANUAL");
    expect(run.status).toBe("SUCCESS");
    const [call] = calls;
    expect(calls).toHaveLength(1);
    expect(new URL(call!.url).searchParams.get("q")).toBe("full stack");
    expect(call!.headers.authorization).toBeUndefined();
    expect(await usageToday("himalayas:global")).toBe(1);
    const titles = (await matchesOf(profile.id)).map((m) => m.opportunity.title);
    expect(titles).toEqual(["JR-241866 Full stack Developer Senior"]);

    // "Buscar agora" logo em seguida não repete a consulta (intervalo mínimo da fonte).
    const again = await runOperation(op.id, "MANUAL");
    expect(again.sources[0]!.status).toBe("up_to_date");
    expect(calls).toHaveLength(1);
  });

  it("fonte fora do ar: registra o erro, não apaga o que já foi encontrado e tenta de novo depois", async () => {
    vi.stubGlobal("fetch", async () => new Response("erro", { status: 503 }));
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ sources: ["remotive"] }), { consent: false, meta: META });

    const run = await runOperation(op.id, "MANUAL");
    expect(run.status).toBe("FAILED");
    expect(run.sources[0]).toMatchObject({ source: "remotive", status: "error" });
    expect(run.sources[0]!.message).toContain("HTTP 503");
    const feed = await prisma.sourceFeed.findUniqueOrThrow({ where: { key: "remotive" } });
    expect(feed.consecutiveErrors).toBe(1);
    expect(feed.nextFetchAt.getTime()).toBeGreaterThan(Date.now());
  }, 15_000);

  it("tempo esgotado: a fonte que ficou sem consulta aparece como tal e a execução nunca sai como concluída", async () => {
    const calls = stubSources({ delayMs: 2_500 });
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput(), { consent: false, meta: META });

    // A Remotive demora mais que o prazo: a Arbeitnow fica para a próxima execução.
    const partial = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 1_500 });
    expect(partial.status).toBe("PARTIAL");
    expect(partial.sources.map((s) => [s.source, s.status])).toEqual([
      ["remotive", "ok"],
      ["arbeitnow", "timed_out"],
    ]);
    expect(partial.sources[1]!.message).toContain("Tempo da execução esgotado");
    expect(callsTo(calls, "https://www.arbeitnow.com")).toBe(0);

    // Sem tempo nenhum, nada é consultado e a execução falha (antes, saía como concluída).
    const none = await runOperation(op.id, "SCHEDULE", { deadline: Date.now() - 1 });
    expect(none.status).toBe("FAILED");
    expect(none.sources.every((s) => s.status === "timed_out")).toBe(true);
    const stored = await prisma.searchRun.findUniqueOrThrow({ where: { id: none.runId } });
    expect(stored.status).toBe("FAILED");
  }, 15_000);

  it("excluir a operação mantém as vagas no perfil, sem a ligação com ela", async () => {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput(), { consent: false, meta: META });
    await runOperation(op.id, "MANUAL");

    await deleteOperation(ana, op.id, META);
    expect(await prisma.searchOperation.count()).toBe(0);
    expect(await prisma.searchRun.count()).toBe(0);
    const matches = await prisma.opportunityMatch.findMany({ where: { profileId: profile.id } });
    expect(matches).toHaveLength(3);
    for (const m of matches) expect(m.operationIds).toEqual([]);
  });
});

describe("avaliação parcial nas rodadas automáticas", () => {
  const HOUR = 60 * 60_000;
  /** Vagas da Remotive gravadas no relógio do teste, para "mudou depois da última busca" valer. */
  const posting = (n: number, over: Partial<RawPosting> = {}) =>
    normalizePosting("remotive", { externalId: `nova-${n}`, url: `https://example.com/nova-${n}`, sourceUrl: null, title: `Full Stack ${n}`, company: `Empresa ${n}`, locationText: "Worldwide", workMode: "REMOTE", description: "Vaga de teste.", ...over }, { feedKey: "remotive" })!;
  const write = async (at: Date, ...list: NormalizedPosting[]) => {
    await upsertPostings(list, { now: at });
    await prisma.opportunity.updateMany({ where: { externalId: { in: list.map((p) => p.externalId) } }, data: { updatedAt: at } });
  };
  const evaluated = (r: { sources: { source: string; evaluated?: number }[] }) => r.sources.map((s) => s.evaluated);

  /** Operação já executada uma vez, com as gravações das fontes datadas de antes dela. */
  async function started() {
    stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });
    const t0 = new Date();
    const run = (minutes: number, trigger: "SCHEDULE" | "MANUAL" = "SCHEDULE") => runOperation(op.id, trigger, { now: new Date(t0.getTime() + minutes * 60_000) });
    const first = await run(0);
    expect(evaluated(first)).toEqual([undefined, undefined]);
    expect(first).toMatchObject({ matched: 3, created: 3 });
    await prisma.opportunity.updateMany({ data: { updatedAt: new Date(t0.getTime() - HOUR) } });
    // As listas só vencem horas depois: as rodadas seguintes usam o que já foi lido.
    await prisma.sourceFeed.updateMany({ data: { nextFetchAt: new Date(t0.getTime() + 72 * HOUR) } });
    return { ana, profile, op, t0, run };
  }

  it("olha só o que entrou, mudou ou voltou nas fontes, e o total da operação continua certo", async () => {
    const { ana, profile, op, t0, run } = await started();
    const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);

    const quiet = await run(30);
    expect(quiet).toMatchObject({ status: "SUCCESS", matched: 0, created: 0 });
    expect(evaluated(quiet)).toEqual([0, 0]);
    expect(sourceDetail("JOBS", quiet.sources[0]!)).toBe("3 lidas · sem mudança desde a última busca");
    expect((await listOperations(ana, profile.id))[0]).toMatchObject({ found: 3, newMatches: 3, lastRun: { status: "SUCCESS", created: 0 } });

    await write(at(45), posting(1), posting(2, { title: "Pessoa Contadora" }));
    const fresh = await run(60);
    expect(fresh).toMatchObject({ matched: 1, created: 1 });
    expect(evaluated(fresh)).toEqual([2, 0]);
    expect(sourceDetail("JOBS", { ...fresh.sources[0]!, fetched: 5 })).toBe("5 lidas · 2 com mudança · 1 compatível · 1 nova");
    expect((await listRuns(op.id)).map((r) => runSummary("JOBS", r))).toEqual(["1 vaga nova", "Nenhuma vaga nova", "3 vagas compatíveis, 3 novas"]);

    // O anúncio mudou e agora combina; o que saiu do ar e voltou é visto de novo.
    await prisma.opportunity.updateMany({ where: { externalId: "nova-1" }, data: { closedAt: at(70) } });
    await write(at(80), posting(1), posting(2, { title: "Full Stack Pleno" }));
    const changed = await run(90);
    expect(changed).toMatchObject({ matched: 2, created: 1 });
    expect(evaluated(changed)).toEqual([2, 0]);
    expect((await listOperations(ana, profile.id))[0]).toMatchObject({ found: 5, newMatches: 5 });

    // Descartada sai da conta da operação, como sai da lista dela.
    await prisma.opportunityMatch.updateMany({ where: { opportunity: { externalId: "nova-1" } }, data: { status: "DISCARDED" } });
    expect((await listOperations(ana, profile.id))[0]).toMatchObject({ found: 4, newMatches: 4 });
    const bruno = await makeUser("bruno@example.com");
    expect(await listOperations(bruno, profile.id)).toEqual([]);
  });

  it("reavalia a fonte inteira com critérios novos, em “Buscar agora” e uma vez por dia", async () => {
    const { ana, op, run } = await started();
    const edit = (over: Record<string, unknown>) => updateOperation(ana, op.id, operationInput({ autoRun: true, ...over }), { consent: false, meta: META });

    // Nome e avisos não mudam o que combina.
    await edit({ name: "Outro nome", notify: false });
    expect(evaluated(await run(30))).toEqual([0, 0]);

    await edit({ keywords: ["full stack", "rails"], excludedKeywords: ["tech lead"] });
    const edited = await run(60);
    expect(evaluated(edited)).toEqual([undefined, undefined]);
    expect(edited.matched).toBe(2);
    expect(evaluated(await run(90))).toEqual([0, 0]);

    expect(evaluated(await run(100, "MANUAL"))).toEqual([undefined, undefined]);
    expect(evaluated(await run(130))).toEqual([0, 0]);
    // 24 horas depois da última avaliação completa, a do "Buscar agora".
    expect(evaluated(await run(100 + 23.5 * 60))).toEqual([0, 0]);
    expect(evaluated(await run(100 + 24 * 60))).toEqual([undefined, undefined]);

    // Fonte incluída depois: inteira só para ela.
    await edit({ keywords: ["full stack", "rails"], excludedKeywords: ["tech lead"], sources: ["arbeitnow"] });
    await prisma.searchOperation.update({ where: { id: op.id }, data: { sourceState: {} } });
    expect(evaluated(await run(100 + 24 * 60 + 30))).toEqual([undefined]);
    await edit({ keywords: ["full stack", "rails"], excludedKeywords: ["tech lead"] });
    expect(evaluated(await run(100 + 24 * 60 + 60))).toEqual([undefined, 0]);
  });
});

describe("agendador", () => {
  it("duas rodadas simultâneas não executam a mesma operação nem leem o mesmo feed duas vezes", async () => {
    const calls = stubSources({ delayMs: 300 });
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const op = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });

    const [a, b] = await Promise.all([runTick(), runTick()]);
    expect(a.operations.length + b.operations.length).toBe(1);
    expect([...a.operations, ...b.operations][0]).toMatchObject({ status: "SUCCESS", created: 3 });
    expect(callsTo(calls, "https://remotive.com/")).toBe(1);
    expect(callsTo(calls, "https://www.arbeitnow.com/")).toBe(1);
    expect(await prisma.searchRun.count({ where: { operationId: op.id } })).toBe(1);
    expect(await prisma.opportunityMatch.count()).toBe(3);

    // A rodada seguinte não tem nada vencido.
    const c = await runTick();
    expect(c.operations).toHaveLength(0);
    expect(c.pendingOperations).toBe(0);

    const heartbeat = await prisma.sourceFeed.findUniqueOrThrow({ where: { key: "_agendador" } });
    expect(heartbeat.lastSuccessAt).not.toBeNull();
  });

  it("operação pausada ou sem busca automática fica fora das rodadas", async () => {
    const calls = stubSources();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const auto = await createOperation(ana, profile.id, operationInput({ autoRun: true }), { consent: true, meta: META });
    await createOperation(ana, profile.id, operationInput({ name: "Só manual" }), { consent: false, meta: META });
    await setOperationStatus(ana, auto.id, "PAUSED", META);

    const tick = await runTick();
    expect(tick.operations).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe("histórico das fontes", () => {
  it("conta em quantas buscas a fonte respondeu, sem as que não chegaram a consultá-la nem as de outra conta", async () => {
    const [ana, caio] = [await makeUser("ana@example.com"), await makeUser("caio@example.com")];
    const run = async (userId: string, entries: [string, string, number?, string?][], at: string) => {
      const profileId = (await prisma.profile.findFirst({ where: { userId }, select: { id: true } }))?.id ?? (await makeProfile(userId)).id;
      const op = (await prisma.searchOperation.findFirst({ where: { profileId } })) ?? (await createOperation(userId, profileId, operationInput(), { consent: false, meta: META }));
      await prisma.searchRun.create({ data: { operationId: op.id, profileId, trigger: "SCHEDULE", status: "SUCCESS", startedAt: new Date(at), sources: entries.map(([source, status, fetched = 0, message]) => ({ source, label: source, status, fetched, matched: 0, created: 0, message })) } });
    };
    await run(ana, [["remotive", "ok", 12], ["himalayas", "ok", 40], ["workable:acme", "ok", 3], ["adzuna", "not_configured"]], "2026-12-20T10:00:00Z");
    await run(ana, [["remotive", "partial", 9], ["himalayas", "up_to_date"], ["workable:outra", "error", 0, "Página não encontrada."]], "2026-12-20T11:00:00Z");
    await run(ana, [["remotive", "error", 0, "Fora do ar."], ["himalayas", "rate_limited", 0, "Limite atingido."], ["jobicy", "timed_out"]], "2026-12-20T12:00:00Z");
    await run(caio, [["remotive", "ok", 5]], "2026-12-20T13:00:00Z");

    const history = await sourceHistory(ana);
    expect([...history.keys()].sort()).toEqual(["himalayas", "remotive", "workable"]);
    expect(history.get("remotive")).toMatchObject({ ok: 2, total: 3, lastAt: new Date("2026-12-20T12:00:00Z"), last: { status: "error", message: "Fora do ar." } });
    expect(history.get("himalayas")).toMatchObject({ ok: 1, total: 2, last: { status: "rate_limited" } });
    expect(history.get("workable")).toMatchObject({ ok: 1, total: 2 });
    expect([successText(history.get("remotive")!), successText({ ok: 3, total: 3 }), successText({ ok: 0, total: 1 }), successText({ ok: 0, total: 4 })]).toEqual([
      "respondeu em 2 das suas 3 últimas buscas (66%)",
      "respondeu nas suas 3 últimas buscas",
      "não respondeu na sua última busca",
      "não respondeu nas suas 4 últimas buscas",
    ]);
  });
});

describe("vagas repetidas entre fontes", () => {
  const raw = (overrides: Partial<RawPosting> = {}): RawPosting => ({
    externalId: "x-1",
    url: "https://example.com/vaga/1",
    sourceUrl: "https://example.com/vaga/1",
    title: "Desenvolvedor Full Stack",
    company: "Empresa Exemplo",
    locationText: "Belo Horizonte, MG",
    description: "Vaga de teste.",
    ...overrides,
  });
  const norm = (source: SourceKey, r: RawPosting): NormalizedPosting => {
    const p = normalizePosting(source, r);
    if (!p) throw new Error("vaga descartada");
    return p;
  };

  it("liga a mesma vaga de outra fonte à primeira encontrada; vagas privadas nunca viram referência", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);

    const [first] = await upsertPostings([norm("remotive", raw())]);
    const [second] = await upsertPostings([norm("arbeitnow", raw({ externalId: "y-9", url: "https://example.org/9" }))]);
    expect(first!.canonicalId).toBeNull();
    expect(second!.canonicalId).toBe(first!.id);

    // Vaga privada (alerta de e-mail) igual a uma pública: aponta para a pública.
    const [priv] = await upsertPostings([norm("email", raw({ externalId: `${profile.id}:linkedin:123`, url: "https://www.linkedin.com/jobs/view/123/", sourceUrl: null }))], {
      ownerProfileId: profile.id,
    });
    expect(priv!.canonicalId).toBe(first!.id);

    // Vaga privada nova, e depois a mesma vaga numa fonte pública: a pública não aponta para a privada.
    const otherKey = raw({ title: "Analista de Dados", externalId: `${profile.id}:gupy:7` });
    const [privOnly] = await upsertPostings([norm("email", { ...otherKey, sourceUrl: null })], { ownerProfileId: profile.id });
    const [pub] = await upsertPostings([norm("remotive", { ...otherKey, externalId: "z-7" })]);
    expect(privOnly!.canonicalId).toBeNull();
    expect(pub!.canonicalId).toBeNull();

    // Sem empresa, a chave é exclusiva: títulos iguais de empresas desconhecidas não se misturam.
    const [n1] = await upsertPostings([norm("remotive", raw({ externalId: "n-1", company: null, title: "Estágio" }))]);
    const [n2] = await upsertPostings([norm("arbeitnow", raw({ externalId: "n-2", company: null, title: "Estágio" }))]);
    expect(n1!.canonicalId).toBeNull();
    expect(n2!.canonicalId).toBeNull();
  });

  it("regravar sem mudanças não altera a data de atualização (base da avaliação incremental)", async () => {
    const [ref] = await upsertPostings([norm("remotive", raw())]);
    const before = await prisma.opportunity.findUniqueOrThrow({ where: { id: ref!.id } });
    await new Promise((r) => setTimeout(r, 20));
    const [again] = await upsertPostings([norm("remotive", raw())]);
    expect(again).toMatchObject({ id: ref!.id, isNew: false });
    const after = await prisma.opportunity.findUniqueOrThrow({ where: { id: ref!.id } });
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(after.lastSeenAt.getTime()).toBeGreaterThan(before.lastSeenAt.getTime());

    await upsertPostings([norm("remotive", raw({ title: "Desenvolvedor Full Stack Pleno" }))]);
    const changed = await prisma.opportunity.findUniqueOrThrow({ where: { id: ref!.id } });
    expect(changed.title).toBe("Desenvolvedor Full Stack Pleno");
    expect(changed.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });
});
