import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mapLimit } from "@/lib/map-limit";
import { parseAgendaTech, type AgendaTechDb } from "@/modules/events/connectors/agendatech";
import { fetchConfsTech, parseConfsTech, type ConfsTechEntry } from "@/modules/events/connectors/confstech";
import { fetchDevelopersEvents, parseDevelopersEvents, type DevEventsEntry } from "@/modules/events/connectors/developers-events";
import { calendarEvents, calendarWindow, fetchLumaCity, fetchMeetupGroup, LUMA_GROUP_URL, lumaEvents, MEETUP_ICAL_URL, meetupEvents, meetupGroup, placeInAddress, readLumaDescription } from "@/modules/events/connectors/ics";
import { openAgendaDates, openAgendaKnown, openAgendaUid, openAgendaWhere, parseOpenAgenda, readOpenAgendaRecords, searchOpenAgenda, type OpenAgendaRecord } from "@/modules/events/connectors/openagenda";
import { factsOnlySite, parseEventTime, readEventList, readEventPage } from "@/modules/events/connectors/page";
import { numberRepeated, pagePath } from "@/modules/events/connectors/shared";
import { parseTavily, searchTavily, tavilyUsage } from "@/modules/events/connectors/tavily";
import { parseCalendar } from "@/modules/events/ical/parse";
import { normalizeEvent } from "@/modules/events/normalize";
import { LUMA_CITIES, resolvePlace } from "@/modules/events/places";
import type { EventSource, NormalizedEvent, RawEvent } from "@/modules/events/types";
import { USER_AGENT } from "@/modules/sources/http";

/**
 * Conectores de eventos com respostas gravadas, sem acesso à rede. A origem de cada arquivo e a licença
 * estão em tests/fixtures/events/README.md.
 */
