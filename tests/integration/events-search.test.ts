import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { setAdapterForTests } from "@/modules/ai/adapters";
import { grantAiConsent } from "@/modules/ai/consent";
import { saveAiCredential } from "@/modules/ai/credentials";
import { processTask } from "@/modules/ai/queue";
import type { AdapterRequest } from "@/modules/ai/types";
import { EMPTY_CRITERIA, type EventCriteria } from "@/modules/events/criteria";
import { interpretQuery } from "@/modules/events/interpret";
import { readEventSources, sourceStates } from "@/modules/events/refresh";
import { setDismissed, setSavedStatus } from "@/modules/events/saved";
import { searchEvents, type EventSearchInput } from "@/modules/events/search";
import { readWebPages, searchWeb, webPages, webScope } from "@/modules/events/web";
import { webQuery } from "@/modules/events/web-query";
import type { EventSearchSource } from "@/modules/events/types";
import { eventOperationSchema } from "@/modules/operations/event-schemas";
import { createEventOperation } from "@/modules/operations/event-service";
import { credentialStatus, saveCredential } from "@/modules/search/credentials";
import { runOperation } from "@/modules/search/runner";
import { usageToday } from "@/modules/search/usage";
import { at, eventNotices, later, NOW, saveEvent, setClock, stubSources } from "./events-fixture";
import { pages, resetPages, visits } from "./fake-web";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";

/** Descobrir eventos: consulta com filtros, leitura das fontes, operações e busca na web. */

vi.mock("@/lib/safe-fetch", async (importOriginal) => (await import("./fake-web")).fakeSafeFetch(await importOriginal()));

const TZ = "America/Sao_Paulo";

let ana: { userId: string; profileId: string };

beforeEach(async () => {
  setClock();
  resetPages();
  await resetDatabase();
  const userId = await makeUser("ana@example.com");
  ana = { userId, profileId: (await makeProfile(userId)).id };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setAdapterForTests("groq", null);
});

const criteria = (over: Partial<EventCriteria> = {}): EventCriteria => ({ ...EMPTY_CRITERIA, ...over });
const find = (c: Partial<EventCriteria>, over: Omit<EventSearchInput, "criteria"> = {}, profileId = ana.profileId) => searchEvents(profileId, { criteria: criteria(c), ...over }, { timeZone: TZ, now: NOW });
const titles = async (c: Partial<EventCriteria>, over: Omit<EventSearchInput, "criteria"> = {}) => (await find(c, over)).items.map((e) => e.title);
const ask = (text: string) => interpretQuery(text, { now: NOW, timeZone: TZ, home: null }).criteria;

