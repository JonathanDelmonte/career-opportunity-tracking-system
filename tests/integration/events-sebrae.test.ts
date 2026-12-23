import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { EMPTY_CRITERIA, type EventCriteria } from "@/modules/events/criteria";
import { readEventSources, sebraeStatesFor, sourceStates } from "@/modules/events/refresh";
import { setSavedStatus } from "@/modules/events/saved";
import { neededEventFeedKeys } from "@/modules/events/tick";
import { createEventOperation } from "@/modules/operations/event-service";
import { eventOperationSchema } from "@/modules/operations/event-schemas";
import { SEBRAE_ROBOTS, sebraePage, sebraeSitemap } from "../fixtures/events/sebrae";
import { eventNotices, later, NOW, setClock, stubSources } from "./events-fixture";
import { makeProfile, makeUser, META, resetDatabase } from "./helpers";

/** Lojas estaduais do Sebrae: quais são lidas para cada busca e o que fica guardado entre as leituras. */
const TZ = "America/Sao_Paulo";
const STORE = "https://sp.loja.sebrae.com.br";
const criteria = (c: Partial<EventCriteria>): EventCriteria => ({ ...EMPTY_CRITERIA, ...c });
const read = (c: Partial<EventCriteria> = { places: ["BR-SP"] }) => readEventSources(criteria(c), { sources: ["sebrae"], now: new Date(), timeZone: TZ, deadline: Date.now() + 60_000 }).then((r) => r.reads[0]!);
const state = (c: Partial<EventCriteria> = { places: ["BR-SP"] }) => sourceStates(criteria(c), { sources: ["sebrae"], now: new Date(), timeZone: TZ }).then((s) => s[0]!);

/** Troca as páginas da loja de São Paulo e devolve as que foram abertas. */
function store(pages: Record<string, string | number>, listed = Object.keys(pages)): string[] {
  const opened: string[] = [];
  stubSources({
    [`${STORE}/`]: ({ url }) => {
      const path = url.pathname.slice(1);
      if (path === "robots.txt") return SEBRAE_ROBOTS;
      if (path.endsWith(".xml")) return sebraeSitemap("sp", listed.map((p) => ({ path: p })));
      opened.push(path);
      return pages[path] ?? 404;
    },
  });
  return opened;
}

