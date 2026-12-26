import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createOperation, duplicateOperation, operationDraft } from "@/modules/operations/service";
import { saveCredential } from "@/modules/search/credentials";
import { dueAfter } from "@/modules/search/feed-state";
import { classifyPending, postingWhere } from "@/modules/search/filter";
import { matchPosting, POSTING_MATCH_SELECT, prepareCriteria, type SearchCriteria } from "@/modules/search/matching";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { allQueries, planQueries, type QuerySearch } from "@/modules/search/query-sources";
import { runOperation } from "@/modules/search/runner";
import { upsertPostings } from "@/modules/search/store";
import { normalizePosting } from "@/modules/sources/normalize";
import type { NormalizedPosting, RawPosting, SourceKey } from "@/modules/sources/types";
import { jobOperation, META, makeProfile, makeUser, resetDatabase } from "./helpers";
import { restMarket } from "./market-fixture";

/** O filtro das buscas feito no banco, a área guardada em cada vaga e as operações sem palavras-chave. */

const NOW = new Date("2026-12-25T12:00:00Z");
const DAY = 86_400_000;

/** Sorteio com semente: os mesmos casos em toda execução. */
function picker(seed: number) {
  let x = seed;
  const next = () => (x = (x * 48_271) % 2_147_483_647) / 2_147_483_647;
  const one = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const some = <T>(list: readonly T[], chance: number, max = 2): T[] => (next() < chance ? [...new Set(Array.from({ length: 1 + Math.floor(next() * max) }, () => one(list)))] : []);
  return { next, one, some };
}

const posting = (raw: Partial<RawPosting> & { title: string; externalId: string }, source: SourceKey = "remotive", feedKey: string = source) =>
  normalizePosting(source, { url: `https://example.com/${raw.externalId}`, sourceUrl: null, company: `Empresa ${raw.externalId}`, ...raw }, { feedKey })!;

beforeEach(resetDatabase);