describe("consulta", () => {
  it("as três buscas do pedido original trazem só o que combina", async () => {
    await saveEvent("luma", { title: "Feira do Empreendedor", start: { at: at("2027-01-20T12:00:00Z") } });
    await saveEvent("luma", { title: "Empreendedorismo no Rio", city: "Rio de Janeiro", start: { at: at("2027-01-20T12:00:00Z") } });
    await saveEvent("luma", { title: "Empreendedorismo em abril", start: { at: at("2027-04-20T12:00:00Z") } });
    await saveEvent("luma", { title: "Empreendedorismo online", city: null, country: null, venue: null, format: "ONLINE", start: { at: at("2027-01-20T12:00:00Z") } });
    await saveEvent("openagenda", { title: "Atelier intelligence artificielle", city: "Lyon", country: "FR", isFree: true, description: "Atelier gratuit" });
    await saveEvent("openagenda", { title: "Atelier IA à Paris", city: "Paris", country: "FR" });
    await saveEvent("confstech", { title: "JavaScript Conf JF", city: "Juiz de Fora", region: "MG", categories: ["TECHNOLOGY", "SOFTWARE"] });

    const sp = await find(ask("Eventos de empreendedorismo em São Paulo nos próximos 60 dias."));
    expect(sp.items.map((e) => e.title)).toEqual(["Feira do Empreendedor"]);
    expect(sp.hidden).toEqual({ uncategorized: 0, unknownPrice: 0, dismissed: 0 });
    // Poucos resultados: o que há em volta. O estado não traz nada além da cidade, então não aparece.
    expect(sp.nearby.map((n) => [n.kind, n.change.places ?? null, n.count])).toEqual([["place", ["BR"], 2], ["place", [], 3], ["online", [], 1], ["date", null, 2]]);

    const ai = await find(ask("Workshops gratuitos de inteligência artificial na Europa."));
    expect(ai.items.map((e) => e.title)).toEqual(["Atelier intelligence artificielle"]);
    expect(ai.hidden.unknownPrice).toBe(1);

    expect((await find(ask("Eventos de desenvolvimento de software em Juiz de Fora."))).items.map((e) => e.title)).toEqual(["JavaScript Conf JF"]);
  });

  it("cidades homônimas, estados, países excluídos e idioma", async () => {
    await saveEvent("agendatech", { title: "Encontro em Santa Luzia", city: "Santa Luzia", region: "MG", language: "pt" });
    await saveEvent("agendatech", { title: "Encontro na Paraíba", city: "Santa Luzia", region: "PB", language: "pt" });
    await saveEvent("confstech", { title: "Tech Lisboa", city: "Lisbon", country: "PT", language: "en" });
    await saveEvent("confstech", { title: "Tech Porto", city: "Porto", country: "PT" });

    expect(await titles({ cities: ["Santa Luzia, MG"] }, { uncategorized: true })).toEqual(["Encontro em Santa Luzia"]);
    expect(await titles({ places: ["BR-PB"] }, { uncategorized: true })).toEqual(["Encontro na Paraíba"]);
    expect(await titles({ cities: ["Lisboa"] }, { uncategorized: true })).toEqual(["Tech Lisboa"]);
    expect(await titles({ excludedCountries: ["BR"] }, { uncategorized: true })).toEqual(["Tech Lisboa", "Tech Porto"]);
    // Idioma desconhecido não é motivo para esconder.
    expect(await titles({ places: ["PT"], languages: ["pt"] }, { uncategorized: true })).toEqual(["Tech Porto"]);
  });

  it("palavras: qualquer uma das expressões, sem as excluídas", async () => {
    await saveEvent("luma", { title: "Robótica para mulheres" });
    await saveEvent("luma", { title: "Encontro de UX", description: "Pesquisa com pessoas" });
    await saveEvent("luma", { title: "Luxo e moda" });
    expect(await titles({ keywords: ["mulher robótica", "ux"] })).toEqual(["Robótica para mulheres", "Encontro de UX"]);
    expect(await titles({ keywords: ["mulher robótica", "ux"], excludedKeywords: ["pesquisa"] })).toEqual(["Robótica para mulheres"]);
  });

  it("janela de datas: o que está em andamento entra; o que acabou, não", async () => {
    await saveEvent("confstech", { title: "Semana em andamento", start: { date: "2026-12-20" }, end: { date: "2026-12-23" }, timeZone: null });
    await saveEvent("confstech", { title: "Termina hoje", start: { date: "2026-12-22" }, timeZone: null });
    await saveEvent("luma", { title: "Já acabou", start: { at: at("2026-12-22T10:00:00Z") }, end: { at: at("2026-12-22T12:00:00Z") } });
    await saveEvent("luma", { title: "Virada de ano", start: { at: at("2027-01-01T01:00:00Z") }, end: { at: at("2027-01-01T02:30:00Z") } });
    const every = { uncategorized: true };
    expect(await titles({}, every)).toEqual(["Semana em andamento", "Termina hoje", "Virada de ano"]);
    // Em São Paulo, 1º de janeiro à 1h (UTC) ainda é 31 de dezembro.
    expect(await titles({ from: "2026-12-31", until: "2026-12-31" }, every)).toEqual(["Virada de ano"]);
    expect(await titles({ from: "2027-01-01" }, every)).toEqual([]);
    expect(await titles({ horizonDays: 7 }, every)).toEqual(["Semana em andamento", "Termina hoje"]);
  });

  it("o que não tem categoria fica fora da lista geral, com a contagem", async () => {
    await saveEvent("luma", { title: "Encontro de leitura" });
    await saveEvent("luma", { title: "Meetup de Python" });
    const all = await find({});
    expect(all.items.map((e) => e.title)).toEqual(["Meetup de Python"]);
    expect(all.hidden.uncategorized).toBe(1);
    expect(await titles({}, { uncategorized: true })).toHaveLength(2);
    expect(await titles({ keywords: ["leitura"] })).toEqual(["Encontro de leitura"]);
  });

  it("sugere ampliar o lugar: cidade, estado, país, mundo", async () => {
    await saveEvent("luma", { title: "Meetup de Python em Campinas", city: "Campinas", region: "SP" });
    await saveEvent("luma", { title: "Meetup de Python no Recife", city: "Recife", region: "PE" });
    await saveEvent("confstech", { title: "PyCon Porto", city: "Porto", country: "PT", categories: ["SOFTWARE"] });
    const steps = async (c: Partial<EventCriteria>) => (await find(c)).nearby.map((n) => [n.change.places, n.count]);
    expect(await steps({ cities: ["São Paulo, SP"] })).toEqual([[["BR-SP"], 1], [["BR"], 2], [[], 3]]);
    expect(await steps({ places: ["BR-SP"] })).toEqual([[["BR"], 2], [[], 3]]);
    expect(await steps({ places: ["BR"] })).toEqual([[[], 3]]);
    expect(await steps({})).toEqual([]);
    // Um lugar maior que não acrescenta nada não é oferecido.
    expect(await steps({ cities: ["Lisboa"], keywords: ["python"] })).toEqual([[[], 2]]);
  });

  it("lista vazia: aponta as buscas vizinhas que têm eventos, com o tamanho de cada lista", async () => {
    for (const day of ["10", "17"]) await saveEvent("sebrae", { externalId: `turma-${day}`, seriesId: "SP:oficina", title: "Oficina de vendas", isFree: true, start: { at: at(`2027-02-${day}T12:00:00Z`) }, categories: ["ENTREPRENEURSHIP"] });
    await saveEvent("luma", { title: "Workshop de IA", start: { at: at("2027-01-12T12:00:00Z") } });
    await saveEvent("luma", { title: "Workshop de IA online", city: null, country: null, venue: null, format: "ONLINE", isFree: true, start: { at: at("2027-01-12T12:00:00Z") } });
    const r = await find({ categories: ["AI"], cities: ["São Paulo, SP"], horizonDays: 30, freeOnly: true });
    expect(r).toMatchObject({ total: 0, hidden: { unknownPrice: 1 } });
    expect(r.nearby.map((n) => [n.kind, n.count])).toEqual([["place", 1], ["online", 1], ["price", 1]]);
    // As turmas da mesma oficina são um item da lista, e contam como um.
    const none = await find({ categories: ["DESIGN"], cities: ["São Paulo, SP"], freeOnly: true });
    expect(none.nearby).toEqual([{ kind: "subject", change: { categories: [], keywords: [] }, count: 1 }]);
    expect((await find({ categories: none.nearby[0]!.change.categories, cities: ["São Paulo, SP"], freeOnly: true })).total).toBe(1);
  });

  it("datas de uma série viram um item, e a lista é dividida em páginas", async () => {
    for (const day of ["05", "12", "19"]) await saveEvent("meetup", { externalId: `serie@${day}`, title: "Oficina semanal de Python", url: "https://exemplo.org/serie", start: { at: at(`2027-01-${day}T22:00:00Z`) } });
    await prisma.event.updateMany({ data: { seriesKey: "meetup:serie" } });
    const [weekly] = (await find({})).items;
    expect(weekly).toMatchObject({ title: "Oficina semanal de Python", otherDates: 2, startsAt: at("2027-01-05T22:00:00Z") });

    for (let i = 0; i < 27; i++) await saveEvent("luma", { title: `Meetup de Python ${i}`, start: { at: at(`2027-02-${String((i % 27) + 1).padStart(2, "0")}T22:00:00Z`) } });
    const second = await find({}, { page: 2 });
    expect([second.total, second.pages, second.items.length]).toEqual([28, 2, 3]);
    expect((await find({}, { page: 99 })).page).toBe(2);
  });

  it("evento privado só aparece para o próprio perfil, e uma vez quando também é público", async () => {
    const bruno = await makeUser("bruno@example.com");
    const other = (await makeProfile(bruno)).id;
    const twin = { title: "Meetup de Python", url: "https://exemplo.org/python" };
    await saveEvent("link", twin, { owner: other });
    await saveEvent("manual", { title: "Aula particular de Python", url: null }, { owner: other });
    expect(await titles({})).toEqual([]);
    expect((await find({}, {}, other)).total).toBe(2);
    const publicId = await saveEvent("luma", twin);
    expect((await find({})).items.map((e) => e.id)).toEqual([publicId]);
    const theirs = await find({}, {}, other);
    expect(theirs.items.map((e) => e.ownerProfileId).sort()).toEqual([other, null].sort());
  });

  it("descartar esconde só deste perfil, com a contagem; o salvo não pode ser descartado", async () => {
    const other = (await makeProfile(ana.userId, { label: "Outro" })).id;
    const id = await saveEvent("luma", { title: "Meetup de Python" });
    await setDismissed(ana.profileId, id, true, NOW);
    expect(await find({})).toMatchObject({ total: 0, hidden: { dismissed: 1 } });
    expect(await titles({}, { dismissed: true })).toEqual(["Meetup de Python"]);
    expect((await find({}, {}, other)).total).toBe(1);
    await setDismissed(ana.profileId, id, false, NOW);
    expect((await find({})).items[0]).toMatchObject({ dismissed: false, saved: null });

    await setSavedStatus(ana.userId, ana.profileId, id, "INTERESTED", META, NOW);
    expect((await find({})).items[0]!.saved).toMatchObject({ status: "INTERESTED" });
    await expect(setDismissed(ana.profileId, id, true, NOW)).rejects.toThrow(/salv/i);
  });
});

