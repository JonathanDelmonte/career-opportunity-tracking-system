import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { DATASET_KEYS, MARKET_DATASETS, type DatasetKey } from "@/modules/market/datasets";
import { findFacts, forgetFacts } from "@/modules/market/facts";
import { ensureMarketFeeds, feedKey, refreshDataset, storeReading, toRows } from "@/modules/market/refresh";
import { datasetStatuses, marketReading } from "@/modules/market/source-status";
import { dueDatasets, marketMaintenance, marketTick } from "@/modules/market/tick";
import type { DatasetReading, Observation } from "@/modules/market/types";
import { schedulerStatus } from "@/modules/search/scheduler";
import { USER_AGENT } from "@/modules/sources/http";
import { makeProfile, makeUser, resetDatabase } from "./helpers";
import { NOW, setClock, WEEK } from "./market-fixture";

/** Leitura das fontes de mercado: gravação, agenda, falhas e as contas das vagas lidas pelo Farol. */

beforeEach(async () => {
  setClock();
  await resetDatabase();
  forgetFacts();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const later = (minutes: number, from = NOW) => new Date(from.getTime() + minutes * 60_000);
const DAY = 24 * 60;

/** Resposta do ONS com `months` meses, todos com o mesmo valor em milhares. */
const ons = (months: number, thousands = 40) =>
  JSON.stringify({
    description: { releaseDate: "2026-12-15T00:00:00.000Z" },
    months: Array.from({ length: months }, (_, i) => {
      const d = new Date(Date.UTC(2026, 9 - (months - 1 - i), 1));
      return { year: String(d.getUTCFullYear()), month: d.toLocaleString("en-US", { month: "long", timeZone: "UTC" }), value: String(thousands) };
    }),
  });
/** Troca a internet por uma resposta fixa (texto ou código de erro) e anota os endereços. */
function answer(body: string | number): { url: string; agent: string | undefined }[] {
  const calls: { url: string; agent: string | undefined }[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    calls.push({ url: String(input instanceof Request ? input.url : input), agent: headers["user-agent"] });
    return typeof body === "number" ? new Response("erro", { status: body }) : new Response(body, { status: 200 });
  });
  return calls;
}
const feed = (key: DatasetKey) => prisma.sourceFeed.findUniqueOrThrow({ where: { key: feedKey(key) } });

/** Leitura pronta, com um número por mês. A fonte do ONS exige pelo menos 36. */
const reading = (value: number, count = 40, releasedAt: string | null = "2026-12-15"): DatasetReading => ({
  releasedAt,
  observations: Array.from({ length: count }, (_, i): Observation => ({ indicator: "vacancies.tech_sector", country: "GB", period: `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`, value })),
});

describe("linhas do banco", () => {
  it("indicador fora do catálogo é erro; número inválido e repetição não entram", () => {
    const base = { country: "GB", period: "2025" };
    expect(() => toRows("ashe", [{ ...base, indicator: "salario", value: 1 }])).toThrow("Indicador fora do catálogo: salario");
    const rows = toRows("ashe", [
      { ...base, indicator: "salary.year", segment: "p50", value: 60_000, currency: "GBP" },
      { ...base, indicator: "salary.year", segment: "p50", value: 1 },
      { ...base, indicator: "salary.year", segment: "p10", value: Number.NaN },
      { ...base, indicator: "jobs.employed", value: 10, sample: 5, flag: "provisional" },
    ]);
    expect(rows).toEqual([
      { dataset: "ashe", indicator: "jobs.employed", country: "GB", occupation: "", segment: "", period: "2025", value: 10, currency: null, sample: 5, flag: "provisional" },
      { dataset: "ashe", indicator: "salary.year", country: "GB", occupation: "", segment: "p50", period: "2025", value: 60_000, currency: "GBP", sample: null, flag: null },
    ]);
  });
});

describe("gravação de uma leitura", () => {
  const stored = () => prisma.marketDataset.findUniqueOrThrow({ where: { key: "ons_vacancies" } });

  it("troca todos os números de uma vez; leitura igual só muda a data", async () => {
    expect(await storeReading("ons_vacancies", reading(100), NOW)).toEqual({ rows: 40, changed: true });
    expect(await storeReading("ons_vacancies", reading(100), later(DAY))).toEqual({ rows: 40, changed: false });
    expect(await stored()).toMatchObject({ rowCount: 40, readAt: later(DAY), changedAt: NOW, releasedAt: new Date("2026-12-15T00:00:00Z") });

    expect(await storeReading("ons_vacancies", reading(200, 38), later(2 * DAY))).toEqual({ rows: 38, changed: true });
    expect(await stored()).toMatchObject({ rowCount: 38, changedAt: later(2 * DAY) });
    expect(await prisma.marketObservation.groupBy({ by: ["value"], _count: true })).toEqual([{ value: 200, _count: 38 }]);
  });

  it("a mesma tabela com nova data de publicação conta como mudança", async () => {
    await storeReading("ons_vacancies", reading(100), NOW);
    expect((await storeReading("ons_vacancies", reading(100, 40, "2027-01-19"), later(DAY))).changed).toBe(true);
  });

  it("resposta pequena demais é recusada, e valem os números de antes", async () => {
    await storeReading("ons_vacancies", reading(100, 90), NOW);
    await expect(storeReading("ons_vacancies", reading(5, 10), later(DAY))).rejects.toMatchObject({ name: "SourceError", kind: "invalid_response", message: expect.stringContaining("menos números que o esperado") });
    // Passa do mínimo, mas perdeu mais da metade: a fonte mudou de formato ou falhou no meio.
    await expect(storeReading("ons_vacancies", reading(5, 44), later(DAY))).rejects.toThrow("menos da metade dos números");
    expect(await prisma.marketObservation.groupBy({ by: ["value"], _count: true })).toEqual([{ value: 100, _count: 90 }]);
    expect(await stored()).toMatchObject({ readAt: NOW });
  });
});

describe("agenda das leituras", () => {
  it("lê quando vence e só volta a ler no intervalo da fonte", async () => {
    await ensureMarketFeeds();
    const calls = answer(ons(40));
    expect(await refreshDataset("ons_vacancies")).toEqual({ key: "ons_vacancies", status: "ok", changed: true });
    expect(calls).toHaveLength(1);
    // Identificação genérica: nada da conta nem do repositório vai para a fonte.
    expect(calls[0]!.agent).toBe(USER_AGENT);
    expect(await feed("ons_vacancies")).toMatchObject({ lastStatus: "ok", itemCount: 40, consecutiveErrors: 0, nextFetchAt: later(MARKET_DATASETS.ons_vacancies.everyDays * DAY - 15), leaseUntil: null });

    expect((await refreshDataset("ons_vacancies")).status).toBe("skipped");
    expect(calls).toHaveLength(1);
  });

  it("duas execuções ao mesmo tempo não leem a mesma fonte duas vezes", async () => {
    await ensureMarketFeeds();
    const calls = answer(ons(40));
    const results = await Promise.all([refreshDataset("ons_vacancies"), refreshDataset("ons_vacancies"), refreshDataset("ons_vacancies")]);
    expect(results.map((r) => r.status).sort()).toEqual(["ok", "skipped", "skipped"]);
    expect(calls).toHaveLength(1);
  });

  it("falha espera cada vez mais, até um dia, e guarda os números e o motivo", async () => {
    await ensureMarketFeeds();
    answer(ons(40));
    await refreshDataset("ons_vacancies");
    let now = later(30 * DAY);
    answer(404);
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) {
      expect((await refreshDataset("ons_vacancies", now)).status).toBe("error");
      const { nextFetchAt } = await feed("ons_vacancies");
      waits.push((nextFetchAt.getTime() - now.getTime()) / 3_600_000);
      now = nextFetchAt;
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 24, 24]);
    expect((await feed("ons_vacancies")).lastError).toContain("ONS");
    expect(await prisma.marketObservation.count({ where: { dataset: "ons_vacancies" } })).toBe(40);

    answer(ons(41));
    expect(await refreshDataset("ons_vacancies", now)).toMatchObject({ status: "ok", changed: true });
    expect(await feed("ons_vacancies")).toMatchObject({ lastStatus: "ok", lastError: null, consecutiveErrors: 0 });
  });
});