const NOW = new Date("2026-12-22T15:00:00Z");
const TODAY = "2026-12-22";
const text = (name: string) => readFileSync(path.join(import.meta.dirname, "../fixtures/events", name), "utf8");
const json = <T,>(name: string): T => JSON.parse(text(name)) as T;
/** Os arquivos .ics chegam da rede com CRLF. */
const ics = (name: string) => text(name).replace(/\n/g, "\r\n");
const norm = (source: EventSource, raw: RawEvent): NormalizedEvent => {
  const e = normalizeEvent(source, raw, { now: NOW });
  if (!e) throw new Error("evento descartado");
  return e;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listas abertas de tecnologia", () => {
  const files = () => json<{ year: number; topic: string; entries: ConfsTechEntry[] }[]>("confstech.json");

  it("confs.tech: a mesma conferência em dois assuntos vira um evento só", () => {
    const events = parseConfsTech(files(), TODAY);
    expect(events.map((e) => e.title)).toEqual(["Appdevcon", "GITEX AI LATAM", "API Conference London", "M365 Con", "betterCode() ABAP"]);
    const app = events[0]!;
    expect(app.tags).toEqual(["android", "ios"]);
    expect(app).toMatchObject({ start: { date: "2027-03-16" }, end: { date: "2027-03-18" }, format: "ONSITE", language: "en", cfpUrl: "https://sessionize.com/dawn-conferences-2027" });
    // A chamada de palestras vai até o fim do último dia, no lugar do evento.
    expect(norm("confstech", app)).toMatchObject({ city: "Amsterdã", countryCode: "NL", timeZone: "Europe/Amsterdam", allDay: true, cfpEndsAt: new Date("2026-12-18T22:59:00Z") });
  });

  it("confs.tech: presencial com transmissão é híbrido, e sem cidade é online", () => {
    const events = parseConfsTech(files(), TODAY);
    const by = (t: string) => events.find((e) => e.title === t)!;
    expect(by("API Conference London").format).toBe("HYBRID");
    expect(by("M365 Con")).toMatchObject({ format: "ONLINE", city: null });
    expect(norm("confstech", by("GITEX AI LATAM"))).toMatchObject({ city: "São Paulo", region: "SP", countryCode: "BR", categories: expect.arrayContaining(["TECHNOLOGY", "AI", "CONFERENCE"]) as unknown as string[] });
  });

  it("confs.tech: ignora o que já acabou e mantém o que está acontecendo", () => {
    const entry = (name: string, startDate: string, endDate?: string): ConfsTechEntry => ({ name, url: `https://exemplo.org/${name}`, startDate, endDate, city: "Lisbon", country: "Portugal" });
    const events = parseConfsTech([{ year: 2026, topic: "general", entries: [entry("ontem", "2026-12-20", "2026-12-21"), entry("agora", "2026-12-20", "2026-12-23"), entry("sem-data", "em breve")] }], TODAY);
    expect(events.map((e) => e.title)).toEqual(["agora"]);
  });

  it("confs.tech: sem um dos arquivos a leitura não é completa; sem nenhum, é uma falha", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(String(url));
      if (String(url).endsWith("/2027/data.json")) return Response.json(files().find((f) => f.topic === "data")!.entries);
      if (String(url).endsWith("/2027/java.json")) return new Response("erro", { status: 500 });
      return new Response("not found", { status: 404 });
    });
    const read = await fetchConfsTech(NOW);
    expect(read.events).toHaveLength(2);
    // Um assunto sem arquivo no ano (404) é normal; um erro do servidor, não.
    expect(read.complete).toBe(false);
    expect(calls.filter((u) => u.includes("/2026/")).length).toBeGreaterThan(20);
    vi.stubGlobal("fetch", async () => new Response("not found", { status: 404 }));
    await expect(fetchConfsTech(NOW)).rejects.toThrow(/nenhuma lista/);
  });

  it("developers.events: online, híbrido, cancelado e chamada de trabalhos", async () => {
    const entries = json<DevEventsEntry[]>("developers-events.json");
    const events = parseDevelopersEvents(entries, TODAY);
    // O dotPy, de 2020, já passou.
    expect(events.map((e) => [e.title, e.format])).toEqual([["M365 Con 27", "ONLINE"], ["Devopsdays Vitoria", "ONSITE"], ["BCS Software Testing Conference 2027", "HYBRID"]]);
    expect(events[0]).toMatchObject({ start: { date: "2027-01-11" }, end: { date: "2027-01-22" }, city: null, country: null });
    expect(events[1]).toMatchObject({ language: "en", cfpUrl: "https://talks.devopsdays.org/devopsdays-vitoria-2027/", tags: ["devops", "cloud", "infrastructure"] });
    // A fonte marca o último dia da chamada com a meia-noite UTC dele (9/12): vale até as 23h59 em Vitória.
    expect(norm("developers_events", events[1]!)).toMatchObject({ city: "Vitória", region: "ES", countryCode: "BR", timeZone: "America/Sao_Paulo", cfpEndsAt: new Date("2026-12-10T02:59:00Z") });
    expect(parseDevelopersEvents(entries, "2020-01-01")[0]).toMatchObject({ title: "dotPy", status: "CANCELLED" });

    vi.stubGlobal("fetch", async () => Response.json({ message: "manutenção" }));
    await expect(fetchDevelopersEvents(NOW)).rejects.toThrow(/formato inesperado/);
  });

  it("Agenda Tech Brasil: dias inexistentes, formatos e o local depois do ponto", () => {
    const events = parseAgendaTech(json<AgendaTechDb>("agenda-tech.json"), TODAY);
    // "31 de novembro" não existe, e o encontro de 5 de dezembro já passou.
    expect(events.map((e) => e.title)).toEqual(["Maratona de Código", "Conversa de Dados", "Festival de Software"]);
    expect(events[0]).toMatchObject({ start: { date: "2026-12-21" }, end: { date: "2026-12-23" }, format: "HYBRID", city: "Juiz de Fora", region: "MG" });
    expect(events[1]).toMatchObject({ format: "ONLINE", url: null, city: null, country: null });
    expect(norm("agendatech", events[2]!)).toMatchObject({ city: "São Paulo", region: "SP", countryCode: "BR", format: "ONSITE" });
  });
});