describe("leitura das fontes", () => {
  const ALL: EventSearchSource[] = ["confstech", "developers_events", "agendatech", "luma", "openagenda"];
  const read = (c: Partial<EventCriteria>, sources = ALL) => readEventSources(criteria(c), { sources, now: new Date(), timeZone: TZ, deadline: Date.now() + 60_000 });
  const states = (c: Partial<EventCriteria>, sources = ALL) => sourceStates(criteria(c), { sources, now: new Date(), timeZone: TZ });

  it("lê cada fonte no intervalo dela, sem repetir pedidos nem mandar dado pessoal", async () => {
    const calls = stubSources();
    const wanted = { categories: ["AI" as const] };
    expect((await states(wanted)).map((s) => [s.source, s.status, s.due])).toEqual(ALL.map((s) => [s, "waiting", true]));

    const { reads, pending } = await read(wanted);
    expect(pending).toEqual([]);
    expect(reads.map((r) => [r.source, r.status, r.created > 0])).toEqual(ALL.map((s) => [s, "ok", true]));
    // Sem lugar escolhido: as agendas do Luma no Brasil.
    expect(reads.find((r) => r.source === "luma")!.message).toMatch(/^Agendas: .*São Paulo/);
    for (const c of calls) {
      expect(c.headers["user-agent"]).toMatch(/^Farol\/[\d.]+ \([^@]*\)$/);
      expect(`${c.url} ${JSON.stringify(c.headers)}`).not.toMatch(/ana|example\.com|Belo Horizonte/i);
    }
    const total = calls.length;
    expect((await read(wanted)).reads.map((r) => r.status)).toEqual(ALL.map(() => "up_to_date"));
    expect(calls).toHaveLength(total);
    expect((await states(wanted)).every((s) => s.status === "ok" && !s.due && !s.reading)).toBe(true);

    // Meio dia depois vencem as agendas e as consultas; as listas inteiras, só no dia seguinte.
    setClock(later(13 * 60));
    expect((await read(wanted)).reads.filter((r) => r.status === "ok").map((r) => r.source)).toEqual(["luma", "openagenda"]);
  });

  it("diz por que uma fonte não serve à busca", async () => {
    const calls = stubSources();
    const { reads } = await read({ cities: ["Juiz de Fora, MG"] }, ["luma", "openagenda"]);
    expect(reads).toMatchObject([
      { source: "luma", status: "skipped", message: "O Luma não tem agenda de cidade nos lugares desta busca." },
      { source: "openagenda", status: "skipped", message: expect.stringContaining("França") },
    ]);
    expect((await read({ places: ["PT"] }, ["agendatech", "openagenda"])).reads.map((r) => r.message)).toEqual(["Só tem eventos no Brasil.", "Precisa de um assunto ou de uma palavra para procurar."]);
    expect(calls).toEqual([]);
  });

  it("fonte fora do ar: guarda os eventos da última leitura, avisa e espera antes de tentar de novo", async () => {
    stubSources();
    await read({}, ["agendatech"]);
    const known = await prisma.event.count();
    expect(known).toBeGreaterThan(0);
    vi.unstubAllGlobals();
    const calls = stubSources({ "https://raw.githubusercontent.com/agenda-tech-brasil/": 503 });
    setClock(later(25 * 60));
    const { reads } = await read({}, ["agendatech"]);
    expect(reads[0]!.message).toMatch(/^A última leitura falhou; valem os eventos lidos em 22\/12 às 12:00\.$/);
    expect(await prisma.event.count({ where: { missingSince: null } })).toBe(known);
    const tries = calls.length;
    setClock(later(26 * 60));
    await read({}, ["agendatech"]);
    expect(calls).toHaveLength(tries);
    expect((await states({}, ["agendatech"]))[0]).toMatchObject({ status: "error", due: false });
  });

  it("uma fonte que nunca respondeu aparece como erro, não como lista vazia", async () => {
    stubSources({ "https://developers.events/": "[]" });
    const { reads } = await read({}, ["developers_events"]);
    expect(reads[0]).toMatchObject({ status: "error", fetched: 0, message: expect.stringContaining("developers.events") });
  });

  it("a mesma leitura pedida duas vezes ao mesmo tempo acontece uma vez", async () => {
    const calls = stubSources();
    await Promise.all([read({}, ["developers_events"]), read({}, ["developers_events"])]);
    expect(calls).toHaveLength(1);
  });
});

