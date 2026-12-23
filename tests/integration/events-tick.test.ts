import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { followAgenda } from "@/modules/events/agendas";
import { recheckOpenAgenda } from "@/modules/events/feeds";
import { parseEventParams } from "@/modules/events/params";
import { registerEventLink } from "@/modules/events/private";
import { setSavedStatus } from "@/modules/events/saved";
import { eventsMaintenance, eventsTick, neededEventFeedKeys } from "@/modules/events/tick";
import { getNotification, notify } from "@/modules/notifications/service";
import { hasAutomatedSearchConsent, revokeAutomatedSearch } from "@/modules/operations/consent";
import { eventOperationSchema } from "@/modules/operations/event-schemas";
import { createEventOperation, eventOperationDraft, eventOperationValues, updateEventOperation } from "@/modules/operations/event-service";
import { operationSchema } from "@/modules/operations/schemas";
import { createOperation, deleteOperation, duplicateOperation, listOperations, runOperationNow, setOperationStatus, updateOperation } from "@/modules/operations/service";
import { NotFoundError } from "@/modules/profiles/access";
import { deleteProfile, saveGuardian } from "@/modules/profiles/profile-service";
import { runTick, schedulerStatus } from "@/modules/search/scheduler";
import { at, eventNotices, icsFixture, later, NOW, saveEvent, setClock, stubSources, type Call } from "./events-fixture";
import { pages, resetPages, visits } from "./fake-web";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";
import { restMarket } from "./market-fixture";

/** O que acontece sem ninguém na tela: rodadas do agendador, lembretes, limpeza e operações de eventos. */

vi.mock("@/lib/safe-fetch", async (importOriginal) => (await import("./fake-web")).fakeSafeFetch(await importOriginal()));

let ana: { userId: string; profileId: string };
let calls: Call[];

