import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchSebraeState, pagesToRead, parseSebraeEvent, parseSebraeSitemap, sebraePlace, sebraeStartDay, sebraeTimes,
  type SebraeKnown, type SebraePage,
} from "@/modules/events/connectors/sebrae";
import { readEventPage } from "@/modules/events/connectors/page";
import { normalizeEvent } from "@/modules/events/normalize";
import { SEBRAE_ROBOTS, sebraePage, sebraeSitemap, type SebraePageFields } from "../fixtures/events/sebrae";

/** Lojas estaduais do Sebrae, com a marcação real delas e eventos fictícios. Sem acesso à rede. */
const NOW = new Date("2026-12-22T15:00:00Z");
const STORE = "https://sp.loja.sebrae.com.br";
const read = (over: Partial<SebraePageFields> = {}, state = "SP") => parseSebraeEvent(sebraePage(over), { id: "1105001", url: `${STORE}/x-ev-1105001` }, state)!;
const event = (over: Partial<SebraePageFields> = {}, state = "SP") => normalizeEvent("sebrae", read(over, state).event, { now: NOW })!;

afterEach(() => vi.unstubAllGlobals());

describe("lista de páginas da loja", () => {
  it("fica só com as páginas de eventos da própria loja", () => {
    const xml = sebraeSitemap("sp", [{ path: "palestra-exemplo-ev-1105001", modified: "2026-12-16T04:00:16+00:00" }, { path: "oficina-2027-ev-1105002", modified: "" }]).replace(
      "</urlset>",
      "<url><loc>https://rj.loja.sebrae.com.br/outra-loja-ev-1</loc></url><url><loc>https://sp.loja.sebrae.com.br/evento-ev-1105003?x=1</loc></url></urlset>",
    );
    expect(parseSebraeSitemap(xml, "SP")).toEqual([
      { id: "1105001", url: `${STORE}/palestra-exemplo-ev-1105001`, modifiedAt: new Date("2026-12-16T04:00:16Z") },
      { id: "1105002", url: `${STORE}/oficina-2027-ev-1105002`, modifiedAt: null },
    ]);
  });

  it("uma página de erro no lugar da lista é uma falha, não uma loja vazia", () => {
    expect(parseSebraeSitemap(sebraeSitemap("mg"), "MG")).toEqual([]);
    expect(() => parseSebraeSitemap("<html><h1>Manutenção</h1></html>", "MG")).toThrow("Sebrae MG: a lista de páginas veio em formato inesperado.");
  });

  it("abre primeiro o que nunca leu e o que mudou, e relê os salvos todo dia", () => {
    const hours = (n: number) => new Date(NOW.getTime() - n * 3_600_000);
    const page = (id: string, modifiedAt: Date | null = hours(200)): SebraePage => ({ id, url: `${STORE}/x-ev-${id}`, modifiedAt });
    const known: SebraeKnown = {
      upcoming: new Map([
        ["1", { url: `${STORE}/x-ev-1`, checkedAt: hours(21), saved: true }],
        ["2", { url: `${STORE}/x-ev-2`, checkedAt: hours(21), saved: false }],
        ["3", { url: `${STORE}/x-ev-3`, checkedAt: hours(70), saved: false }],
        ["4", { url: `${STORE}/x-ev-4`, checkedAt: hours(21), saved: false }],
        // Fora da lista, que pode estar atrasada: continua conferido na própria página.
        ["5", { url: `${STORE}/x-ev-5`, checkedAt: hours(70), saved: false }],
      ]),
      past: new Set(["6"]),
      empty: { "7": hours(30).toISOString(), "8": hours(170).toISOString() },
    };
    const queue = pagesToRead([page("1"), page("2"), page("3"), page("4", hours(2)), page("6", hours(1)), page("7"), page("8"), page("9"), page("10", hours(5))], known, NOW);
    expect(queue.map((p) => p.id)).toEqual(["10", "9", "4", "3", "1", "5", "8"]);
  });
});