describe("operações de eventos", () => {
  const input = (over: Record<string, unknown> = {}) =>
    eventOperationSchema.parse({
      name: "Tecnologia no Brasil", categories: ["TECHNOLOGY"], keywords: [], excludedKeywords: [], places: ["BR"], cities: [], excludedCountries: [], formats: [], horizonDays: 180, freeOnly: false, languages: [],
      sources: ["confstech", "developers_events", "agendatech"], intervalMinutes: 720, autoRun: true, notify: true, ...over,
    });
  const create = (over: Record<string, unknown> = {}) => createEventOperation(ana.userId, ana.profileId, input(over), { consent: true, meta: META });

  it("cruza as fontes escolhidas com os critérios e avisa só do que é novo", async () => {
    stubSources();
    const op = await create();
    const first = await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    expect(first.status).toBe("SUCCESS");
    expect(first.sources.map((s) => [s.source, s.status, s.matched])).toEqual([["confstech", "ok", 1], ["developers_events", "ok", 1], ["agendatech", "ok", 2]]);
    expect([first.matched, first.created]).toEqual([4, 4]);
    const [notice] = await eventNotices(ana.userId);
    expect(notice).toMatchObject({ title: "4 novos eventos em “Tecnologia no Brasil”", link: `/eventos?operacao=${op.id}` });
    expect(notice!.body).toMatch(/^Maratona de Código \(.*\); .* e mais 1\. Perfil Perfil de teste\.$/);

    const again = await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    expect([again.matched, again.created]).toEqual([4, 0]);
    expect(await eventNotices(ana.userId)).toHaveLength(1);
    expect((await find({}, { operationId: op.id })).items.map((e) => e.isNew)).toEqual([true, true, true, true]);
    expect((await prisma.searchOperation.findUniqueOrThrow({ where: { id: op.id } })).nextRunAt).toEqual(later(720 - 15));
  });

  it("uma fonte com erro deixa a busca parcial, nunca completa", async () => {
    stubSources({ "https://developers.events/": 500 });
    const op = await create();
    const run = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(run.status).toBe("PARTIAL");
    expect(run.sources.find((s) => s.source === "developers_events")).toMatchObject({ status: "error", message: expect.stringContaining("indisponível") });
    // A execução pedida na tela mostra o resultado ali mesmo: não vira notificação.
    expect(await eventNotices(ana.userId)).toEqual([]);
  });

  it("agendas acompanhadas entram em todas as operações do perfil; as de outra pessoa, não", async () => {
    stubSources();
    await saveEvent("meetup", { title: "Meetup de Python" }, { feedKey: "meetup:grupo-exemplo" });
    await saveEvent("luma", { title: "Meetup de Rust" }, { feedKey: "luma:saopaulo" });
    const op = await create({ sources: ["agendatech"] });
    const names = async () => (await prisma.eventMatch.findMany({ where: { profileId: ana.profileId, operationIds: { has: op.id } }, select: { event: { select: { title: true } } } })).map((m) => m.event.title);
    await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(await names()).not.toContain("Meetup de Python");

    await prisma.eventAgenda.create({ data: { profileId: ana.profileId, kind: "meetup", feedKey: "meetup:grupo-exemplo", label: "Grupo de Exemplo" } });
    const run = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(await names()).toContain("Meetup de Python");
    expect(await names()).not.toContain("Meetup de Rust");
    expect(run.sources.at(-1)).toMatchObject({ source: "agendas", label: "Agendas que você acompanha", fetched: 1, matched: 1, created: 1 });
  });

  it("acha pela cópia: o evento que também está na fonte escolhida entra, contado nela", async () => {
    stubSources();
    const twin = { title: "DevFest Exemplo", url: "https://exemplo.org/devfest", city: "Recife", region: "PE" };
    await saveEvent("luma", twin);
    await saveEvent("agendatech", twin);
    const op = await create({ sources: ["agendatech"], keywords: ["devfest"] });
    const run = await runOperation(op.id, "MANUAL", { deadline: Date.now() + 60_000 });
    expect(run.matched).toBe(1);
    expect(run.sources.map((s) => [s.source, s.matched])).toEqual([["agendatech", 1]]);
  });

  it("a segunda data de um encontro já visto não vira novidade", async () => {
    stubSources();
    const weekly = (day: string) => saveEvent("agendatech", { externalId: `semanal@${day}`, title: "Oficina semanal de Python", url: "https://exemplo.org/oficina", start: { at: at(`2027-01-${day}T22:00:00Z`) } });
    await weekly("05");
    await prisma.event.updateMany({ data: { seriesKey: "agendatech:semanal" } });
    const op = await create({ sources: ["agendatech"], keywords: ["oficina semanal"] });
    expect((await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 })).created).toBe(1);
    await weekly("12");
    await prisma.event.updateMany({ where: { externalId: { startsWith: "semanal@" } }, data: { seriesKey: "agendatech:semanal" } });
    const run = await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    expect([run.matched, run.created]).toEqual([1, 0]);
    expect(await eventNotices(ana.userId)).toHaveLength(1);
  });
});