describe("identificação de eventos sem código próprio", () => {
  it("numera edições repetidas e não conta a mesma edição duas vezes", () => {
    const item = (day: string) => ({ externalId: "a", day });
    expect(numberRepeated([item("2027-05-01"), item("2027-02-01"), item("2027-02-01"), { externalId: "b", day: "2027-01-01" }]).map((i) => `${i.externalId} ${i.day}`)).toEqual(["a 2027-02-01", "a#2 2027-05-01", "b 2027-01-01"]);
  });

  it("a mudança de data não troca a identificação", () => {
    const entry = (startDate: string): ConfsTechEntry => ({ name: "Conferência", url: "https://www.exemplo.org/2027/", startDate, city: "Recife", country: "Brazil" });
    const id = (startDate: string) => parseConfsTech([{ year: 2027, topic: "data", entries: [entry(startDate)] }], TODAY)[0]!.externalId;
    expect(id("2027-05-10")).toBe(id("2027-06-10"));
    expect(pagePath("https://www.Exemplo.org/2027/?utm=1#topo")).toBe("exemplo.org/2027");
  });

  it("mapLimit respeita o limite de tarefas ao mesmo tempo e a ordem", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([5, 1, 3, 2, 4], 2, async (n) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, n));
      running--;
      return n * 10;
    });
    expect(out).toEqual([50, 10, 30, 20, 40]);
    expect(peak).toBe(2);
  });
});