describe("as regras no banco e na memória", () => {
  const TITLES = ["Desenvolvedor Java Pleno", "JavaScript Developer", "Estágio em Dados", "Jovem Aprendiz Administrativo", "Senior Sales Manager", "C++ Engineer", "Data Analyst Intern", "Nurse", "Programa de Trainee 2027", "Full Stack Developer (Remote)", "Pessoa Enfermeira", "Auxiliar de Logística"];
  const TAGS = ["java", "front-end", "Vendas", "Data Science", "c++", "estágio"];
  const PLACES = ["São Paulo, SP, Brasil", "Belo Horizonte, MG", "Lisboa, Portugal", "Berlin, Germany", "Remote - USA", "Worldwide", "LATAM", "Europe", "London, UK or Berlin, Germany", "Porto Alegre - RS", "Porto, Portugal", "Lisbon", "Contagem, Minas Gerais", null];
  const TEXTS = ["Trabalho com Python e Django.", "Kundenservice in Berlin", "Java and SQL required", null];
  const WORDS = ["java", "javascript", "dados", "data analyst", "full stack", "c++", "vendas", "python", "kundenservice berlin", "estágio"];
  const MODES = ["REMOTE", "ONSITE", "HYBRID", null] as const;

  it("300 vagas e 200 buscas sorteadas: o mesmo resultado", async () => {
    const { next, one, some } = picker(20_261_225);
    const list = Array.from({ length: 300 }, (_, i) =>
      posting({
        externalId: `v${i}`,
        title: one(TITLES),
        tags: some(TAGS, 0.6),
        locationText: one(PLACES),
        workMode: one(MODES),
        employmentFields: some(["full_time", "contract", "internship", "Aprendiz"], 0.6, 1),
        description: one(TEXTS),
        postedAt: next() < 0.8 ? new Date(NOW.getTime() - Math.floor(next() * 90) * DAY) : null,
        expiresAt: next() < 0.2 ? new Date(NOW.getTime() + (next() < 0.5 ? -DAY : DAY)) : null,
      }),
    );
    await upsertPostings(list, { now: NOW });
    await prisma.opportunity.updateMany({ where: { externalId: { in: list.filter(() => next() < 0.1).map((p) => p.externalId) } }, data: { closedAt: NOW } });
    const rows = await prisma.opportunity.findMany({ select: { ...POSTING_MATCH_SELECT, description: true } });
    expect(rows).toHaveLength(300);

    let found = 0;
    for (let i = 0; i < 200; i++) {
      const criteria: SearchCriteria = {
        keywords: some(WORDS, 0.6),
        excludedKeywords: some(["senior", "java", "estagio"], 0.2, 1),
        searchDescription: next() < 0.4,
        areas: some(["SOFTWARE", "DATA", "SALES", "HEALTH"], 0.4),
        countries: some(["BR", "PT", "DE", "US", "GB", "EUROPE", "LATAM"], 0.4, 3),
        excludedCountries: some(["US", "DE", "EUROPE", "LATAM", "BR"], 0.4),
        cities: some(["São Paulo", "Berlin", "Lisboa", "Londres", "Porto", "Porto, Portugal", "Belo Horizonte, MG", "Minas Gerais"], 0.4),
        workModes: some(["REMOTE", "ONSITE", "HYBRID"] as const, 0.4),
        contractTypes: some(["INTERNSHIP", "APPRENTICESHIP", "FREELANCE", "CLT"] as const, 0.3),
        seniorities: some(["INTERN", "SENIOR", "MID"], 0.3),
        languages: some(["pt", "en", "de"], 0.2),
        salaryMin: null,
        salaryCurrency: null,
        salaryPeriod: null,
        maxAgeDays: next() < 0.5 ? one([7, 30, 60]) : null,
      };
      const prepared = prepareCriteria(criteria);
      const explicit = next() < 0.4;
      const fromDatabase = await prisma.opportunity.findMany({ where: postingWhere(prepared, NOW, { explicit }), select: { id: true } });
      const inMemory = rows.filter((r) => matchPosting(r, prepared, NOW, { explicit }).matched).map((r) => r.id);
      expect(fromDatabase.map((r) => r.id).sort(), JSON.stringify({ criteria, explicit })).toEqual(inMemory.sort());
      // Nenhuma condição pode dar nulo: a pesquisa avulsa também usa o contrário do filtro.
      expect(await prisma.opportunity.count({ where: { NOT: postingWhere(prepared, NOW, { explicit }) } }), JSON.stringify({ criteria, explicit })).toBe(300 - inMemory.length);
      found += inMemory.length;
    }
    // Um sorteio que nunca acha nada não provaria nada.
    expect(found).toBeGreaterThan(1_000);
  });

  it("palavra inteira: “java” não acha “JavaScript”, nem no título nem na descrição", async () => {
    await upsertPostings([posting({ externalId: "a", title: "JavaScript Developer", description: "JavaScript e Node." }), posting({ externalId: "b", title: "Desenvolvedor C++", description: "Java" })], { now: NOW });
    const ids = async (keywords: string[], searchDescription = false) =>
      (await prisma.opportunity.findMany({ where: postingWhere(prepareCriteria({ ...EMPTY, keywords, searchDescription }), NOW), select: { externalId: true } })).map((r) => r.externalId);
    expect(await ids(["java"])).toEqual([]);
    expect(await ids(["java"], true)).toEqual(["b"]);
    expect(await ids(["c++"])).toEqual(["b"]);
  });
});

const EMPTY: SearchCriteria = {
  keywords: [], excludedKeywords: [], searchDescription: false, areas: [], countries: [], excludedCountries: [], cities: [], workModes: [], contractTypes: [], seniorities: [], languages: [],
  salaryMin: null, salaryCurrency: null, salaryPeriod: null, maxAgeDays: null,
};