describe("horário e lugar como a loja escreve", () => {
  it("o dia guardado como preço", () => {
    expect([sebraeStartDay("R$ 20.270.128,00"), sebraeStartDay("R$ 20.271.399,00"), sebraeStartDay("R$ 299,00"), sebraeStartDay(null)]).toEqual(["2027-01-28", null, null, null]);
  });

  it("um horário, um período, vários encontros ou só o dia", () => {
    expect(sebraeTimes("28/01 às 09:00", "2027-01-28")).toMatchObject({ start: { local: "2027-01-28T09:00" }, end: null });
    expect(sebraeTimes("de 23/02 a 05/03", "2027-02-23")).toMatchObject({ start: { date: "2027-02-23" }, end: { date: "2027-03-05" } });
    expect(sebraeTimes("de 28/12 a 08/01", "2026-12-28")).toMatchObject({ start: { date: "2026-12-28" }, end: { date: "2027-01-08" } });
    // O primeiro dia do curso pode vir antes dos encontros: valem os encontros.
    const nights = sebraeTimes("21/09/2027: 18:00h - 22:00h<br />\n20/09/2027: 18:00h - 22:00h<br />\n", "2027-09-14")!;
    expect(nights).toMatchObject({ start: { local: "2027-09-20T18:00" }, end: { local: "2027-09-21T22:00" } });
    expect(nights.sessions.map((s) => s.day)).toEqual(["2027-09-20", "2027-09-21"]);
    expect(sebraeTimes("horário a definir", "2027-01-28")).toMatchObject({ start: { date: "2027-01-28" }, end: null });
    expect(sebraeTimes("31/02 às 09:00", null)).toBeNull();
  });

  it("um ano digitado errado não estica o curso por doze meses", () => {
    const day = (d: string) => `${d}: 08:00h - 16:00h<br />`;
    const t = sebraeTimes(["13/04/2027", "14/04/2027", "27/04/2026", "28/04/2027"].map(day).join("\n"), "2027-04-13")!;
    expect(t).toMatchObject({ start: { local: "2027-04-13T08:00" }, end: { local: "2027-04-28T16:00" } });
    expect(t.sessions.map((s) => [s.day, s.odd])).toEqual([["2026-04-27", true], ["2027-04-13", false], ["2027-04-14", false], ["2027-04-28", false]]);
  });

  it("separa o nome do local do endereço e reconhece o que é a distância", () => {
    expect(sebraePlace("RUA DAS PALMEIRAS - 100 -  - CENTRO - SÃO PAULO", "SÃO PAULO")).toEqual({ online: false, venue: null, address: "Rua das Palmeiras, 100 - Centro" });
    expect(sebraePlace("SEBRAE CENTRO | Rua das Palmeiras, 100 (térreo)", "Campo Grande")).toEqual({ online: false, venue: "Sebrae Centro", address: "Rua das Palmeiras, 100 (térreo)" });
    expect(sebraePlace("Agência de Atendimento Sebrae", "GURUPI")).toEqual({ online: false, venue: "Agência de Atendimento Sebrae", address: null });
    expect(sebraePlace("- - - -", null)).toEqual({ online: false, venue: null, address: null });
    for (const online of ["Remoto", "On-line", "Evento online (link por e-mail)", "a distância"]) expect(sebraePlace(online, null), online).toEqual({ online: true, venue: null, address: null });
  });
});