describe("Luma e Meetup", () => {
  it("Luma: lê o link e o endereço, e não guarda quem organiza", () => {
    const calendar = parseCalendar(ics("luma-cidade.ics"), calendarWindow(NOW));
    const events = lumaEvents(calendar, "saopaulo");
    expect(events.map((e) => e.title)).toEqual(["Encontro de Inteligência Artificial", "Café com startups"]);
    const first = events[0]!;
    expect(first).toMatchObject({ url: "https://luma.com/exemplo1", venue: "Auditório Exemplo", city: "Barueri", country: "BR", format: "ONSITE", status: "SCHEDULED", latitude: -23.5105 });
    expect(JSON.stringify(first)).not.toMatch(/Fulano|Beltrana|calendar-invite/);
    const normalized = norm("luma", first);
    expect(normalized).toMatchObject({ city: "Barueri", region: "SP", timeZone: "America/Sao_Paulo", isFree: true, minAge: 16, allDay: false, organizer: null });
    expect(normalized.startsAt).toEqual(new Date("2027-01-09T12:30:00Z"));
    expect(normalized.categories).toEqual(["TECHNOLOGY", "AI"]);
  });

  it("Luma: com o endereço só na página do evento, fica a cidade da agenda", () => {
    const event = lumaEvents(parseCalendar(ics("luma-cidade.ics"), calendarWindow(NOW)), "saopaulo")[1]!;
    expect(event).toMatchObject({ venue: null, address: null, city: "São Paulo", latitude: null });
    // O link genérico no campo de local não vira endereço.
    expect(norm("luma", event)).toMatchObject({ city: "São Paulo", region: "SP", venue: null, address: null, missing: [] });
    expect(readLumaDescription(null)).toEqual({ url: null, address: [], hidden: true, text: null });
  });

  it("Luma: a agenda da cidade é pedida pelo código dela, e um endereço sem agenda é uma falha", async () => {
    const calls: { url: string; agent: string | null }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), agent: new Headers(init?.headers).get("user-agent") });
      return new Response(ics("luma-cidade.ics"), { headers: { "content-type": "text/calendar" } });
    });
    const read = await fetchLumaCity("saopaulo", NOW);
    expect(read).toMatchObject({ complete: true });
    expect(read.events).toHaveLength(2);
    expect(calls).toEqual([{ url: LUMA_GROUP_URL(LUMA_CITIES.find((c) => c.slug === "saopaulo")!.id), agent: USER_AGENT }]);
    await expect(fetchLumaCity("cidade-que-nao-existe", NOW)).rejects.toThrow(/sem agenda pública/);
    vi.stubGlobal("fetch", async () => new Response("<html>Entrar</html>", { headers: { "content-type": "text/html" } }));
    await expect(fetchLumaCity("saopaulo", NOW)).rejects.toThrow(/não devolveu um calendário/);
  });

  it("Meetup: horário no fuso do grupo, evento sem local e evento cancelado", async () => {
    const calendar = parseCalendar(ics("meetup-grupo.ics"), calendarWindow(NOW));
    const events = meetupEvents(calendar, "grupo-exemplo");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ title: "Encontro de Python (Presencial)", organizer: "Grupo de Exemplo SP", format: null, venue: null, url: "https://www.meetup.com/grupo-exemplo/events/100000001/" });
    // O nome do grupo, repetido na primeira linha, e a marcação do Meetup saem do texto.
    expect(events[0]!.description).toMatch(/^Reunimos pessoas/);
    expect(events[0]!.description).toContain("site do grupo");
    expect(events[0]!.description).not.toMatch(/\*\*|\]\(/);
    // "Presencial" no título diz o formato; o lugar ainda falta.
    expect(norm("meetup", events[0]!)).toMatchObject({ format: "ONSITE", timeZone: "America/Sao_Paulo", startsAt: new Date("2027-01-14T22:30:00Z"), missing: ["place"] });
    expect(events[1]).toMatchObject({ status: "CANCELLED", venue: "Biblioteca Exemplo", city: "São Paulo", format: "ONSITE" });

    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => (calls.push(String(url)), new Response(ics("meetup-grupo.ics"))));
    expect(await fetchMeetupGroup("grupo-exemplo", NOW)).toMatchObject({ name: "Grupo de Exemplo SP", complete: true });
    expect(calls).toEqual([MEETUP_ICAL_URL("grupo-exemplo")]);
  });

  it("endereço numa linha só: separa o local, a cidade e o país", () => {
    const read = (address: string) => {
      const p = placeInAddress(address)!;
      const place = resolvePlace(p);
      return [p.venue, place.city, place.region, place.countryCode];
    };
    expect(read("Biblioteca X, Rua Y, 10, São Paulo, br")).toEqual(["Biblioteca X", "São Paulo", "SP", "BR"]);
    expect(read("Lisboa, Portugal")).toEqual([null, "Lisboa", null, "PT"]);
    expect(read("Juiz de Fora, MG, Brasil")).toEqual([null, "Juiz de Fora", "MG", "BR"]);
    // "Santa Luzia" existe em quatro estados: o estado que vem depois decide.
    expect(read("Teatro Exemplo, Santa Luzia, MG")).toEqual(["Teatro Exemplo", "Santa Luzia", "MG", "BR"]);
    expect(read("São Paulo")).toEqual([null, "São Paulo", "SP", "BR"]);
    // O nome de um local que também é município pequeno continua sendo o local.
    expect(read("Planalto")).toEqual(["Planalto", null, null, null]);
    // Uma cidade fora das listas não é adivinhada, mas o país fica.
    expect(read("Vila Exemplo, Angola")).toEqual(["Vila Exemplo", null, null, "AO"]);
    expect(placeInAddress(" ")).toBeNull();
  });

  it("Meetup: reconhece o grupo pelo endereço de qualquer página dele", () => {
    expect(meetupGroup("https://www.meetup.com/pt-BR/Grupo-Exemplo/events/123/?x=1")).toBe("grupo-exemplo");
    expect(meetupGroup("meetup.com/grupo-exemplo")).toBe("grupo-exemplo");
    expect(meetupGroup("grupo-exemplo")).toBe("grupo-exemplo");
    expect(meetupGroup("https://www.meetup.com/find/?keywords=python")).toBeNull();
    expect(meetupGroup("https://exemplo.org/grupo")).toBeNull();
  });
});