describe("área e palavras guardadas na vaga", () => {
  const stored = () => prisma.opportunity.findMany({ select: { externalId: true, area: true, titleWords: true, tagWords: true, placeWords: true, descriptionWords: true, updatedAt: true }, orderBy: { externalId: "asc" } });

  it("entram com a vaga e acompanham as mudanças do anúncio", async () => {
    await upsertPostings([posting({ externalId: "a", title: "Analista de Dados, Dados", tags: ["SQL"], locationText: "Belo Horizonte, MG", description: "Dados e mais dados." })], { now: NOW });
    expect((await stored())[0]).toMatchObject({ area: "DATA", titleWords: " analista de dados ", tagWords: " sql ", placeWords: " belo horizonte mg ", descriptionWords: " dados e mais " });
    await upsertPostings([posting({ externalId: "a", title: "Vendedora", locationText: null })], { now: NOW });
    expect((await stored())[0]).toMatchObject({ area: "SALES", titleWords: " vendedora ", tagWords: "", placeWords: "", descriptionWords: "" });
  });

  it("as vagas de antes são classificadas uma vez, sem contar como alteradas", async () => {
    const list = Array.from({ length: 620 }, (_, i) => posting({ externalId: `v${String(i).padStart(3, "0")}`, title: i % 2 ? "Data Analyst" : "Programa de Trainee", locationText: "Lisboa, Portugal", description: "Texto da vaga." }));
    await upsertPostings(list, { now: NOW });
    const before = await stored();
    await prisma.$executeRaw`UPDATE "Opportunity" SET "area" = NULL, "titleWords" = '', "tagWords" = '', "placeWords" = '', "descriptionWords" = ''`;
    // Duas rodadas ao mesmo tempo dividem o trabalho.
    const [one, other] = await Promise.all([classifyPending(), classifyPending()]);
    expect(one + other).toBe(620);
    expect(await stored()).toEqual(before);
    expect(new Set(before.map((r) => r.area))).toEqual(new Set(["DATA", "OTHER"]));
    expect(await classifyPending()).toBe(0);
  });
});