describe("página do evento", () => {
  it("palestra gratuita: data, endereço, público e preço", () => {
    expect(event()).toMatchObject({
      source: "sebrae", externalId: "1105001", title: "Primeiros passos para abrir um negócio", startsAt: new Date("2027-01-28T12:00:00Z"), endsAt: null, allDay: false, timeZone: "America/Sao_Paulo",
      format: "ONSITE", venue: null, address: "Rua das Palmeiras, 100 - Centro", city: "São Paulo", region: "SP", countryCode: "BR", isFree: true, soldOut: false,
      organizer: "Sebrae SP", audience: "Potencial Empresário, Microempreendedor Individual", requirements: null, language: "pt", tags: ["Palestra", "Empreendedorismo"],
      url: `${STORE}/x-ev-1105001`, registrationUrl: `${STORE}/x-ev-1105001`, missing: [],
    });
    expect(event().categories).toEqual(expect.arrayContaining(["ENTREPRENEURSHIP", "CONFERENCE"]));
    expect(event().description).toBe("Mostrar o que decidir antes de abrir um pequeno negócio.\n\nConteúdo:\n\n• A ideia e o mercado;\n\n• Os custos do começo.");
  });

  it("curso pago de várias noites: os encontros ficam na descrição, e a data destoante é apontada", () => {
    const e = event({ type: "Cursos Presenciais", theme: "Finanças", price: "299", city: "Niterói", when: ["20/09/2027: 18:00h - 22:00h", "21/09/2026: 18:00h - 22:00h", "22/09/2027: 18:00h - 22:00h"], day: "20270920" }, "RJ");
    expect(e).toMatchObject({ startsAt: new Date("2027-09-20T21:00:00Z"), endsAt: new Date("2027-09-23T01:00:00Z"), isFree: false, priceMin: 299, priceCurrency: "BRL", city: "Niterói", region: "RJ" });
    expect(e.description).toContain("• 20/09/2027, das 18:00 às 22:00");
    expect(e.description).toContain("• 21/09/2026, das 18:00 às 22:00 (confira na página: esta data destoa das outras)");
    expect(e.categories).toEqual(expect.arrayContaining(["ENTREPRENEURSHIP", "FINANCE", "EDUCATION"]));
  });

  it("a distância não vira evento no estado da loja; outro fuso vale no horário", () => {
    const remote = event({ place: "Remoto", city: null, when: ["12/01 às 17:00"], day: "20270112" });
    expect(remote).toMatchObject({ format: "ONLINE", city: null, region: null, address: null, startsAt: new Date("2027-01-12T20:00:00Z") });
    expect(event({ city: "MANAUS", place: "Av. Exemplo, 10 - Centro" }, "AM")).toMatchObject({ city: "Manaus", timeZone: "America/Manaus", startsAt: new Date("2027-01-28T13:00:00Z") });
  });

  it("só para empresas, sem vagas e caravana para a feira de outra pessoa", () => {
    expect(event({ audience: "Pessoa Jurídica", available: false })).toMatchObject({ requirements: "Inscrição só para pessoa jurídica (com CNPJ).", soldOut: true });
    const trip = read({ name: "Feira Exemplo 2027", type: "Missão/Caravana", theme: "Mercado e vendas", place: "- - - -", city: null, when: ["de 30/06 a 03/07"], day: "20270630", price: "3000", available: false }, "RO");
    expect(trip).toMatchObject({ mission: true, lastDay: "2027-07-03", event: { title: "Caravana do Sebrae RO: Feira Exemplo 2027", format: null, region: null, soldOut: true } });
    // A página não diz onde é: o estado da loja não responde por isso.
    expect(normalizeEvent("sebrae", trip.event, { now: NOW })!.missing).toEqual(["place"]);
  });

  it("as turmas do mesmo curso formam uma série; em outra cidade, é outra", () => {
    const key = (over: Partial<SebraePageFields>, state = "SP") => event(over, state).seriesKey;
    expect(key({ when: ["04/02 às 09:00"], day: "20270204" })).toBe(key({}));
    expect(key({ city: "CAMPINAS" })).not.toBe(key({}));
    expect(key({ place: "Remoto", city: null })).toBe("sebrae:SP:primeiros passos para abrir um negocio:online");
  });

  it("o link de um evento da loja, colado pela pessoa, é lido por inteiro", () => {
    const page = readEventPage(sebraePage(), `${STORE}/primeiros-passos-ev-1105001`, NOW)!;
    expect(page).toMatchObject({ from: "embedded", found: 1, title: "Primeiros passos para abrir um negócio", start: { local: "2027-01-28T09:00" }, data: { city: "SÃO PAULO", region: "SP", isFree: true, organizer: "Sebrae SP" } });
    expect(page.data).not.toHaveProperty("seriesId");
    // Outra página da mesma loja (um curso, a lista) só tem o título.
    expect(readEventPage(sebraePage(), `${STORE}/curso-exemplo-001`, NOW)).toMatchObject({ from: "meta", start: null });
  });

  it("uma página que não descreve um evento não vira um", () => {
    expect(parseSebraeEvent("<html><title>Loja Sebrae</title><h1>Cursos</h1></html>", { id: "1", url: STORE }, "SP")).toBeNull();
    expect(parseSebraeEvent(sebraePage().replace(/product-attribute-specs-table/g, "x"), { id: "1", url: STORE }, "SP")).toBeNull();
  });
});