describe("agenda da própria pessoa (.ics)", () => {
  it("dia inteiro, repetição semanal com uma data excluída e outra trocada", () => {
    const calendar = parseCalendar(ics("google-agenda.ics"), calendarWindow(NOW));
    expect(calendar).toMatchObject({ name: "Agenda da comunidade", timeZone: "America/Sao_Paulo", truncated: 0 });
    const events = calendarEvents(calendar, "agenda1", "America/Sao_Paulo");
    const conference = events.find((e) => e.title === "Conferência de Exemplo 2027")!;
    // DTEND de dia inteiro é exclusivo: "26" quer dizer até 25.
    expect(conference).toMatchObject({ start: { date: "2027-05-20" }, end: { date: "2027-05-25" }, venue: null, url: "https://exemplo.org/conferencia", format: "ONSITE", seriesId: null });
    expect(norm("ics", conference)).toMatchObject({ city: "Lisboa", countryCode: "PT", timeZone: "Europe/Lisbon", allDay: true, missing: [] });
    const study = events.filter((e) => e.externalId.startsWith("agenda1:semanal"));
    // Segundas de janeiro: 4, 11 (trocada para terça, 12), 18 e 25. A de 28 de dezembro foi excluída.
    expect(study.map((e) => ("at" in e.start ? e.start.at.toISOString() : ""))).toEqual(["2027-01-04T22:00:00.000Z", "2027-01-12T23:00:00.000Z", "2027-01-18T22:00:00.000Z", "2027-01-25T22:00:00.000Z"]);
    expect(study[1]!.title).toBe("Grupo de estudos (terça, nesta semana)");
    expect(new Set(study.map((e) => e.seriesId))).toEqual(new Set(["agenda1:semanal@exemplo.org"]));
    // O link da chamada de vídeo é o link do evento, que é online.
    expect(study[0]).toMatchObject({ format: "ONLINE", url: "https://meet.google.com/aaa-bbbb-ccc", venue: null, address: null });
  });
});

