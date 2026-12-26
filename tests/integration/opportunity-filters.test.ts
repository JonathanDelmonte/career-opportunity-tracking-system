import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { paramsOf } from "@/lib/search-params";
import { opportunitiesHref, opportunityPage, parseFilters, type OpportunityFilters } from "@/modules/opportunities/filters";
import { foundJobs, listMatches, setMatchStatus } from "@/modules/opportunities/service";
import type { Prisma } from "@/generated/prisma/client";
import { makeProfile, makeUser, META, resetDatabase } from "./helpers";

/** Filtros da lista de vagas e gráficos das vagas encontradas: o que se conta é o que a lista abre. */

let ana: string;
let profileId: string;
let counter = 0;

async function job(title: string, over: Partial<Prisma.OpportunityCreateInput> = {}, match: Partial<Prisma.OpportunityMatchUncheckedCreateInput> = {}) {
  const n = ++counter;
  const o = await prisma.opportunity.create({
    data: { source: "remotive", externalId: `v${n}`, url: `https://example.com/v${n}`, title, company: "Exemplo", category: "EMPLOYMENT", area: "OTHER", dedupKey: `v${n}`, contentHash: `v${n}`, ...over },
  });
  return prisma.opportunityMatch.create({ data: { profileId, opportunityId: o.id, foundVia: [o.source], ...match } });
}

const titles = async (params: Record<string, string>, page?: string) => {
  const at = page ? opportunityPage(page) : null;
  const { rows, total } = await listMatches(ana, profileId, parseFilters(params, at), at);
  expect(rows).toHaveLength(total);
  return rows.map((r) => r.opportunity.title).sort();
};

beforeEach(async () => {
  await resetDatabase();
  ana = await makeUser("ana@example.com");
  profileId = (await makeProfile(ana)).id;
  await job("Analista de dados", { category: "EMPLOYMENT", area: "SOFTWARE", workMode: "ONSITE", countryCodes: ["BR"] }, { operationIds: ["op1"] });
  await job("Estágio em marketing", { category: "INTERNSHIP", area: "MARKETING", workMode: "HYBRID", countryCodes: ["BR"] }, { operationIds: ["op1"] });
  await job("Trainee na Europa", { category: "TRAINEE", area: "FINANCE", countryCodes: ["PT", "ES"] }, { status: "SAVED", operationIds: ["op2"] });
  await job("Jovem aprendiz", { category: "APPRENTICESHIP", area: "MANAGEMENT", workMode: "ONSITE" });
  await job("Suporte remoto", { category: null, area: "SOFTWARE", workMode: "REMOTE", countryCodes: ["PT"], remoteScope: ["BR"] });
  await job("Garçom em Lisboa", { workMode: "ONSITE", countryCodes: ["PT"] });
  await job("Vaga em dois países", { workMode: "ONSITE", countryCodes: ["BR", "PT"] });
  await job("Descartada", { category: "VOLUNTEER", area: "HEALTH", workMode: "ONSITE", countryCodes: ["DE"] }, { status: "DISCARDED" });
});

describe("filtros da lista", () => {
  it("por tipo: emprego é tudo o que não tem um tipo próprio", async () => {
    expect(await titles({ aba: "all", tipo: "estagios" })).toEqual(["Estágio em marketing"]);
    expect(await titles({ aba: "all", tipo: "programas-de-formacao" })).toEqual(["Jovem aprendiz", "Trainee na Europa"]);
    expect(await titles({ aba: "all", tipo: "empregos" })).toEqual(["Analista de dados", "Garçom em Lisboa", "Suporte remoto", "Vaga em dois países"]);
    expect(await titles({ aba: "all", tipo: "estagios;programas-de-formacao" })).toEqual(["Estágio em marketing", "Jovem aprendiz", "Trainee na Europa"]);
  });

  it("por área, inclusive as que o Farol não identificou", async () => {
    expect(await titles({ aba: "all", area: "software" })).toEqual(["Analista de dados", "Suporte remoto"]);
    expect(await titles({ aba: "all", area: "nao-identificada" })).toEqual(["Garçom em Lisboa", "Vaga em dois países"]);
    expect(await titles({ aba: "all", area: "software;marketing" })).toEqual(["Analista de dados", "Estágio em marketing", "Suporte remoto"]);
  });

  it("por lugar: a remota não conta em país nenhum, e fora do país é onde a residência não está", async () => {
    expect(await titles({ aba: "all", lugar: "remoto" })).toEqual(["Suporte remoto"]);
    expect(await titles({ aba: "all", lugar: "BR" })).toEqual(["Analista de dados", "Estágio em marketing", "Vaga em dois países"]);
    expect(await titles({ aba: "all", lugar: "PT" })).toEqual(["Garçom em Lisboa", "Trainee na Europa", "Vaga em dois países"]);
    expect(await titles({ aba: "all", lugar: "exterior" })).toEqual(["Garçom em Lisboa", "Trainee na Europa"]);
    expect(await titles({ aba: "all", lugar: "nao-informado" })).toEqual(["Jovem aprendiz"]);
  });

  it("para quem mora em outro país, fora é outro lugar", async () => {
    await prisma.personalInformation.update({ where: { profileId }, data: { countryOfResidence: "PT" } });
    expect(await titles({ aba: "all", lugar: "exterior" })).toEqual(["Analista de dados", "Estágio em marketing"]);
    expect((await foundJobs(ana, profileId)).home).toBe("PT");
  });

  it("os filtros se somam, com a aba, a operação e o texto", async () => {
    expect(await titles({ lugar: "PT" })).toEqual(["Garçom em Lisboa", "Vaga em dois países"]);
    expect(await titles({ aba: "all", lugar: "PT", operacao: "op2" })).toEqual(["Trainee na Europa"]);
    expect(await titles({ aba: "all", lugar: "BR", area: "software", q: "ANALISTA" })).toEqual(["Analista de dados"]);
    expect(await titles({ aba: "discarded", tipo: "voluntariado" })).toEqual(["Descartada"]);
  });

  it("uma página que não existe mais mostra a última", async () => {
    const list = await listMatches(ana, profileId, parseFilters({ aba: "all", pagina: "9" }));
    expect([list.page, list.pages, list.rows.length]).toEqual([1, 1, 7]);
  });
});