describe("leitura de uma loja", () => {
  const NOTHING: SebraeKnown = { upcoming: new Map(), past: new Set(), empty: {} };

  /** Loja de mentira: caminho → página, ou o código de erro. */
  function store(pages: Record<string, string | number>, over: { robots?: string | number; listed?: string[] } = {}) {
    const opened: string[] = [];
    vi.stubGlobal("fetch", async (input: string | URL) => {
      const { pathname } = new URL(String(input));
      const answer = pathname === "/robots.txt" ? (over.robots ?? SEBRAE_ROBOTS) : pathname.endsWith(".xml") ? sebraeSitemap("sp", (over.listed ?? Object.keys(pages)).map((path) => ({ path }))) : (opened.push(pathname.slice(1)), pages[pathname.slice(1)] ?? 404);
      return typeof answer === "number" ? new Response("erro", { status: answer }) : new Response(answer, { status: 200 });
    });
    return opened;
  }
  const load = (known = NOTHING) => fetchSebraeState("SP", known, { now: NOW });

  it("guarda o que vai acontecer e lembra das páginas sem evento a mostrar", async () => {
    store({
      "palestra-ev-101": sebraePage(),
      "encerrada-ev-102": sebraePage({ when: ["10/12 às 09:00"], day: "20261210" }),
      "caravana-ev-103": sebraePage({ type: "Missão/Caravana", available: false }),
      "removida-ev-104": 404,
    });
    const r = await load();
    expect(r.events.map((e) => e.externalId)).toEqual(["101"]);
    expect(r).toMatchObject({ complete: false, gone: [], pending: 0 });
    expect(Object.keys(r.emptyPages).sort()).toEqual(["102", "103", "104"]);
  });

  it("a página que saiu do ar é apontada; a que falhou fica para depois", async () => {
    const known: SebraeKnown = { ...NOTHING, upcoming: new Map(["101", "102"].map((id) => [id, { url: `${STORE}/x-ev-${id}`, checkedAt: new Date("2026-12-01T00:00:00Z"), saved: true }])) };
    store({ "x-ev-101": 404, "x-ev-102": 500 }, { listed: [] });
    expect(await load(known)).toMatchObject({ events: [], gone: ["101"], pending: 1 });
  }, 20_000);

  it("respeita o robots.txt, e o pedido para ir mais devagar", async () => {
    const opened = store({ "palestra-ev-101": sebraePage() }, { robots: "User-agent: *\nDisallow: /*-ev-" });
    await expect(load()).rejects.toMatchObject({ kind: "blocked", message: expect.stringContaining("pede que robôs não leiam") as unknown as string });
    expect(opened).toEqual([]);
    const many = store(Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`x-ev-10${i}`, 429])));
    await expect(load()).rejects.toMatchObject({ kind: "rate_limited" });
    expect(many.length).toBeLessThanOrEqual(2);
  });

  it("se nenhuma página puder ser lida, a loja mudou de formato", async () => {
    store(Object.fromEntries(["1001", "1002", "1003"].map((id) => [`x-ev-${id}`, "<html><h1>Novo site</h1></html>"])));
    await expect(load()).rejects.toThrow("Sebrae SP: as páginas de eventos mudaram de formato.");
  });
});