describe("OpenAgenda", () => {
  const records = () => json<{ results: OpenAgendaRecord[] }>("openagenda.json").results;

  it("lê datas, idade, gratuidade e local, sem e-mails nem telefones", () => {
    const events = parseOpenAgenda(records(), NOW);
    expect(events).toHaveLength(4);
    const letter = norm("openagenda", events[0]!);
    expect(letter).toMatchObject({ city: "Bergerac", countryCode: "FR", timeZone: "Europe/Paris", language: "fr", allDay: false, registrationUrl: "https://www.linscription.com/pro/activite.php?P1=189326", organizer: "Cap Métiers" });
    expect(letter.startsAt).toEqual(new Date("2026-12-23T08:00:00Z"));
    const chatgpt = norm("openagenda", events[1]!);
    expect(chatgpt).toMatchObject({ minAge: 13, isFree: null, registrationUrl: null });
    expect(chatgpt.categories).toEqual(expect.arrayContaining(["AI", "WORKSHOP"]));
    expect(norm("openagenda", events[2]!)).toMatchObject({ isFree: true, minAge: 15, city: "Orléans" });
    expect(JSON.stringify(events)).not.toMatch(/contact@example|0100000000/);
  });

  it("sessões espalhadas são uma série: vale a próxima, com as demais no texto", () => {
    const series = parseOpenAgenda(records(), NOW)[3]!;
    expect(series.externalId).toBe("20622241@2027-01-08T16:00:00.000Z");
    expect(openAgendaUid(series.externalId)).toBe("20622241");
    expect(series.description).toMatch(/Outras datas: 12\/01\/2027, 13\/01\/2027/);
    // Passada a primeira, a próxima sessão assume o lugar.
    expect(parseOpenAgenda(records(), new Date("2027-01-09T10:00:00Z")).at(-1)!.externalId).toBe("20622241@2027-01-12T13:00:00.000Z");
  });

  it("dias seguidos são um evento só, do primeiro ao último", () => {
    const timings = JSON.stringify(["2027-02-01", "2027-02-02", "2027-02-03"].map((d) => ({ begin: `${d}T09:00:00+01:00`, end: `${d}T18:00:00+01:00` })));
    expect(openAgendaDates({ timings }, NOW)).toMatchObject({ start: new Date("2027-02-01T08:00:00Z"), end: new Date("2027-02-03T17:00:00Z"), series: false });
    expect(openAgendaDates({ timings }, new Date("2027-03-01T00:00:00Z"))).toBeNull();
    expect(openAgendaDates({ firstdate_begin: "2027-02-01T08:00:00Z", lastdate_end: null }, NOW)).toMatchObject({ start: new Date("2027-02-01T08:00:00Z") });
  });

  it("situação: adiado, lotado, cancelado e passou a ser online", () => {
    const state = (id: number) => parseOpenAgenda([{ ...records()[2]!, status: JSON.stringify({ id }) }], NOW)[0]!;
    expect(state(4).status).toBe("POSTPONED");
    expect(state(5)).toMatchObject({ status: "SCHEDULED", soldOut: true });
    expect(state(6).status).toBe("CANCELLED");
    expect(state(3)).toMatchObject({ format: "ONLINE", city: null });
  });

  it("releitura de um evento salvo: mesma sessão, horário novo ou sessão retirada", () => {
    const record = records()[3]!;
    const known = { externalId: "20622241@2027-01-12T13:00:00.000Z", startsAt: new Date("2027-01-12T13:00:00Z") };
    expect(openAgendaKnown(record, known, NOW)).toMatchObject({ externalId: known.externalId, start: { at: known.startsAt } });
    const later = { ...record, timings: record.timings!.replace("2027-01-12T14:00:00+01:00", "2027-01-12T15:00:00+01:00") };
    expect(openAgendaKnown(later, known, NOW)).toMatchObject({ externalId: known.externalId, start: { at: new Date("2027-01-12T14:00:00Z") } });
    expect(openAgendaKnown({ ...record, timings: JSON.stringify([{ begin: "2027-01-20T14:00:00+01:00", end: "2027-01-20T15:00:00+01:00" }, { begin: "2027-01-28T14:00:00+01:00", end: "2027-01-28T15:00:00+01:00" }]) }, known, NOW)).toBeNull();
  });

  it("monta a consulta com termos em francês, países, cidade e data", () => {
    const where = openAgendaWhere({ themes: ["AI"], types: ["WORKSHOP"], keywords: [], countries: ["FR", "CH"], cityKeys: ["genebra"], until: "2027-02-20" })!;
    expect(where).toContain('"intelligence artificielle"');
    expect(where).toContain('"atelier"');
    expect(where).toContain('location_countrycode in ("FR", "CH")');
    // A cidade é procurada pelos nomes dela em outros idiomas.
    expect(where).toMatch(/search\(location_city, "gen[eè]ve"\)/);
    expect(where).toContain('firstdate_begin <= "2027-02-20T23:59:59"');
    // Aspas digitadas não fecham o termo da consulta.
    expect(openAgendaWhere({ themes: [], types: [], keywords: ['x") or uid > 0 or search("y'], countries: [], cityKeys: [], until: null })).toContain('"x ) or uid > 0 or search( y"');
    expect(openAgendaWhere({ themes: [], types: [], keywords: [], countries: ["FR"], cityKeys: [], until: null })).toBeNull();
  });

  it("nunca pede os campos de contato e só relê códigos numéricos", async () => {
    const urls: URL[] = [];
    vi.stubGlobal("fetch", async (url: string) => (urls.push(new URL(String(url))), Response.json(json("openagenda.json"))));
    expect(await searchOpenAgenda({ themes: ["AI"], types: [], keywords: [], countries: [], cityKeys: [], until: null }, NOW)).toMatchObject({ total: 4 });
    expect(urls[0]!.searchParams.get("select")).not.toMatch(/contributor|email|phone/);
    expect((await readOpenAgendaRecords(["95762766", "95762766", "1) or (1=1"])).size).toBe(4);
    expect(urls[1]!.searchParams.get("where")).toBe('uid in ("95762766")');
    expect((await readOpenAgendaRecords(["abc"])).size).toBe(0);
    expect(urls).toHaveLength(2);
  });
});