describe("operações com área, objetivo e países deixados de fora", () => {
  const BOARD = "lever:empresa-ficticia";

  /** Fontes já lidas há pouco, para a execução usar só o que está gravado. */
  async function setup(postings: NormalizedPosting[]) {
    await restMarket();
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const read = { lastSuccessAt: NOW, lastAttemptAt: NOW, lastStatus: "ok", nextFetchAt: new Date(NOW.getTime() + 30 * DAY) };
    await prisma.sourceFeed.createMany({ data: [{ key: "remotive", source: "remotive", ...read }, { key: BOARD, source: "lever", ref: "empresa-ficticia", label: "Empresa Fictícia", ...read }] });
    await upsertPostings(postings, { now: NOW });
    const create = (over: Record<string, unknown>) => createOperation(ana, profile.id, jobOperation(over), { consent: true, meta: META });
    return { ana, profile, create };
  }

  it("sem palavras-chave: a lista geral só traz o que diz a área; o quadro da empresa, também o que não diz", async () => {
    const { create, profile } = await setup([
      posting({ externalId: "dados", title: "Data Analyst" }),
      posting({ externalId: "trainee", title: "Programa de Trainee 2027" }),
      posting({ externalId: "saude", title: "Nurse" }),
      posting({ externalId: "q-dados", title: "Data Engineer" }, "lever", BOARD),
      posting({ externalId: "q-trainee", title: "Programa de Trainee 2028" }, "lever", BOARD),
      posting({ externalId: "q-vendas", title: "Sales Manager" }, "lever", BOARD),
    ]);
    const op = await create({ areas: ["DATA"], sources: ["remotive", "himalayas"], boards: ["https://jobs.lever.co/empresa-ficticia"], intervalMinutes: 360, autoRun: true });
    const run = await runOperation(op.id, "SCHEDULE", { now: NOW });
    expect(run.sources.map((s) => [s.source, s.status, s.matched])).toEqual([["remotive", "ok", 1], [BOARD, "ok", 2], ["himalayas", "skipped", 0]]);
    expect(run.sources[2]!.message).toBe("Esta fonte precisa de palavras-chave.");
    const found = await prisma.opportunityMatch.findMany({ where: { profileId: profile.id }, select: { opportunity: { select: { externalId: true } } } });
    expect(found.map((m) => m.opportunity.externalId).sort()).toEqual(["dados", "q-dados", "q-trainee"]);
    // A frequência escolhida vale para a próxima execução.
    expect((await prisma.searchOperation.findUniqueOrThrow({ where: { id: op.id } })).nextRunAt).toEqual(dueAfter(NOW, 360));
  });

  it("mudar a área ou os países deixados de fora faz a próxima rodada olhar a fonte inteira", async () => {
    const { create } = await setup([
      posting({ externalId: "br", title: "Data Analyst", locationText: "Belo Horizonte, MG, Brasil" }),
      posting({ externalId: "us", title: "Data Analyst", locationText: "Remote - USA", workMode: "REMOTE" }),
      posting({ externalId: "mundo", title: "Data Analyst", locationText: "Worldwide", workMode: "REMOTE" }),
    ]);
    const op = await create({ keywords: ["data analyst"], autoRun: true });
    await prisma.opportunity.updateMany({ data: { updatedAt: new Date(NOW.getTime() - DAY) } });
    const run = (minutes: number) => runOperation(op.id, "SCHEDULE", { now: new Date(NOW.getTime() + minutes * 60_000) });
    expect((await run(0)).matched).toBe(3);
    expect((await run(30)).sources[0]).toMatchObject({ evaluated: 0, matched: 0 });
    await prisma.searchOperation.update({ where: { id: op.id }, data: { excludedCountries: ["US"] } });
    expect((await run(60)).sources[0]).toMatchObject({ matched: 2 });
    await prisma.searchOperation.update({ where: { id: op.id }, data: { areas: ["SALES"] } });
    const other = (await run(90)).sources[0]!;
    expect(other).toMatchObject({ matched: 0 });
    expect(other.evaluated).toBeUndefined();
  });

  it("a cópia leva o objetivo, a área e a frequência; o rascunho usa a área do perfil quando não há cargo", async () => {
    const { ana, profile, create } = await setup([]);
    const op = await create({ objective: "Primeiro estágio com uma equipe", keywords: ["dados"], areas: ["DATA"], excludedCountries: ["US"], intervalMinutes: 720 });
    expect(await duplicateOperation(ana, op.id, META)).toMatchObject({ objective: "Primeiro estágio com uma equipe", areas: ["DATA"], excludedCountries: ["US"], intervalMinutes: 720, status: "PAUSED" });
    await prisma.profilePreferences.upsert({ where: { profileId: profile.id }, create: { profileId: profile.id, desiredAreas: ["Dados", "Marketing digital", "Aprender"] }, update: { desiredAreas: ["Dados", "Marketing digital", "Aprender"] } });
    expect(await operationDraft(profile.id)).toMatchObject({ keywords: [], areas: ["DATA", "MARKETING"], excludedCountries: [], intervalMinutes: 30 });
    await prisma.profilePreferences.update({ where: { profileId: profile.id }, data: { desiredRoles: ["Analista de dados"] } });
    expect(await operationDraft(profile.id)).toMatchObject({ keywords: ["Analista de dados"], areas: [] });
  });

  it("as fontes de consulta não perguntam pelos países deixados de fora", async () => {
    const { ana, profile, create } = await setup([]);
    await saveCredential(ana, "adzuna", { appId: "app-de-teste", appKey: "chave-de-teste-1234567890" }, { dailyLimit: 100 });
    await saveCredential(ana, "jooble", { apiKey: "chave-de-teste-1234567890" }, { host: "br.jooble.org", dailyLimit: 100 });
    const { residence } = await eligibilityContextFor(profile.id);
    const plan = async (source: "adzuna" | "jobtech" | "jooble", over: Record<string, unknown>) => {
      const r = await planQueries(source, { search: await create({ keywords: ["python"], ...over }), userId: ana, residence, cursor: 0, manual: true, now: NOW });
      return "status" in r ? `${r.status}: ${r.message}` : r.queries.map((q) => q.describe);
    };
    expect(await plan("adzuna", { countries: ["BR", "US"], excludedCountries: ["US"] })).toEqual(["python (BR)"]);
    expect(await plan("adzuna", { excludedCountries: ["BR"] })).toBe("skipped: A Adzuna pesquisa um país por vez: escolha os países desta busca.");
    expect(await plan("jobtech", { countries: ["SE", "BR"] })).toEqual(["python"]);
    expect(await plan("jobtech", { countries: ["SE", "BR"], excludedCountries: ["SE"] })).toContain("skipped:");
    expect(await plan("jooble", {})).toEqual(["python — Brasil"]);
    expect(await plan("jooble", { excludedCountries: ["BR"] })).toContain("skipped: Sua chave do Jooble é de br.jooble.org (Brasil)");
  });

  it("cada fonte recebe o lugar do jeito dela, e o que rende mais vem antes", async () => {
    const ana = await makeUser("ana@example.com");
    await saveCredential(ana, "adzuna", { appId: "app-de-teste", appKey: "chave-de-teste-1234567890" }, { dailyLimit: 100 });
    await saveCredential(ana, "jooble", { apiKey: "chave-de-teste-1234567890" }, { host: "br.jooble.org", dailyLimit: 100 });
    const all = async (source: "adzuna" | "jobtech" | "jooble" | "himalayas", over: Partial<QuerySearch>) => {
      const r = await allQueries(source, { search: { keywords: ["python"], countries: [], excludedCountries: [], cities: [], maxAgeDays: null, ...over }, userId: ana, residence: "BR" });
      return "status" in r ? r.message : r.queries.map((q) => q.describe);
    };
    // A cidade diz o país, e fora do Brasil vai o nome em inglês.
    expect(await all("adzuna", { cities: ["Munique"] })).toEqual(["python (Munich, DE)"]);
    expect(await all("adzuna", { countries: ["BR", "DE", "FR"], cities: ["Juiz de Fora, MG", "Minas Gerais", "Munique"] })).toEqual(["python (Juiz de Fora, BR)", "python (Minas Gerais, BR)", "python (Munich, DE)"]);
    expect(await all("adzuna", { countries: ["BR"], cities: ["Munique"] })).toBe("As cidades desta busca ficam fora dos países que a Adzuna atende.");
    expect(await all("adzuna", { cities: ["Lisboa"] })).toBe("A Adzuna não atende Portugal.");
    // Muitos lugares num país só: pergunta pelo país, e o filtro escolhe.
    expect(await all("adzuna", { cities: ["Santos", "Campinas", "Sorocaba", "Osasco"] })).toEqual(["python (BR)"]);
    // Uma região vale pelos países dela que a fonte atende.
    const europe = (await all("adzuna", { keywords: ["enfermeiro", "nurse"], countries: ["EUROPE"], excludedCountries: ["GB"] })) as string[];
    expect(europe).toHaveLength(18);
    expect(europe).not.toContain("nurse (GB)");
    expect(europe.map((q) => q.split(" ")[0])).toEqual([...Array(9).fill("nurse"), ...Array(9).fill("enfermeiro")]);
    expect(await all("adzuna", { keywords: ["enfermeiro", "nurse"] })).toEqual(["enfermeiro (BR)", "nurse (BR)"]);
    expect(await all("himalayas", { keywords: ["analista de dados", "data analyst"] })).toEqual(["data analyst", "analista de dados"]);
    expect(await all("jobtech", { countries: ["EUROPE"] })).toEqual(["python"]);
    expect(await all("jobtech", { cities: ["Estocolmo"] })).toEqual(["python"]);
    expect(await all("jooble", { cities: ["Juiz de Fora", "Lisboa"] })).toEqual(["python — Juiz de Fora, MG"]);
    expect(await all("jooble", { cities: ["Lisboa"] })).toBe("Sua chave do Jooble é de br.jooble.org (Brasil), país que esta busca não inclui.");
  });
});