describe("páginas de cada tipo", () => {
  it("mostram só as delas, e as abas contam só essas", async () => {
    expect(await titles({ aba: "all" }, "internacionais")).toEqual(["Garçom em Lisboa", "Trainee na Europa"]);
    expect(await titles({ aba: "all", lugar: "ES" }, "internacionais")).toEqual(["Trainee na Europa"]);
    // Um país que é também o da pessoa não abre a página para o que está nele.
    expect(await titles({ aba: "all", lugar: "BR" }, "internacionais")).toEqual([]);
    expect(await titles({ aba: "all", tipo: "voluntariado" }, "estagios")).toEqual(["Estágio em marketing"]);
    const at = opportunityPage("internacionais");
    const page = await listMatches(ana, profileId, parseFilters({}, at), at);
    expect(page.statusCount).toEqual({ NEW: 1, SAVED: 1, DISCARDED: 1 });
    expect(page.breakdown.kinds).toEqual([{ key: "empregos", count: 1 }]);
  });
});

describe("vagas encontradas", () => {
  it("cada número é o total da lista que ele abre", async () => {
    for (const operationId of [null, "op1", "op2"]) {
      const jobs = await foundJobs(ana, profileId, operationId);
      const opens = async (count: number, filter: Partial<OpportunityFilters>) => {
        const href = opportunitiesHref({ tab: "all", operationId, ...filter });
        expect((await listMatches(ana, profileId, parseFilters(paramsOf(href)))).total, href).toBe(count);
      };
      await opens(jobs.total, {});
      for (const s of jobs.kinds) await opens(s.count, { kinds: [s.key] });
      for (const s of jobs.areas) await opens(s.count, { areas: [s.key] });
      for (const s of jobs.places) await opens(s.count, { place: s.key });
      await opens(jobs.abroad, { place: "exterior" });
    }
  });

  it("vêm da maior para a menor, com o que o anúncio não diz no fim, sem as descartadas", async () => {
    const jobs = await foundJobs(ana, profileId);
    expect(jobs.total).toBe(7);
    expect(jobs.kinds).toEqual([{ key: "empregos", count: 4 }, { key: "estagios", count: 1 }, { key: "programas-de-formacao", count: 2 }]);
    expect(jobs.places).toEqual([{ key: "BR", count: 3 }, { key: "PT", count: 3 }, { key: "ES", count: 1 }, { key: "remoto", count: 1 }, { key: "nao-informado", count: 1 }]);
    expect(jobs.areas.map((a) => a.key)).toEqual(["SOFTWARE", "MANAGEMENT", "FINANCE", "MARKETING", "OTHER"]);
    expect(jobs.areas.at(-1)).toEqual({ key: "OTHER", count: 2 });
  });

  it("a vaga guardada antes de existir a área é classificada antes de contar", async () => {
    const old = await job("Enfermeiro intensivista", { area: null, workMode: "ONSITE", countryCodes: ["BR"] });
    expect((await foundJobs(ana, profileId)).areas).toContainEqual({ key: "HEALTH", count: 1 });
    expect((await prisma.opportunity.findUniqueOrThrow({ where: { id: old.opportunityId } })).area).toBe("HEALTH");
  });

  it("não conta as de outra pessoa nem as que ela descartou depois", async () => {
    const bruno = await makeUser("bruno@example.com");
    expect((await foundJobs(bruno, profileId)).total).toBe(0);
    const [first] = (await listMatches(ana, profileId, parseFilters({ aba: "all", tipo: "estagios" }))).rows;
    await setMatchStatus(ana, profileId, first!.id, "DISCARDED", META);
    expect((await foundJobs(ana, profileId)).kinds.map((k) => k.key)).toEqual(["empregos", "programas-de-formacao"]);
  });
});