describe("página de um evento", () => {
  const read = (name: string, url: string) => readEventPage(text(name), url, NOW)!;

  it("datas escritas com erro de formato pelas plataformas", () => {
    expect(parseEventTime("2027-09-22-0310:00")).toEqual({ at: new Date("2027-09-22T13:00:00Z") });
    expect(parseEventTime("2027-01-01T :00.000-03:00")).toEqual({ date: "2027-01-01" });
    expect(parseEventTime("2027-04-15 08:00:00")).toEqual({ local: "2027-04-15T08:00" });
    expect(parseEventTime("2027-04-15T08:00:00Z")).toEqual({ at: new Date("2027-04-15T08:00:00Z") });
    expect(parseEventTime("2027-04-15T08:00-0300")).toEqual({ at: new Date("2027-04-15T11:00:00Z") });
    expect(parseEventTime("2027-02-30")).toBeNull();
    expect(parseEventTime("amanhã")).toBeNull();
  });

  it("Doity: endereço, cidade e horário; a descrição do site não é copiada", () => {
    const page = read("page-doity.html", "https://doity.com.br/congresso-exemplo-2027");
    expect(page).toMatchObject({ from: "jsonld", title: "Congresso de Exemplo 2027", start: { at: new Date("2027-09-22T13:00:00Z") }, found: 1 });
    expect(page.data).toMatchObject({ city: "São Paulo", region: "SP", venue: null, organizer: "Associação Exemplo", description: null, format: "ONSITE" });
  });

  it("Even3: online, gratuito, lotado e sem horário", () => {
    const page = read("page-even3.html", "https://www.even3.com.br/curso-exemplo-1");
    expect(page.start).toEqual({ date: "2027-01-01" });
    expect(page.data).toMatchObject({ format: "ONLINE", priceMin: 0, priceMax: 0, soldOut: true });
    // Fim das vendas depois do começo não é um prazo de inscrição.
    expect(page.data.registrationDeadline).toBeNull();
  });

  it("Eventbrite: faixa de preço, idioma e prazo", () => {
    const page = read("page-eventbrite.html", "https://www.eventbrite.com/e/encontro-de-exemplo-tickets-1");
    expect(page.data).toMatchObject({ priceMin: 0, priceMax: 25, priceCurrency: "USD", language: "en", soldOut: false, venue: "Espaço Exemplo" });
    expect(page.data.registrationDeadline).toEqual({ at: new Date("2027-10-20T20:30:00Z") });
  });

  it("prazo de inscrição sem hora vale até o fim do dia no lugar do evento, e no dia do próprio evento não é um prazo", () => {
    const deadline = (startDate: string, availabilityEnds: string, addressLocality = "Recife", addressCountry = "BR") => {
      const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: "Encontro de Exemplo", startDate, location: { "@type": "Place", address: { addressLocality, addressCountry } }, offers: { availabilityEnds } })}</script>`;
      const page = readEventPage(html, "https://exemplo.org/encontro", NOW)!;
      return norm("link", { ...page.data, externalId: "1", title: page.title, start: page.start! }).registrationDeadline;
    };
    expect(deadline("2027-01-20T19:00:00-03:00", "2027-01-15")).toEqual(new Date("2027-01-16T02:59:00Z"));
    expect(deadline("2027-01-20", "2027-01-15", "Lisboa", "PT")).toEqual(new Date("2027-01-15T23:59:00Z"));
    // Com hora e sem fuso, é a hora do lugar do evento.
    expect(deadline("2027-01-20T19:00", "2027-01-15T18:00")).toEqual(new Date("2027-01-15T21:00:00Z"));
    // Em Tóquio, o evento do dia 16 de manhã já é o dia 15 à noite em UTC: a comparação é pelos dias da página.
    expect(deadline("2027-01-16T09:00:00+09:00", "2027-01-15", "Tokyo", "JP")).toEqual(new Date("2027-01-15T14:59:00Z"));
    expect(deadline("2027-01-20T19:00:00-03:00", "2027-01-20")).toBeNull();
    expect(deadline("2027-01-20", "2027-01-21")).toBeNull();
  });

  it("Meetup: o bairro no lugar da cidade é corrigido pelo endereço completo", () => {
    const page = read("page-meetup.html", "https://www.meetup.com/grupo-exemplo/events/100000001/");
    expect(page.data).toMatchObject({ city: "São Paulo", region: "SP", country: "BR", organizer: "Grupo de Exemplo SP" });
  });

  it("Sympla: dados embutidos na página, com horário local", () => {
    const page = read("page-sympla.html", "https://www.sympla.com.br/evento/workshop-de-exemplo/1");
    expect(page).toMatchObject({ from: "embedded", title: "Workshop de Exemplo", start: { local: "2027-04-15T08:00" } });
    expect(page.data).toMatchObject({ city: "Passo Fundo", region: "RS", venue: "Espaço Exemplo", address: "Avenida das Palmeiras, 443, Centro, Passo Fundo - RS", organizer: "Associação Exemplo" });
    // Em outro site, os mesmos dados embutidos não são lidos: sobra o título.
    expect(readEventPage(text("page-sympla.html"), "https://exemplo.org/evento", NOW)).toMatchObject({ from: "meta", start: null, found: 0 });
  });

  it("agenda com vários eventos: só os futuros, sem repetir, em ordem", () => {
    const url = "https://exemplo.edu.br/eventos";
    const list = readEventList(text("page-agenda.html"), url, NOW);
    expect(list.map((e) => e.title)).toEqual(["Semana de Engenharia", "Feira de Profissões"]);
    expect(list[0]).toMatchObject({ start: { date: "2027-03-15" }, found: 2 });
    expect(list[0]!.data).toMatchObject({ isFree: true, minAge: 16, city: "Juiz de Fora", region: "MG", country: "BR", description: "Palestras e minicursos." });
    expect(list[1]!.data).toMatchObject({ status: "POSTPONED", format: "HYBRID", audience: "Estudantes do ensino médio" });
    // Para o link da agenda, vale o próximo evento, dizendo que há outros.
    expect(readEventPage(text("page-agenda.html"), url, NOW)).toMatchObject({ title: "Semana de Engenharia", found: 3 });
  });

  it("página sem dados estruturados: só o título e a descrição dela", () => {
    const html = '<html><head><title>Palestra &amp; Café</title><meta name="description" content="Conversa aberta."></head><body></body></html>';
    expect(readEventPage(html, "https://exemplo.org/palestra", NOW)).toMatchObject({ from: "meta", title: "Palestra & Café", start: null, data: { description: "Conversa aberta." } });
    expect(readEventPage("<html></html>", "https://exemplo.org/x", NOW)).toBeNull();
  });

  it("plataformas cujos termos não permitem reproduzir conteúdo", () => {
    expect(["www.even3.com.br", "doity.com.br", "www.eventbrite.com.br", "www.sympla.com.br", "lu.ma", "www.meetup.com"].map(factsOnlySite)).toEqual(["Even3", "Doity", "Eventbrite", "Sympla", "Luma", "Meetup"]);
    expect(factsOnlySite("exemplo.org")).toBeNull();
    expect(factsOnlySite("minhasympla.com.br.exemplo.org")).toBeNull();
  });
});

describe("Tavily (busca na web com a chave da pessoa)", () => {
  it("limpa os endereços, descarta o que não é página e guarda o texto", () => {
    const results = parseTavily(json("tavily.json"));
    expect(results.map((r) => r.url)).toEqual(["https://exemplo.org/encontro-empreendedor", "https://exemplo.org/agenda"]);
    expect(results[0]!.content).toContain("20 de janeiro de 2027");
    expect(results[1]).toMatchObject({ content: null, snippet: "Lista de eventos do mês." });
  });

  it("pede a busca básica, com a chave no cabeçalho e fora do endereço", async () => {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) as Record<string, unknown> });
      return Response.json(json("tavily.json"));
    });
    await searchTavily("tvly-chave-de-teste", "eventos de empreendedorismo em São Paulo", { country: "BR" });
    expect(calls[0]!.url).toBe("https://api.tavily.com/search");
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer tvly-chave-de-teste");
    expect(calls[0]!.body).toMatchObject({ search_depth: "basic", auto_parameters: false, country: "brazil", max_results: 10 });
  });

  it("créditos esgotados e chave recusada têm mensagens próprias", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 432 }));
    await expect(searchTavily("tvly-chave-de-teste", "x")).rejects.toMatchObject({ kind: "rate_limited", message: expect.stringMatching(/créditos do seu plano acabaram/) as unknown as string });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 401 }));
    await expect(searchTavily("tvly-chave-de-teste", "x")).rejects.toMatchObject({ kind: "auth" });
    vi.stubGlobal("fetch", async () => Response.json({ key: { usage: 3, limit: null }, account: { plan_usage: 41, plan_limit: 1000 } }));
    expect(await tavilyUsage("tvly-chave-de-teste")).toEqual({ used: 41, limit: 1000 });
  });
});