describe("busca na web com a chave da pessoa", () => {
  const KEY = `tvly-${"k".repeat(30)}`;
  const query = () => webQuery(ask("eventos de empreendedorismo em São Paulo em janeiro"), { timeZone: TZ, now: NOW })!;
  const search = (now = NOW) => searchWeb({ ...ana, operationId: null, query: query(), now });
  const readAll = (pageIds: string[]) => readWebPages({ ...ana, pageIds, origin: "MANUAL", deadline: Date.now() + 60_000, now: NOW });
  const EVENT_PAGE = `<html><head><title>Encontro Empreendedor</title><script type="application/ld+json">${JSON.stringify({
    "@type": "BusinessEvent", name: "Encontro Empreendedor 2027", startDate: "2027-01-20T09:00:00-03:00", endDate: "2027-01-20T18:00:00-03:00",
    location: { "@type": "Place", name: "Centro de Convenções Exemplo", address: { addressLocality: "São Paulo", addressRegion: "SP", addressCountry: "BR" } },
  })}</script></head></html>`;

  const PLAIN_PAGE = "<html><title>Encontro Empreendedor 2027</title><p>Sem dados estruturados.</p></html>";

  /** IA de mentira: devolve o que a página do exemplo diz, e anota o pedido. */
  async function withAi(answer: Record<string, unknown>[] = [{}]): Promise<AdapterRequest[]> {
    const calls: AdapterRequest[] = [];
    setAdapterForTests("groq", {
      async complete(req) {
        calls.push(req);
        const events = answer.map((over) => ({
          title: "Encontro Empreendedor 2027", summary: null, startDate: "2027-01-20", endDate: null, startTime: "09:00", endTime: "18:00", format: "ONSITE", venue: "Centro de Convenções Exemplo", city: "São Paulo", country: "BR",
          free: false, price: "R$ 80,00", organizer: null, audience: null, requirements: null, minAge: null, registrationDeadline: null, ...over,
        }));
        return { text: JSON.stringify({ events }), inputTokens: 900, outputTokens: 300, reportedCostMicroUsd: null, servedModels: ["openai/gpt-oss-120b"], iterations: [] };
      },
      async verifyKey() {},
    });
    await saveAiCredential(ana.userId, "groq", `gsk_${"t".repeat(40)}`, { plan: "free" }, { status: "ok" });
    await grantAiConsent(ana.userId, ana.profileId, META);
    return calls;
  }

  it("sem chave, sem crédito ou com a chave recusada: diz o motivo e não inventa resultado", async () => {
    const calls = stubSources({ "https://api.tavily.com/search": 401 });
    await expect(search()).rejects.toMatchObject({ reason: "no_key" });
    expect(calls).toEqual([]);

    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, { dailyLimit: 1 });
    await expect(search()).rejects.toMatchObject({ reason: "source" });
    expect((await credentialStatus(ana.userId)).tavily).toMatchObject({ lastStatus: "error", lastError: expect.stringContaining("Confira a chave") });
    await expect(search()).rejects.toMatchObject({ reason: "limit", message: expect.stringContaining("1 busca na web por dia") });
    expect(calls).toHaveLength(1);
  });

  it("envia só o texto da busca, conta o crédito e guarda as páginas", async () => {
    const calls = stubSources();
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    const found = await search();
    expect([found.found, found.unread.length]).toEqual([2, 2]);
    expect(await usageToday(webScope(ana.userId), NOW)).toBe(1);
    const body = JSON.parse(calls[0]!.body!) as Record<string, unknown>;
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(body).toMatchObject({ query: query().text, search_depth: "basic", country: "brazil" });
    expect(calls[0]!.body).not.toMatch(/ana|Belo Horizonte|2000/i);
    const list = await webPages(ana.profileId, { queryKey: found.queryKey }, NOW);
    expect(list.map((p) => [p.url, p.state])).toEqual(expect.arrayContaining([["https://exemplo.org/encontro-empreendedor", "reading"], ["https://exemplo.org/agenda", "reading"]]));
  });

  it("dados estruturados da página viram evento sem gastar IA; sem IA, o resto fica como página", async () => {
    stubSources();
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    pages.set("https://exemplo.org/encontro-empreendedor", EVENT_PAGE);
    pages.set("https://exemplo.org/agenda", "<html><title>Agenda</title><p>Eventos do mês</p></html>");
    const found = await search();
    const read = await readAll(found.unread);
    expect([read.eventIds.length, read.taskIds]).toEqual([1, []]);
    expect(await prisma.event.findUniqueOrThrow({ where: { id: read.eventIds[0]! } })).toMatchObject({
      source: "web", ownerProfileId: ana.profileId, title: "Encontro Empreendedor 2027", startsAt: at("2027-01-20T12:00:00Z"), city: "São Paulo", sourceUrl: "https://exemplo.org/encontro-empreendedor",
    });
    const byUrl = new Map((await webPages(ana.profileId, { queryKey: found.queryKey }, NOW)).map((p) => [p.url, p]));
    expect(byUrl.get("https://exemplo.org/encontro-empreendedor")).toMatchObject({ state: "extracted", events: [{ title: "Encontro Empreendedor 2027" }] });
    expect(byUrl.get("https://exemplo.org/agenda")).toMatchObject({ state: "found", events: [] });

    // A mesma busca outra vez: a página já lida não é aberta de novo.
    visits.length = 0;
    const again = await search(later(60));
    await readAll(again.unread);
    expect(visits).toEqual(["https://exemplo.org/agenda"]);
    expect(await prisma.event.count()).toBe(1);
  });

  it("respeita o robots.txt e os sites que não permitem leitura automática", async () => {
    const results = ["https://exemplo.org/encontro-empreendedor", "https://www.sympla.com.br/evento/exemplo/1", "https://www.linkedin.com/events/1"].map((url) => ({ url, title: "Encontro em 20 de janeiro de 2027", content: "", raw_content: null }));
    stubSources({ "https://api.tavily.com/search": JSON.stringify({ results }) });
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    pages.set("https://exemplo.org/robots.txt", "User-agent: *\nDisallow: /encontro");
    pages.set("https://exemplo.org/encontro-empreendedor", EVENT_PAGE);
    const found = await search();
    expect(await readAll(found.unread)).toEqual({ eventIds: [], taskIds: [] });
    expect(visits).toEqual([]);
    expect((await webPages(ana.profileId, { queryKey: found.queryKey }, NOW)).map((p) => p.state)).toEqual(["found", "found", "found"]);
  });

  it("a IA lê o texto público, sem nada do perfil, e só vale o que está escrito na página", async () => {
    stubSources();
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    const calls = await withAi([{}, { title: "Evento inventado", startDate: "2027-02-02" }]);
    pages.set("https://exemplo.org/encontro-empreendedor", PLAIN_PAGE);
    pages.set("https://exemplo.org/agenda", "<html><title>Agenda</title></html>");
    const found = await search();
    const read = await readAll(found.unread);
    // A página sem data não vale uma leitura por IA.
    expect(read.taskIds).toHaveLength(1);
    await processTask(read.taskIds[0]!, { deadline: Date.now() + 60_000 });
    const sent = `${calls[0]!.system}\n${calls[0]!.prompt}`;
    expect(sent).toContain("Centro de Convenções Exemplo");
    expect(sent).not.toMatch(/ana beatriz|ana@example|belo horizonte|2000-05-10|perfil de teste/i);
    expect((await prisma.event.findMany()).map((e) => [e.title, e.source, e.startsAt.toISOString(), e.priceMin])).toEqual([["Encontro Empreendedor 2027", "web", "2027-01-20T12:00:00.000Z", 80]]);
  });

  it("numa operação: busca uma vez por dia, e o que a IA achar depois entra nela", async () => {
    const calls = stubSources();
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    await withAi();
    pages.set("https://exemplo.org/encontro-empreendedor", PLAIN_PAGE);
    const op = await createEventOperation(
      ana.userId,
      ana.profileId,
      eventOperationSchema.parse({
        name: "Empreendedorismo em SP", categories: ["ENTREPRENEURSHIP"], keywords: [], excludedKeywords: [], places: [], cities: ["São Paulo, SP"], excludedCountries: [], formats: [], horizonDays: 60, freeOnly: false, languages: [],
        sources: ["web"], intervalMinutes: 360, autoRun: true, notify: true,
      }),
      { consent: true, meta: META },
    );
    const run = await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    expect(run.sources[0]).toMatchObject({ source: "web", status: "ok", fetched: 2, message: expect.stringMatching(/^Busca: “.+”\. 2 páginas encontradas\. 1 vai ser lida por IA\.$/) });
    const task = await prisma.aiTask.findFirstOrThrow({ where: { type: "EVENT_EXTRACTION" } });
    await processTask(task.id, { deadline: Date.now() + 60_000 });
    expect((await find({}, { operationId: op.id })).items.map((e) => e.title)).toEqual(["Encontro Empreendedor 2027"]);
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["1 novo evento em “Empreendedorismo em SP”"]);

    setClock(later(7 * 60));
    expect((await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 })).sources[0]).toMatchObject({ status: "up_to_date" });
    expect(calls).toHaveLength(1);
    setClock(later(24 * 60));
    await runOperation(op.id, "SCHEDULE", { deadline: Date.now() + 60_000 });
    expect(calls).toHaveLength(2);
    expect(await eventNotices(ana.userId)).toHaveLength(1);
  });

  it("não usa a chave nem as páginas de outra conta", async () => {
    stubSources();
    await saveCredential(ana.userId, "tavily", { apiKey: KEY }, {});
    const found = await search();
    const bruno = await makeUser("bruno@example.com");
    const other = (await makeProfile(bruno)).id;
    await expect(searchWeb({ userId: bruno, profileId: other, operationId: null, query: query(), now: NOW })).rejects.toMatchObject({ reason: "no_key" });
    expect(await webPages(other, { queryKey: found.queryKey }, NOW)).toEqual([]);
    expect(await readWebPages({ userId: bruno, profileId: other, pageIds: found.unread, origin: "MANUAL", deadline: Date.now() + 60_000, now: NOW })).toEqual({ eventIds: [], taskIds: [] });
  });
});