beforeEach(async () => {
  await resetDatabase();
  setClock();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("lojas de cada busca", () => {
  it("cidade, estado, país e região dizem quais estados ler", () => {
    const states = (c: Partial<EventCriteria>) => sebraeStatesFor(criteria(c));
    expect(states({ cities: ["Juiz de Fora, MG"] })).toEqual(["MG"]);
    expect(states({ cities: ["São Paulo, SP"], places: ["BR-RJ"] })).toEqual(["RJ", "SP"]);
    // Uma cidade digitada sem o estado pode estar em mais de um.
    expect(states({ cities: ["Santa Luzia"] })).toEqual(expect.arrayContaining(["MA", "MG", "PB"]));
    for (const c of [{}, { places: ["BR"] }, { places: ["LATAM"] }, { places: ["PT", "BR"], cities: ["Recife, PE"] }]) expect(states(c), JSON.stringify(c)).toHaveLength(27);
    for (const c of [{ places: ["PT"] }, { places: ["EUROPE"] }, { cities: ["Lisboa"] }, { excludedCountries: ["BR"] }]) expect(states(c), JSON.stringify(c)).toEqual([]);
  });

  it("no Brasil todo, as lojas são lidas aos poucos; fora dele, a fonte diz que não serve", async () => {
    const calls = stubSources();
    expect(await read({ places: ["BR"] })).toMatchObject({ status: "ok", message: "Lojas: 27 estados. Faltam 19, lidas aos poucos nas próximas rodadas." });
    expect(new Set(calls.map((c) => c.url.hostname)).size).toBe(8);
    for (let i = 0; i < 3; i++) await read({ places: ["BR"] });
    expect(await state({ places: ["BR"] })).toMatchObject({ status: "ok", fetched: 1, message: "Lojas: 27 estados.", due: false });
    expect(calls.map((c) => c.url.hostname).filter((h) => h === "sp.loja.sebrae.com.br")).toHaveLength(3);
    for (const c of calls) expect(c.headers["user-agent"]).toMatch(/^Farol\/[\d.]+ \([^@]*\)$/);
    expect(await read({ places: ["PT"] })).toMatchObject({ status: "skipped", message: "Só tem eventos no Brasil." });
    expect(await read({ places: ["BR-MG"] })).toMatchObject({ status: "up_to_date", fetched: 0, message: "Lojas: Minas Gerais. Nenhum evento por vir." });
  });

  it("uma operação pede as lojas dos estados dela", async () => {
    const ana = await makeUser("ana@example.com");
    const profileId = (await makeProfile(ana, { label: "Perfil de teste" })).id;
    const input = eventOperationSchema.parse({
      name: "Empreendedorismo em São Paulo", categories: ["ENTREPRENEURSHIP"], keywords: [], excludedKeywords: [], places: [], cities: ["São Paulo, SP"], excludedCountries: [], formats: [], horizonDays: 60, freeOnly: false, languages: [],
      sources: ["sebrae"], intervalMinutes: 720, autoRun: true, notify: true,
    });
    await createEventOperation(ana, profileId, input, { consent: true, meta: META });
    expect(await neededEventFeedKeys(new Date())).toEqual(["sebrae:sp"]);
  });
});

describe("entre uma leitura e outra", () => {
  const pages = { "palestra-ev-101": sebraePage(), "encerrada-ev-102": sebraePage({ when: ["10/12 às 09:00"], day: "20261210" }) };

  it("só abre de novo o que ainda não viu, mudou ou está sem conferir há dias", async () => {
    let opened = store(pages);
    expect(await read()).toMatchObject({ status: "ok", created: 1, fetched: 1, message: "Lojas: São Paulo." });
    expect(opened.sort()).toEqual(["encerrada-ev-102", "palestra-ev-101"]);
    expect(await prisma.sourceFeed.findUniqueOrThrow({ where: { key: "sebrae:sp" } })).toMatchObject({ label: "São Paulo", itemCount: 1, emptyPages: { "102": NOW.toISOString() }, nextFetchAt: later(24 * 60 - 15) });

    setClock(later(25 * 60));
    opened = store({ ...pages, "nova-ev-103": sebraePage({ name: "Oficina nova", when: ["04/02 às 09:00"], day: "20270204" }) });
    expect(await read()).toMatchObject({ created: 1, fetched: 2 });
    expect(opened).toEqual(["nova-ev-103"]);

    // Três dias depois, os eventos por vir são conferidos; a página encerrada, só depois de uma semana.
    setClock(later(75 * 60));
    opened = store(pages);
    await read();
    expect(opened).toEqual(["palestra-ev-101"]);
  });

  it("o evento salvo é conferido todo dia: mudança e página fora do ar viram aviso", async () => {
    const ana = await makeUser("ana@example.com");
    const profileId = (await makeProfile(ana, { label: "Perfil de teste" })).id;
    store(pages);
    await read();
    const { id } = await prisma.event.findFirstOrThrow({ where: { source: "sebrae" } });
    await setSavedStatus(ana, profileId, id, "REGISTERED", META, NOW);

    setClock(later(25 * 60));
    // A lista da loja pode estar atrasada: o evento que saiu dela ainda é conferido na página.
    let opened = store({ "palestra-ev-101": sebraePage({ when: ["28/01 às 14:00"] }) }, []);
    await read();
    expect(opened).toEqual(["palestra-ev-101"]);
    expect((await eventNotices(ana))[0]).toMatchObject({ title: "Novo horário: Primeiros passos para abrir um negócio" });

    setClock(later(50 * 60));
    opened = store({ "palestra-ev-101": 404 });
    expect(await read()).toMatchObject({ fetched: 0, message: "Lojas: São Paulo. Nenhum evento por vir." });
    expect((await eventNotices(ana))[0]).toMatchObject({ title: "Página fora do ar: Primeiros passos para abrir um negócio", body: expect.stringContaining("A página do evento saiu do ar. Isso não quer dizer que ele foi cancelado") as unknown as string });
    expect(await prisma.event.findUniqueOrThrow({ where: { id } })).toMatchObject({ missingSince: later(50 * 60) });

    // Página de volta: reaparece na leitura seguinte à semana de folga.
    setClock(later(50 * 60 + 8 * 24 * 60));
    store(pages);
    expect(await read()).toMatchObject({ fetched: 1 });
    expect(await prisma.event.findUniqueOrThrow({ where: { id } })).toMatchObject({ missingSince: null });
  });

  it("loja fora do ar: valem os eventos já lidos, com o motivo à vista", async () => {
    store(pages);
    await read();
    stubSources({ [`${STORE}/`]: 503 });
    setClock(later(25 * 60));
    expect(await read()).toMatchObject({ fetched: 1, message: expect.stringMatching(/^Lojas: São Paulo\. Sebrae SP: .*503/) as unknown as string });
    expect(await state()).toMatchObject({ status: "error" });
    expect(await prisma.event.count({ where: { missingSince: null } })).toBe(1);
  }, 20_000);
});