beforeEach(async () => {
  setClock();
  resetPages();
  await resetDatabase();
  calls = stubSources();
  const userId = await makeUser("ana@example.com");
  ana = { userId, profileId: (await makeProfile(userId)).id };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const input = (over: Record<string, unknown> = {}) =>
  eventOperationSchema.parse({
    name: "Tecnologia no Brasil", categories: ["TECHNOLOGY"], keywords: [], excludedKeywords: [], places: ["BR"], cities: [], excludedCountries: [], formats: [], horizonDays: 180, freeOnly: false, languages: [],
    sources: ["agendatech"], intervalMinutes: 720, autoRun: true, notify: true, ...over,
  });
const create = (over: Record<string, unknown> = {}, consent = true) => createEventOperation(ana.userId, ana.profileId, input(over), { consent, meta: META });
const save = (eventId: string, status: "SAVED" | "REGISTERED" = "SAVED") => setSavedStatus(ana.userId, ana.profileId, eventId, status, META, NOW);
const tick = () => eventsTick({ deadline: Date.now() + 120_000 });

describe("operações de eventos", () => {
  it("têm autorização própria: a das vagas não vale para elas, nem o contrário", async () => {
    await createOperation(
      ana.userId,
      ana.profileId,
      operationSchema.parse({ name: "Vagas", keywords: ["python"], excludedKeywords: [], countries: [], cities: [], workModes: [], contractTypes: [], seniorities: [], languages: [], salaryMin: null, salaryCurrency: "BRL", salaryPeriod: "MONTH", maxAgeDays: null, searchDescription: false, sources: ["remotive"], boards: [], autoRun: true, notify: true }),
      { consent: true, meta: META },
    );
    await expect(create({}, false)).rejects.toMatchObject({ field: "consent" });
    const op = await create();
    expect(await hasAutomatedSearchConsent(ana.userId, ana.profileId, "EVENTS")).toBe(true);
    expect(await revokeAutomatedSearch(ana.userId, ana.profileId, META, "EVENTS")).toBe(1);
    expect(await prisma.searchOperation.findMany({ select: { kind: true, autoRun: true }, orderBy: { kind: "asc" } })).toEqual([{ kind: "JOBS", autoRun: true }, { kind: "EVENTS", autoRun: false }]);
    await expect(updateEventOperation(ana.userId, op.id, input(), { consent: false, meta: META })).rejects.toMatchObject({ field: "consent" });
  });

  it("perfil de menor precisa da autorização do responsável", async () => {
    const minor = await makeProfile(ana.userId, { label: "Menor", birthDate: "2010-06-01" });
    const make = () => createEventOperation(ana.userId, minor.id, input(), { consent: true, meta: META });
    await expect(make()).rejects.toMatchObject({ field: "autoRun" });
    await saveGuardian(ana.userId, minor.id, { guardianName: "Maria Responsável", guardianContact: "responsavel@example.com", consent: true }, META);
    expect((await make()).kind).toBe("EVENTS");
  });

  it("o rascunho parte da busca aberta ou, sem busca, das áreas de interesse e do país do perfil", async () => {
    await prisma.profilePreferences.upsert({ where: { profileId: ana.profileId }, create: { profileId: ana.profileId, desiredAreas: ["Inteligência artificial", "Design"] }, update: { desiredAreas: ["Inteligência artificial", "Design"] } });
    const blank = await eventOperationDraft(ana.profileId, parseEventParams({}));
    expect(blank).toMatchObject({ name: "", places: ["BR"], autoRun: true });
    expect(blank.categories).toEqual(expect.arrayContaining(["AI", "DESIGN"]));
    const search = await eventOperationDraft(ana.profileId, parseEventParams({ categoria: "empreendedorismo", cidade: "São Paulo, SP", ate: "2027-02-10" }));
    expect(search).toMatchObject({ name: "Empreendedorismo · São Paulo, SP", categories: ["ENTREPRENEURSHIP"], cities: ["São Paulo, SP"], places: [], horizonDays: 60 });
    expect(eventOperationSchema.safeParse(search).success).toBe(true);
  });

  it("duplicar, pausar, editar e excluir seguem o mesmo caminho das de vagas", async () => {
    const op = await create({ excludedCountries: ["AR"], formats: ["ONSITE"], freeOnly: true });
    const copy = await duplicateOperation(ana.userId, op.id, META);
    expect(eventOperationValues(copy)).toEqual({ ...eventOperationValues(op), name: "Tecnologia no Brasil (cópia)" });
    expect(copy.status).toBe("PAUSED");
    await updateEventOperation(ana.userId, op.id, input({ name: "Outra", freeOnly: false }), { consent: false, meta: META });
    await setOperationStatus(ana.userId, op.id, "PAUSED", META);
    // Uma operação de eventos não passa pelo formulário das de vagas.
    await expect(updateOperation(ana.userId, op.id, {} as never, { consent: true, meta: META })).rejects.toBeInstanceOf(NotFoundError);
    const run = await runOperationNow(ana.userId, op.id, META);
    expect([run.status, run.matched]).toEqual(["SUCCESS", 2]);
    expect((await listOperations(ana.userId, ana.profileId)).find((o) => o.id === op.id)).toMatchObject({ name: "Outra", kind: "EVENTS", newMatches: 2 });
    await deleteOperation(ana.userId, op.id, META);
    expect(await prisma.eventMatch.findMany({ select: { operationIds: true } })).toEqual([{ operationIds: [] }, { operationIds: [] }]);
    const bruno = await makeUser("bruno@example.com");
    await expect(updateEventOperation(bruno, copy.id, input(), { consent: true, meta: META })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("rodada do agendador", () => {
  it("lê só o que alguém usa: fontes das operações, agendas e origem dos eventos salvos", async () => {
    expect(await neededEventFeedKeys()).toEqual([]);
    await create({ sources: ["agendatech", "luma", "openagenda"], cities: ["São Paulo, SP"], places: [] });
    await create({ sources: ["confstech"], autoRun: false });
    await save(await saveEvent("developers_events", {}, { feedKey: "developers_events" }));
    await saveEvent("luma", {}, { feedKey: "luma:lisbon" });
    expect((await neededEventFeedKeys()).sort()).toEqual(["agendatech", "developers_events", "luma:saopaulo"]);
  });

  it("uma rodada completa: agendas, operação, aviso e lembrete, sem repetir na seguinte", async () => {
    await restMarket();
    const op = await create();
    const near = await saveEvent("luma", { title: "Encontro de amanhã", start: { at: at("2026-12-23T22:00:00Z") } });
    await save(near);
    // 22/12, 12h: o lembrete de um dia antes (9h) já tinha passado quando o evento foi salvo.
    const first = await runTick({ budgetMs: 200_000 });
    expect(first.events).toMatchObject({ feeds: 1, failed: 0, reminders: 0 });
    expect(first.operations).toEqual([{ status: "SUCCESS", created: 2 }]);
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["2 novos eventos em “Tecnologia no Brasil”"]);
    const reads = calls.length;

    setClock(at("2026-12-23T11:50:00Z"));
    const second = await runTick({ budgetMs: 200_000 });
    expect(second.events.reminders).toBe(1);
    expect(second.operations).toEqual([{ status: "SUCCESS", created: 0 }]);
    // A lista vale por 24 horas: a operação rodou com o que já estava guardado.
    expect(calls).toHaveLength(reads);
    expect((await eventNotices(ana.userId)).map((n) => [n.title, n.link])).toEqual([["É hoje: Encontro de amanhã", `/eventos/${near}`], ["2 novos eventos em “Tecnologia no Brasil”", `/eventos?operacao=${op.id}`]]);
    // A tela de integrações recebe a situação de cada fonte, sem as linhas de controle.
    expect((await schedulerStatus()).feeds.map((f) => f.key)).toEqual(["agendatech"]);
  });

  it("uma fonte fora do ar não impede as outras nem os lembretes", async () => {
    vi.unstubAllGlobals();
    calls = stubSources({ "https://raw.githubusercontent.com/agenda-tech-brasil/": 500 });
    await create({ sources: ["agendatech", "developers_events"] });
    await save(await saveEvent("luma", { title: "Encontro de amanhã", start: { at: at("2026-12-23T22:00:00Z") } }));
    setClock(at("2026-12-23T12:00:00Z"));
    expect(await tick()).toMatchObject({ feeds: 2, failed: 1, reminders: 1 });
  });

  it("confere os salvos: cancelamento na agenda e mudança na página avisam na mesma rodada", async () => {
    const agenda = await followAgenda(ana.userId, ana.profileId, "luma.com/saopaulo", META);
    const luma = await prisma.event.findFirstOrThrow({ where: { feedKey: agenda.feedKey }, orderBy: { startsAt: "asc" } });
    await save(luma.id);
    const page = (date: string) => `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: "Aula aberta", startDate: `${date}T19:00:00-03:00`, location: { "@type": "Place", name: "Auditório", address: { addressLocality: "São Paulo", addressRegion: "SP", addressCountry: "BR" } } })}</script>`;
    pages.set("https://exemplo.org/aula", page("2027-01-20"));
    await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/aula", META);
    visits.length = 0;

    vi.unstubAllGlobals();
    stubSources({ "https://api2.luma.com/ics/": icsFixture("luma-cidade.ics").replace(/(UID:evt-exemplo1[\s\S]*?)STATUS:TENTATIVE/, "$1STATUS:CANCELLED") });
    pages.set("https://exemplo.org/aula", page("2027-01-22"));
    setClock(later(25 * 60));
    expect(await tick()).toMatchObject({ feeds: 1, checked: 1, changed: 1 });
    expect(visits).toEqual(["https://exemplo.org/aula"]);
    expect((await eventNotices(ana.userId)).map((n) => n.title).sort()).toEqual([`Cancelado: ${luma.title}`, "Nova data: Aula aberta"]);
  });

  it("os salvos do OpenAgenda são relidos uma vez por dia; base fora do ar não vira sumiço nem insistência", async () => {
    const answer = (results: unknown[]) => JSON.stringify({ total_count: results.length, results });
    const record = (uid: string, status: number) => ({ uid, slug: uid, title_fr: `Conférence ${uid}`, canonicalurl: `https://openagenda.com/exemple/events/${uid}`, firstdate_begin: "2027-01-21T18:00:00+00:00", firstdate_end: "2027-01-21T19:30:00+00:00", lastdate_begin: "2027-01-21T18:00:00+00:00", lastdate_end: "2027-01-21T19:30:00+00:00", timings: JSON.stringify([{ begin: "2027-01-21T19:00:00+01:00", end: "2027-01-21T20:30:00+01:00" }]), location_city: "Orléans", location_countrycode: "FR", location_name: "Musée", status: JSON.stringify({ id: status }) });
    const base = { city: "Orléans", country: "FR", venue: "Musée", timeZone: "Europe/Paris", start: { at: at("2027-01-21T18:00:00Z") }, end: { at: at("2027-01-21T19:30:00Z") } };
    const a = await saveEvent("openagenda", { ...base, externalId: "1001", title: "Conférence 1001", url: "https://openagenda.com/exemple/events/1001" });
    const b = await saveEvent("openagenda", { ...base, externalId: "1002", title: "Conférence 1002", url: "https://openagenda.com/exemple/events/1002" });
    await save(a);
    await save(b);
    expect(await recheckOpenAgenda(later(60))).toEqual({ checked: 0, missing: 0 });

    const serve = (body: string | number) => {
      vi.unstubAllGlobals();
      return stubSources({ "https://public.opendatasoft.com/": body });
    };
    let requests = serve(503);
    expect(await recheckOpenAgenda(later(21 * 60))).toEqual({ checked: 0, missing: 0 });
    const tries = requests.length;
    expect(await recheckOpenAgenda(later(21 * 60 + 30))).toEqual({ checked: 0, missing: 0 });
    expect(requests).toHaveLength(tries);

    requests = serve(answer([]));
    expect(await recheckOpenAgenda(later(28 * 60))).toEqual({ checked: 2, missing: 0 });
    expect(await prisma.event.count({ where: { missingSince: { not: null } } })).toBe(0);

    requests = serve(answer([record("1001", 6)]));
    expect(await recheckOpenAgenda(later(32 * 60))).toEqual({ checked: 2, missing: 1 });
    expect(requests[0]!.url.searchParams.get("where")).toMatch(/1001.*1002|1002.*1001/);
    expect((await eventNotices(ana.userId)).map((n) => n.title).sort()).toEqual(["Cancelado: Conférence 1001", "Saiu da lista da fonte: Conférence 1002"]);
  });
});

describe("limpeza", () => {
  it("apaga o que perdeu a utilidade e nunca o que alguém salvou", async () => {
    const past = { start: { at: at("2026-10-01T22:00:00Z") } };
    await saveEvent("luma", { title: "Passado", ...past });
    await save(await saveEvent("luma", { title: "Passado e salvo", ...past }));
    await saveEvent("luma", { title: "Sumiu há um mês" });
    await prisma.event.updateMany({ where: { title: "Sumiu há um mês" }, data: { missingSince: at("2026-11-01T00:00:00Z") } });
    await saveEvent("luma", { title: "Ninguém procura mais" });
    await prisma.event.updateMany({ where: { title: "Ninguém procura mais" }, data: { lastSeenAt: at("2026-11-01T00:00:00Z") } });
    await saveEvent("manual", { title: "Meu, sem salvar", url: null }, { owner: ana.profileId });
    await prisma.event.updateMany({ where: { title: "Meu, sem salvar" }, data: { lastSeenAt: at("2026-11-01T00:00:00Z") } });
    // A referência saiu de cena, mas a cópia dela é a que foi salva.
    const twin = { title: "Appdevcon", url: "https://appdevcon.nl", start: { date: "2027-03-16" }, city: "Amsterdam", country: "NL", venue: null };
    const root = await saveEvent("confstech", twin);
    await saveEvent("developers_events", twin);
    await save(root);
    await prisma.event.updateMany({ where: { title: "Appdevcon" }, data: { lastSeenAt: at("2026-11-01T00:00:00Z") } });
    const page = { profileId: ana.profileId, query: "x", queryKey: "x", title: "Página", status: "FOUND" as const };
    await prisma.eventWebPage.createMany({ data: [{ ...page, url: "https://exemplo.org/1", foundAt: at("2026-12-01T00:00:00Z") }, { ...page, url: "https://exemplo.org/2", foundAt: at("2026-12-01T00:00:00Z"), dismissedAt: at("2026-12-01T00:00:00Z") }, { ...page, url: "https://exemplo.org/3", foundAt: NOW }] });
    await prisma.sourceFeed.createMany({ data: [{ key: "openagenda:antiga", source: "openagenda", nextFetchAt: at("2026-12-01T00:00:00Z") }, { key: "luma:lisbon", source: "luma", nextFetchAt: at("2026-12-01T00:00:00Z") }, { key: "confstech", source: "confstech", nextFetchAt: at("2026-12-01T00:00:00Z") }] });

    expect(await eventsMaintenance(NOW)).toEqual({ events: 3, pages: 1, feeds: 2 });
    expect((await prisma.event.findMany({ orderBy: { title: "asc" } })).map((e) => e.title)).toEqual(["Appdevcon", "Appdevcon", "Meu, sem salvar", "Passado e salvo"]);
    expect((await prisma.sourceFeed.findMany()).map((f) => f.key)).toEqual(["confstech"]);
  });

  it("excluir o perfil leva agendas, eventos privados e o controle de leitura delas", async () => {
    const other = await makeProfile(ana.userId, { label: "Outro" });
    pages.set("https://exemplo.org/a.ics", icsFixture("google-agenda.ics"));
    const agenda = await followAgenda(ana.userId, other.id, "https://exemplo.org/a.ics", META);
    expect(await prisma.sourceFeed.count({ where: { key: agenda.feedKey } })).toBe(1);
    await deleteProfile(ana.userId, other.id, META);
    expect([await prisma.event.count(), await prisma.eventAgenda.count(), await prisma.sourceFeed.count()]).toEqual([0, 0, 0]);
  });
});

it("um aviso só abre para a conta dele", async () => {
  const id = (await notify({ userId: ana.userId, profileId: ana.profileId, kind: "event_reminder", title: "x", body: "y", link: "/eventos/1" }))!;
  const bruno = await makeUser("bruno@example.com");
  expect(await getNotification(bruno, id)).toBeNull();
  expect(await getNotification(ana.userId, id)).toMatchObject({ link: "/eventos/1", profileId: ana.profileId });
});