describe("rodada do agendador", () => {
  it("lê tudo o que venceu; as fontes fora do ar não impedem as outras", async () => {
    expect(await dueDatasets()).toBe(DATASET_KEYS.length);
    const calls = answer(404);
    const live = DATASET_KEYS.filter((k) => MARKET_DATASETS[k].mode === "live");
    expect(await marketTick({ deadline: Date.now() + 120_000 })).toEqual({ read: DATASET_KEYS.length, failed: live.length });
    expect(calls.length).toBeGreaterThanOrEqual(live.length);
    expect(new Set(calls.map((c) => c.agent))).toEqual(new Set([USER_AGENT]));
    // Os arquivos que acompanham o Farol e as contas das vagas não dependem da internet.
    expect((await prisma.marketDataset.findMany({ select: { key: true }, orderBy: { key: "asc" } })).map((d) => d.key)).toEqual(["ashe", "bls", "farol_vacancies", "jobbank", "onet", "so_salaries"]);

    const summary = await marketReading();
    expect(summary).toMatchObject({ total: DATASET_KEYS.length, read: 6, lastReadAt: NOW });
    expect(summary.failing).toHaveLength(live.length);
    const statuses = new Map((await datasetStatuses()).map((s) => [s.key, s]));
    expect(statuses.get("worldbank")).toMatchObject({ rows: 0, readAt: null, latest: null, nextReadAt: later(60), error: expect.stringContaining("Banco Mundial") });
    // Projeções não contam como o período mais novo, e o arquivo mostra o dia em que foi montado.
    expect(statuses.get("bls")).toMatchObject({ latest: "2025", error: null, nextReadAt: null });
    expect(statuses.get("bls")!.readAt!.toISOString()).toMatch(/^2026-12-\d\dT00:00:00/);
    expect(statuses.get("farol_vacancies")).toMatchObject({ latest: WEEK, error: null });

    // Nada venceu: a rodada seguinte não lê nada. As telas de fontes de vagas não mostram estas linhas.
    expect(await marketTick({ deadline: Date.now() + 120_000 })).toEqual({ read: 0, failed: 0 });
    expect(await dueDatasets()).toBe(0);
    expect((await schedulerStatus()).feeds).toEqual([]);
  });

  it("sem tempo para terminar, não começa nenhuma leitura", async () => {
    const calls = answer(404);
    expect(await marketTick({ deadline: Date.now() + 20_000 })).toEqual({ read: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("a limpeza tira o que saiu do catálogo e deixa o resto", async () => {
    await storeReading("ons_vacancies", reading(100), NOW);
    await ensureMarketFeeds();
    await prisma.marketDataset.create({ data: { key: "antiga", contentHash: "x", rowCount: 1, readAt: NOW, changedAt: NOW } });
    await prisma.marketObservation.create({ data: { dataset: "antiga", indicator: "salary.year", country: "GB", period: "2020", value: 1 } });
    await prisma.sourceFeed.create({ data: { key: "market:antiga", source: "market", nextFetchAt: NOW } });
    await marketMaintenance();
    expect((await prisma.marketDataset.findMany()).map((d) => d.key)).toEqual(["ons_vacancies"]);
    expect(await prisma.marketObservation.count()).toBe(40);
    expect(await prisma.sourceFeed.count({ where: { source: "market" } })).toBe(DATASET_KEYS.length);
  });
});

describe("números na memória", () => {
  it("a consulta só volta ao banco depois que alguma fonte muda", async () => {
    await storeReading("ons_vacancies", reading(100), NOW);
    const read = async () => (await findFacts({ indicators: ["vacancies.tech_sector"] }))[0]!.value;
    expect(await read()).toBe(100);
    // Mudança direto no banco, sem leitura: a memória continua valendo.
    await prisma.marketObservation.updateMany({ data: { value: 1 } });
    setClock(later(5));
    expect(await read()).toBe(100);
    await storeReading("ons_vacancies", reading(300), later(5));
    setClock(later(6));
    expect(await read()).toBe(300);
  });

  it("filtra por país, profissão, começo do segmento e período", async () => {
    await prisma.marketObservation.createMany({
      data: toRows("farol_vacancies", [
        { indicator: "farol.share", country: "WW", segment: "tech:Python", period: "2026-W51", value: 1 },
        { indicator: "farol.share", country: "WW", segment: "tech:Python", period: WEEK, value: 2 },
        { indicator: "farol.share", country: "WW", segment: "mode:REMOTE", period: WEEK, value: 3 },
        { indicator: "farol.share", country: "DE", segment: "tech:Python", period: WEEK, value: 4 },
        { indicator: "farol.share", country: "WW", occupation: "ciencia-de-dados", segment: "tech:Python", period: WEEK, value: 5 },
      ]),
    });
    const values = async (filter: Partial<Parameters<typeof findFacts>[0]>) => (await findFacts({ indicators: ["farol.share"], ...filter })).map((f) => f.value).sort();
    expect(await values({ countries: ["WW"], occupations: [""], segmentPrefix: "tech:" })).toEqual([1, 2]);
    expect(await values({ countries: ["WW"], occupations: [""], segmentPrefix: "tech:", since: WEEK })).toEqual([2]);
    expect(await values({ countries: ["DE"] })).toEqual([4]);
    expect(await values({ occupations: ["ciencia-de-dados"] })).toEqual([5]);
    expect(await values({ datasets: ["bls"] })).toEqual([]);
  });
});

describe("vagas lidas pelo Farol", () => {
  let n = 0;
  const vacancy = (over: Partial<Prisma.OpportunityCreateManyInput> = {}): Prisma.OpportunityCreateManyInput => {
    n++;
    return {
      source: "arbeitnow", externalId: `v${n}`, url: `https://example.com/${n}`, title: "Backend Developer (Python)", company: `Empresa ${n % 5}`, countryCodes: ["DE"], remoteScope: [], workMode: "ONSITE",
      language: "en", requiredLanguages: [], tags: [], description: "We use Python and PostgreSQL. Bachelor degree required.", dedupKey: `d${n}`, contentHash: `h${n}`, ...over,
    };
  };
  const many = (count: number, over: Partial<Prisma.OpportunityCreateManyInput> = {}) => Array.from({ length: count }, () => vacancy(over));
  const value = async (where: Prisma.MarketObservationWhereInput) => (await prisma.marketObservation.findFirst({ where: { dataset: "farol_vacancies", ...where } }))?.value ?? null;

  it("conta só vagas públicas, abertas, sem repetição, de tecnologia e de fontes que permitem publicar contagens", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await prisma.opportunity.createMany({ data: [...many(24), ...many(12, { countryCodes: ["PT"], language: "pt", title: "Pessoa Desenvolvedora Back-end", workMode: "REMOTE", remoteScope: ["WORLDWIDE"], description: "Python e Docker." })] });
    const first = await prisma.opportunity.findFirstOrThrow();
    await prisma.opportunity.createMany({
      data: [
        ...many(3, { source: "adzuna" }),
        ...many(3, { source: "jooble" }),
        ...many(3, { source: "email", ownerProfileId: profile.id }),
        ...many(3, { ownerProfileId: profile.id }),
        ...many(3, { closedAt: NOW }),
        ...many(3, { canonicalId: first.id, source: "remotive" }),
        ...many(3, { title: "Sales Manager" }),
      ],
    });
    await ensureMarketFeeds();
    expect(await refreshDataset("farol_vacancies")).toMatchObject({ status: "ok", changed: true });

    expect(await value({ indicator: "farol.open", country: "WW", occupation: "" })).toBe(36);
    expect(await value({ indicator: "farol.open", country: "DE", occupation: "" })).toBe(24);
    expect(await prisma.marketObservation.findFirst({ where: { indicator: "farol.share", country: "WW", occupation: "", segment: "tech:Python" } })).toMatchObject({ value: 100, sample: 36, period: WEEK });
    expect(await value({ indicator: "farol.share", country: "WW", occupation: "", segment: "ad:pt" })).toBeCloseTo(33.3, 1);
    expect(await value({ indicator: "farol.share", country: "WW", occupation: "", segment: "remote:BR" })).toBeCloseTo(33.3, 1);
    // Com menos de 30 vagas, o país tem a contagem, mas nenhum percentual.
    expect(await prisma.marketObservation.count({ where: { indicator: "farol.share", country: { not: "WW" } } })).toBe(0);
    // Nada das vagas privadas aparece nas empresas nem nas contagens.
    expect((await prisma.marketObservation.findMany({ where: { indicator: "farol.company" } })).reduce((sum, r) => sum + r.value, 0)).toBe(36);
  });

  it("cada semana guarda a sua conta: a mesma semana é refeita, e as mais antigas saem depois de dois anos", async () => {
    await prisma.opportunity.createMany({ data: many(5) });
    await prisma.marketObservation.create({ data: { dataset: "farol_vacancies", indicator: "farol.open", country: "WW", period: "2024-W40", value: 9 } });
    await prisma.marketObservation.create({ data: { dataset: "farol_vacancies", indicator: "farol.open", country: "WW", period: "2025-W10", value: 8 } });
    await ensureMarketFeeds();
    const again = (now: Date) => prisma.sourceFeed.update({ where: { key: feedKey("farol_vacancies") }, data: { nextFetchAt: now } });
    const weeks = async () => (await prisma.marketObservation.findMany({ where: { indicator: "farol.open", country: "WW", occupation: "" }, orderBy: { period: "asc" } })).map((r) => [r.period, r.value]);

    await refreshDataset("farol_vacancies");
    expect(await weeks()).toEqual([["2025-W10", 8], [WEEK, 5]]);

    // Uma vaga fechou e a conta da mesma semana é refeita.
    await prisma.opportunity.updateMany({ where: { externalId: `v${n}` }, data: { closedAt: NOW } });
    await again(NOW);
    await refreshDataset("farol_vacancies", later(DAY));
    expect(await weeks()).toEqual([["2025-W10", 8], [WEEK, 4]]);

    // A semana seguinte entra ao lado, mesmo com poucas vagas: a queda pela metade não vale para as contas do Farol.
    await prisma.opportunity.updateMany({ data: { closedAt: NOW } });
    await prisma.opportunity.createMany({ data: many(1) });
    await again(NOW);
    expect((await refreshDataset("farol_vacancies", later(7 * DAY))).status).toBe("ok");
    expect(await weeks()).toEqual([["2025-W10", 8], [WEEK, 4], ["2026-W53", 1]]);
    expect(await prisma.marketDataset.findUniqueOrThrow({ where: { key: "farol_vacancies" } })).toMatchObject({ rowCount: await prisma.marketObservation.count({ where: { dataset: "farol_vacancies" } }) });
  });

  it("sem nenhuma vaga, a conta é zero, e não um erro", async () => {
    await ensureMarketFeeds();
    expect((await refreshDataset("farol_vacancies")).status).toBe("ok");
    expect(await value({ indicator: "farol.open", country: "WW", occupation: "" })).toBe(0);
  });
});
