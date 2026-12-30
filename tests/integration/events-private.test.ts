import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as readFeed } from "@/app/api/v1/calendario/[file]/route";
import { prisma } from "@/lib/db";
import { followAgenda, listAgendas, refreshAgenda, unfollowAgenda } from "@/modules/events/agendas";
import { calendarPage, eventsOverview, upcomingItems } from "@/modules/events/calendar";
import { eventFormSchema, formFromEvent, type EventFormValues } from "@/modules/events/event-form";
import { parseCalendar } from "@/modules/events/ical/parse";
import { checkDueLinkEvents, checkLinkEvent, checkNow, confirmEvent, createEvent, deleteEvent, registerEventLink, updateEvent } from "@/modules/events/private";
import { eventDetail, setDismissed, setEventNotes, setEventReminders, setSavedStatus, unsaveEvent } from "@/modules/events/saved";
import { calendarFile, createCalendarFeed, getCalendarFeed, readCalendarFeed, revokeCalendarFeed, setFeedApplications } from "@/modules/events/subscription";
import { upsertEvents } from "@/modules/events/store";
import { NotFoundError } from "@/modules/profiles/access";
import { changeStage, createApplication } from "@/modules/applications/service";
import { addReminder } from "@/modules/applications/reminders";
import { makeJob, setupPerson } from "./applications-fixture";
import { at, eventNotices, fixture, icsFixture, later, makeEvent, NOW, saveEvent, setClock, stubSources } from "./events-fixture";
import { pages, resetPages, visits } from "./fake-web";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";

/** O que é de cada perfil: eventos salvos e registrados, agendas, calendário e assinatura. */

vi.mock("@/lib/safe-fetch", async (importOriginal) => (await import("./fake-web")).fakeSafeFetch(await importOriginal()));

type Person = { userId: string; profileId: string };
let ana: Person;
let bruno: Person;

beforeEach(async () => {
  setClock();
  resetPages();
  await resetDatabase();
  const person = async (email: string) => {
    const userId = await makeUser(email);
    return { userId, profileId: (await makeProfile(userId)).id };
  };
  ana = await person("ana@example.com");
  bruno = await person("bruno@example.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const save = (p: Person, eventId: string, status: "SAVED" | "INTERESTED" | "REGISTERED" | "ATTENDED" = "SAVED", now = NOW) => setSavedStatus(p.userId, p.profileId, eventId, status, META, now);
const event = (id: string) => prisma.event.findUniqueOrThrow({ where: { id } });
const eventPage = (over: Record<string, unknown> = {}, body = "") =>
  `<html><head><title>Encontro</title><script type="application/ld+json">${JSON.stringify({
    "@type": "Event", name: "Encontro de IA", startDate: "2027-01-20T19:00:00-03:00", endDate: "2027-01-20T22:00:00-03:00", isAccessibleForFree: true,
    location: { "@type": "Place", name: "Auditório", address: { addressLocality: "São Paulo", addressRegion: "SP", addressCountry: "BR" } }, ...over,
  })}</script></head><body>${body}</body></html>`;

describe("eventos salvos", () => {
  it("muda de situação e só registra presença quando o evento começou", async () => {
    const id = await saveEvent("luma", { title: "Encontro de IA" });
    expect(await save(ana, id)).toMatchObject({ created: true, eventId: id });
    expect(await save(ana, id, "REGISTERED")).toMatchObject({ created: false });
    await expect(save(ana, id, "ATTENDED")).rejects.toThrow("ainda não começou");
    await save(ana, id, "ATTENDED", at("2027-01-20T22:30:00Z"));
    expect(await prisma.savedEvent.findFirstOrThrow()).toMatchObject({ status: "ATTENDED", statusChangedAt: at("2027-01-20T22:30:00Z") });
    // Presença registrada: não há mais o que lembrar.
    expect(await prisma.calendarReminder.count({ where: { notifiedAt: null } })).toBe(0);
    expect((await prisma.auditLog.findMany({ where: { action: { in: ["event.save", "event.update"] } }, orderBy: { createdAt: "asc" } })).map((a) => a.action)).toEqual(["event.save", "event.update", "event.update"]);
  });

  it("um evento privado de outro perfil não existe para mais ninguém", async () => {
    const id = await saveEvent("manual", { title: "Reunião da turma" }, { owner: bruno.profileId });
    for (const work of [
      () => save(ana, id),
      () => eventDetail(ana.profileId, id),
      () => setDismissed(ana.profileId, id, true),
      () => setEventNotes(ana.userId, ana.profileId, id, "x", META),
      () => setEventReminders(ana.userId, ana.profileId, id, null, META),
      () => unsaveEvent(ana.userId, ana.profileId, id, META),
      () => calendarFile(ana.profileId, id),
      () => deleteEvent(ana.userId, id, META),
      () => checkNow(ana.userId, id),
      () => confirmEvent(ana.userId, id, META),
    ])
      await expect(work()).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.savedEvent.count()).toBe(0);
  });

  it("as observações e os lembretes são de cada perfil; remover dos salvos leva os dois", async () => {
    const id = await saveEvent("luma", { title: "Encontro de IA" });
    await save(ana, id);
    await save(bruno, id);
    await setEventNotes(ana.userId, ana.profileId, id, "Levar notebook", META);
    expect((await eventDetail(ana.profileId, id)).saved).toMatchObject({ notes: "Levar notebook", defaultReminders: true });
    expect((await eventDetail(bruno.profileId, id)).saved).toMatchObject({ notes: null });
    await unsaveEvent(ana.userId, ana.profileId, id, META);
    expect((await eventDetail(ana.profileId, id)).saved).toBeNull();
    expect(await prisma.calendarReminder.count({ where: { savedEvent: { profileId: ana.profileId } } })).toBe(0);
    expect(await prisma.calendarReminder.count({ where: { savedEvent: { profileId: bruno.profileId } } })).toBeGreaterThan(0);
  });

  it("o link de uma cópia leva ao evento de referência, com as outras fontes e datas", async () => {
    const twin = { title: "Appdevcon", url: "https://appdevcon.nl", start: { date: "2027-03-16" }, city: "Amsterdam", country: "NL", venue: null };
    const root = await saveEvent("confstech", twin);
    const copy = await saveEvent("developers_events", twin);
    const detail = await eventDetail(ana.profileId, copy);
    expect(detail.event.id).toBe(root);
    expect(detail.event.duplicates.map((d) => d.source)).toEqual(["developers_events"]);
    expect((await save(ana, copy)).eventId).toBe(root);
  });
});

describe("registrar por link", () => {
  it("lê os dados da página, salva e diz que o evento é privado", async () => {
    pages.set("https://exemplo.org/ia", eventPage());
    const r = await registerEventLink(ana.userId, ana.profileId, "exemplo.org/ia?utm_source=grupo#inscricao", META);
    expect(r).toMatchObject({ kind: "saved", existing: false, several: 0 });
    const id = (r as { eventId: string }).eventId;
    expect(await event(id)).toMatchObject({ source: "link", ownerProfileId: ana.profileId, title: "Encontro de IA", startsAt: at("2027-01-20T22:00:00Z"), isFree: true, city: "São Paulo", sourceUrl: "https://exemplo.org/ia", nextCheckAt: later(24 * 60) });
    expect((await eventDetail(ana.profileId, id)).saved).toMatchObject({ status: "SAVED" });
    // O mesmo link outra vez não abre a página nem duplica.
    expect(await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/ia", META)).toEqual({ kind: "saved", eventId: id, existing: true, several: 0 });
    expect(visits).toEqual(["https://exemplo.org/ia"]);
    // Outra pessoa registra o mesmo link: cada uma tem o seu.
    const other = await registerEventLink(bruno.userId, bruno.profileId, "https://exemplo.org/ia", META);
    expect(other).toMatchObject({ kind: "saved", existing: false });
    expect(await prisma.event.count()).toBe(2);
  });

  it("um link que já está numa fonte usa o evento dela, sem abrir a página", async () => {
    const id = await saveEvent("luma", { title: "Encontro de IA", url: "https://luma.com/exemplo_ia" });
    await saveEvent("luma", { title: "Outro evento", url: "https://luma.com/exemploXia" });
    await save(ana, id, "REGISTERED");
    expect(await registerEventLink(ana.userId, ana.profileId, "https://luma.com/exemplo_ia?utm_source=x", META)).toMatchObject({ eventId: id, existing: true });
    expect((await eventDetail(ana.profileId, id)).saved).toMatchObject({ status: "REGISTERED" });
    expect(visits).toEqual([]);
  });

  it("página sem data, site fechado e site fora do ar viram formulário; página inexistente é erro", async () => {
    pages.set("https://exemplo.org/sem-data", "<html><head><title>Congresso de Exemplo</title></head></html>");
    pages.set("https://exemplo.org/fora", 503);
    const noDate = await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/sem-data", META);
    expect(noDate).toMatchObject({ kind: "form", values: { title: "Congresso de Exemplo", startDate: "", url: "https://exemplo.org/sem-data" }, message: expect.stringContaining("Complete os dados") });
    expect(await registerEventLink(ana.userId, ana.profileId, "https://www.linkedin.com/events/123", META)).toMatchObject({ kind: "form", message: expect.stringContaining("LinkedIn") });
    expect(await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/fora", META)).toMatchObject({ kind: "form", message: expect.stringMatching(/503.*Preencha/) });
    await expect(registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/nada", META)).rejects.toThrow("não existe mais");
    for (const bad of ["http://127.0.0.1/admin", "ftp://exemplo.org/x", "não é um link"]) await expect(registerEventLink(ana.userId, ana.profileId, bad, META)).rejects.toMatchObject({ field: "url" });
    expect(visits.some((v) => v.includes("linkedin"))).toBe(false);
    expect(await prisma.event.count()).toBe(0);
  });

  it("plataformas cujos termos vedam robôs só são lidas quando a pessoa cola o link", async () => {
    pages.set("https://doity.com.br/congresso-exemplo-2027", fixture("page-doity.html"));
    const r = await registerEventLink(ana.userId, ana.profileId, "https://doity.com.br/congresso-exemplo-2027", META);
    const row = await event((r as { eventId: string }).eventId);
    expect(row).toMatchObject({ title: "Congresso de Exemplo 2027", description: null, nextCheckAt: null });
    visits.length = 0;
    expect(await checkDueLinkEvents({ deadline: Date.now() + 60_000, now: later(48 * 60) })).toEqual({ checked: 0, changed: 0 });
    expect(await checkLinkEvent(row, { automatic: true, now: later(48 * 60) })).toMatchObject({ status: "refused", message: expect.stringContaining("Doity") });
    expect(visits).toEqual([]);
  });

  it("limita os links por hora", async () => {
    await prisma.auditLog.createMany({ data: Array.from({ length: 30 }, () => ({ action: "event.link.register", userId: ana.userId, createdAt: NOW })) });
    await expect(registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/ia", META)).rejects.toThrow("30 links por hora");
  });
});

describe("cadastro, edição e conferência", () => {
  const form = (over: Partial<Record<keyof EventFormValues, unknown>> = {}) => {
    const blank = { title: "Semana acadêmica", url: null, startDate: "2027-03-15", endDate: "2027-03-17", startTime: null, endTime: null, format: "ONSITE", venue: "Câmpus", address: null, place: "Juiz de Fora, MG", free: "yes", price: null, categories: ["UNIVERSITY"], organizer: null, registrationUrl: null, registrationDate: null, audience: null, requirements: null, minAge: null, description: null, status: "SCHEDULED" };
    return eventFormSchema.parse({ ...blank, ...over });
  };
  const formOf = async (id: string, over: Partial<Record<keyof EventFormValues, unknown>> = {}) =>
    form({ ...Object.fromEntries(Object.entries(formFromEvent(await event(id), "America/Sao_Paulo")).map(([k, v]) => [k, v === "" ? null : v])), ...over });

  it("cadastra à mão, edita e exclui; ninguém mais mexe", async () => {
    const id = await createEvent(ana.userId, ana.profileId, form(), { link: null, meta: META });
    expect(await event(id)).toMatchObject({ source: "manual", allDay: true, city: "Juiz de Fora", region: "MG", countryCode: "BR", isFree: true, nextCheckAt: null });
    await updateEvent(ana.userId, id, await formOf(id, { title: "Semana de Computação", startTime: "14:00", endDate: null }), META);
    expect(await event(id)).toMatchObject({ title: "Semana de Computação", allDay: false, startsAt: at("2027-03-15T17:00:00Z"), timeZone: "America/Sao_Paulo" });
    await expect(updateEvent(bruno.userId, id, form(), META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteEvent(bruno.userId, id, META)).rejects.toBeInstanceOf(NotFoundError);
    await deleteEvent(ana.userId, id, META);
    expect([await prisma.event.count(), await prisma.savedEvent.count()]).toEqual([0, 0]);
  });

  it("um evento público não pode ser editado nem excluído", async () => {
    const id = await saveEvent("luma", {});
    await expect(updateEvent(ana.userId, id, form(), META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteEvent(ana.userId, id, META)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("completar um link que a página não informou guarda o endereço e não duplica", async () => {
    const id = await createEvent(ana.userId, ana.profileId, form({ url: "https://exemplo.org/semana" }), { link: "https://exemplo.org/semana?utm_medium=x", meta: META });
    expect(await event(id)).toMatchObject({ source: "link", sourceUrl: "https://exemplo.org/semana" });
    await expect(createEvent(ana.userId, ana.profileId, form(), { link: "https://exemplo.org/semana", meta: META })).rejects.toThrow("já está registrado");
  });

  it("a conferência diária aplica só o que mudou na página e avisa", async () => {
    pages.set("https://exemplo.org/ia", eventPage());
    const { eventId } = (await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/ia", META)) as { eventId: string };
    // A pessoa corrige o nome e o local, que a página não detalha.
    await updateEvent(ana.userId, eventId, await formOf(eventId, { title: "Encontro de IA (com a turma)", venue: "Auditório, sala 3" }), META, later(10));
    expect(await checkDueLinkEvents({ deadline: Date.now() + 60_000, now: later(60) })).toEqual({ checked: 0, changed: 0 });

    pages.set("https://exemplo.org/ia", eventPage({ startDate: "2027-01-21T19:00:00-03:00", endDate: "2027-01-21T22:00:00-03:00" }));
    expect(await checkDueLinkEvents({ deadline: Date.now() + 60_000, now: later(25 * 60) })).toEqual({ checked: 1, changed: 1 });
    expect(await event(eventId)).toMatchObject({ title: "Encontro de IA (com a turma)", venue: "Auditório, sala 3", startsAt: at("2027-01-21T22:00:00Z"), checkError: null, nextCheckAt: later(49 * 60) });
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["Nova data: Encontro de IA (com a turma)"]);
    expect(await checkDueLinkEvents({ deadline: Date.now() + 60_000, now: later(50 * 60) })).toEqual({ checked: 1, changed: 0 });
  });

  it("a página fora do ar não apaga nada; só duas ausências seguidas viram aviso, e ela pode voltar", async () => {
    pages.set("https://exemplo.org/ia", eventPage());
    const { eventId } = (await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/ia", META)) as { eventId: string };
    const check = async (minutes: number) => checkLinkEvent(await event(eventId), { automatic: true, now: later(minutes) });
    pages.set("https://exemplo.org/ia", 500);
    expect(await check(60)).toMatchObject({ status: "error" });
    pages.delete("https://exemplo.org/ia");
    expect(await check(120)).toMatchObject({ status: "gone" });
    expect((await event(eventId)).missingSince).toBeNull();
    await check(180);
    expect((await event(eventId)).missingSince).toEqual(later(180));
    const [notice] = await eventNotices(ana.userId);
    expect(notice!.title).toBe("Página fora do ar: Encontro de IA");
    pages.set("https://exemplo.org/ia", eventPage());
    expect(await check(240)).toMatchObject({ status: "same" });
    expect(await event(eventId)).toMatchObject({ missingSince: null, checkError: null });
    expect(await eventNotices(ana.userId)).toHaveLength(1);
  });

  it("robots.txt que veda a página encerra a conferência automática, com o motivo", async () => {
    pages.set("https://exemplo.org/ia", eventPage());
    const { eventId } = (await registerEventLink(ana.userId, ana.profileId, "https://exemplo.org/ia", META)) as { eventId: string };
    pages.set("https://exemplo.org/robots.txt", "User-agent: *\nDisallow: /");
    await checkDueLinkEvents({ deadline: Date.now() + 60_000, now: later(25 * 60) });
    expect(await event(eventId)).toMatchObject({ nextCheckAt: null, checkError: "O site pede que robôs não leiam esta página." });
    // Pedida pela própria pessoa, a leitura continua valendo.
    setClock(later(26 * 60));
    expect(await checkNow(ana.userId, eventId)).toMatchObject({ status: "same" });
    await expect(checkNow(ana.userId, eventId)).rejects.toThrow("acabou de ser lida");
    await expect(checkNow(bruno.userId, eventId)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("“Conferi os dados” tira o aviso do evento lido por IA", async () => {
    const [ref] = await upsertEvents([makeEvent("web", { title: "Lido por IA" }, { needsCheck: true })], { ownerProfileId: ana.profileId, now: NOW });
    expect((await event(ref!.id)).missing).toContain("check");
    await confirmEvent(ana.userId, ref!.id, META);
    expect((await event(ref!.id)).missing).not.toContain("check");
  });
});

describe("agendas acompanhadas", () => {
  const ICS = "https://calendar.google.com/calendar/ical/comunidade%40exemplo.org/public/basic.ics";

  it("cidade do Luma e grupo do Meetup são públicos: uma leitura serve a todos", async () => {
    const calls = stubSources();
    const luma = await followAgenda(ana.userId, ana.profileId, "luma.com/saopaulo", META);
    expect(luma).toMatchObject({ label: "São Paulo", feedKey: "luma:saopaulo", events: 2 });
    const meetup = await followAgenda(ana.userId, ana.profileId, "https://www.meetup.com/pt-BR/grupo-exemplo/events/", META);
    expect(meetup).toMatchObject({ label: "Grupo de Exemplo SP", feedKey: "meetup:grupo-exemplo", events: 2 });
    await expect(followAgenda(ana.userId, ana.profileId, "https://luma.com/saopaulo", META)).rejects.toThrow("já acompanha");
    const reads = calls.length;
    expect(await followAgenda(bruno.userId, bruno.profileId, "luma.com/saopaulo", META)).toMatchObject({ label: "São Paulo", events: null });
    expect(calls).toHaveLength(reads);
    expect((await listAgendas(ana.profileId)).map((a) => [a.kind, a.label, a.events, a.error])).toEqual([["luma", "São Paulo", 2, null], ["meetup", "Grupo de Exemplo SP", 2, null]]);
    // Deixar de acompanhar uma agenda pública não apaga os eventos dos outros.
    await unfollowAgenda(ana.userId, luma.id, META);
    expect(await prisma.event.count({ where: { feedKey: "luma:saopaulo" } })).toBe(2);
    await expect(unfollowAgenda(ana.userId, (await listAgendas(bruno.profileId))[0]!.id, META)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("um grupo que não existe não vira agenda vazia", async () => {
    stubSources();
    await expect(followAgenda(ana.userId, ana.profileId, "meetup.com/nao-existe", META)).rejects.toThrow("não existe no Meetup");
    expect([await prisma.eventAgenda.count(), await prisma.sourceFeed.count()]).toEqual([0, 0]);
  });

  it("um calendário .ics é privado, com o endereço criptografado; o que foi salvo fica ao sair dele", async () => {
    pages.set(ICS, icsFixture("google-agenda.ics"));
    const agenda = await followAgenda(ana.userId, ana.profileId, "https://calendar.google.com/calendar/embed?src=comunidade%40exemplo.org", META);
    expect(agenda.label).toBe("Agenda da comunidade");
    const events = await prisma.event.findMany({ orderBy: { startsAt: "asc" } });
    expect(agenda.events).toBe(events.length);
    expect(new Set(events.map((e) => e.ownerProfileId))).toEqual(new Set([ana.profileId]));
    const row = await prisma.eventAgenda.findUniqueOrThrow({ where: { id: agenda.id } });
    expect(row).toMatchObject({ urlHint: "calendar.google.com", feedKey: `ics:${agenda.id}` });
    expect(row.urlEnc).not.toContain("comunidade");
    expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain("comunidade");

    // Outro perfil com o mesmo endereço tem a própria cópia.
    await followAgenda(bruno.userId, bruno.profileId, ICS, META);
    expect(await prisma.event.count({ where: { ownerProfileId: bruno.profileId } })).toBe(events.length);

    const conference = events.find((e) => e.title === "Conferência de Exemplo 2027")!;
    await save(ana, conference.id);
    expect(await unfollowAgenda(ana.userId, agenda.id, META)).toEqual({ label: "Agenda da comunidade", kept: 1 });
    expect((await prisma.event.findMany({ where: { ownerProfileId: ana.profileId } })).map((e) => [e.id, e.feedKey])).toEqual([[conference.id, null]]);
    expect(await prisma.event.count({ where: { ownerProfileId: bruno.profileId } })).toBe(events.length);
  });

  it("um endereço que não é calendário não deixa nada para trás", async () => {
    pages.set("https://exemplo.org/agenda", "<html>Entre para ver</html>");
    await expect(followAgenda(ana.userId, ana.profileId, "https://exemplo.org/agenda", META)).rejects.toMatchObject({ field: "address" });
    await expect(followAgenda(ana.userId, ana.profileId, "https://exemplo.org/sumiu.ics", META)).rejects.toThrow("não existe mais");
    await expect(followAgenda(ana.userId, ana.profileId, "http://192.168.0.10/agenda.ics", META)).rejects.toMatchObject({ field: "address" });
    expect([await prisma.eventAgenda.count(), await prisma.sourceFeed.count(), await prisma.event.count()]).toEqual([0, 0, 0]);
  });

  it("“Ler agora” respeita dez minutos e mostra o erro sem perder os eventos", async () => {
    pages.set(ICS, icsFixture("google-agenda.ics"));
    const agenda = await followAgenda(ana.userId, ana.profileId, ICS, META);
    await expect(refreshAgenda(ana.userId, agenda.id, later(5))).rejects.toThrow("dez minutos");
    pages.set(ICS, 500);
    await expect(refreshAgenda(ana.userId, agenda.id, later(11))).rejects.toThrow("500");
    expect((await listAgendas(ana.profileId))[0]).toMatchObject({ error: expect.stringContaining("500"), events: agenda.events });
    pages.set(ICS, icsFixture("google-agenda.ics"));
    expect(await refreshAgenda(ana.userId, agenda.id, later(30))).toEqual({ events: agenda.events });
    await expect(refreshAgenda(bruno.userId, agenda.id, later(60))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("calendário em outros aplicativos", () => {
  const read = (body: string) => parseCalendar(body, { from: at("2026-01-01T00:00:00Z"), until: at("2028-01-01T00:00:00Z") });
  const token = (url: string) => /\/api\/v1\/calendario\/(farol_agenda_[\w-]+)\.ics$/.exec(url)![1]!;

  it("o arquivo traz os eventos salvos e o fim das inscrições, só do perfil", async () => {
    const id = await saveEvent("luma", { title: "Encontro de IA", registrationDeadline: { at: at("2027-01-10T02:59:00Z") } });
    await save(ana, id);
    await save(bruno, await saveEvent("luma", { title: "Evento do Bruno" }));
    const all = read((await calendarFile(ana.profileId, null)).body);
    expect(all.events.map((e) => e.summary).sort()).toEqual(["Encontro de IA", "Fim das inscrições: Encontro de IA"]);
    const one = await calendarFile(bruno.profileId, id);
    expect([one.count, read(one.body).events[0]!.summary]).toEqual([1, "Encontro de IA"]);
  });

  it("o endereço de assinatura vale até ser trocado ou desativado, e o banco não o guarda", async () => {
    await save(ana, await saveEvent("luma", { title: "Encontro de IA" }));
    const first = await createCalendarFeed(ana.userId, ana.profileId, { meta: META });
    expect(first.rotated).toBe(false);
    expect(JSON.stringify(await prisma.calendarFeed.findMany())).not.toContain(token(first.url).slice("farol_agenda_".length));
    const body = await readCalendarFeed(token(first.url));
    expect(body.ok && read(body.body).events.map((e) => e.summary)).toEqual(["Encontro de IA"]);
    expect(await getCalendarFeed(ana.profileId)).toMatchObject({ readCount: 1, lastReadAt: NOW, includeApplications: false });

    const second = await createCalendarFeed(ana.userId, ana.profileId, { meta: META });
    expect(second.rotated).toBe(true);
    expect(await readCalendarFeed(token(first.url))).toMatchObject({ ok: false, status: 404 });
    expect(await revokeCalendarFeed(bruno.userId, ana.profileId, META)).toBe(false);
    expect((await readCalendarFeed(token(second.url))).ok).toBe(true);
    expect(await revokeCalendarFeed(ana.userId, ana.profileId, META)).toBe(true);
    expect(await readCalendarFeed(token(second.url))).toMatchObject({ ok: false, status: 404 });
    for (const bad of ["", "x", "farol_agenda_", `farol_agenda_${"a".repeat(300)}`]) expect(await readCalendarFeed(bad)).toMatchObject({ ok: false, status: 404 });
  });

  it("a rota responde como calendário, sem cache nem indexação, e limita as leituras do dia", async () => {
    await save(ana, await saveEvent("luma", { title: "Encontro de IA" }));
    const { url } = await createCalendarFeed(ana.userId, ana.profileId, { meta: META });
    const get = () => readFeed(new Request(url), { params: Promise.resolve({ file: `${token(url)}.ics` }) });
    const res = await get();
    expect([res.status, res.headers.get("content-type"), res.headers.get("cache-control"), res.headers.get("x-robots-tag")]).toEqual([200, "text/calendar; charset=utf-8", "private, no-store", "noindex, nofollow"]);
    expect(await res.text()).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/);
    await prisma.sourceUsage.updateMany({ where: { scope: { startsWith: "calendar:" } }, data: { requests: 1000 } });
    const limited = await get();
    expect([limited.status, limited.headers.get("retry-after")]).toEqual([429, "21600"]);
    const missing = await readFeed(new Request(url), { params: Promise.resolve({ file: "farol_agenda_outro.ics" }) });
    expect(missing.status).toBe(404);
  });

  it("compromissos das candidaturas entram só se a pessoa pedir", async () => {
    const p = await setupPerson({ email: "candidata@example.com" });
    const { match } = await makeJob(p.profileId, { title: "Pessoa desenvolvedora", company: "Empresa Beta" });
    const { id } = await createApplication(p.userId, p.profileId, match.id, META);
    await changeStage(p.userId, id, "INTERVIEW", META);
    await addReminder(p.userId, id, { kind: "INTERVIEW", title: "Entrevista", dueAt: at("2027-01-15T17:00:00Z"), leadMinutes: 60, place: "https://meet.example.com/x", notes: null } as unknown as Parameters<typeof addReminder>[2], META);
    const { url } = await createCalendarFeed(p.userId, p.profileId, { meta: META });
    const names = async () => {
      const r = await readCalendarFeed(token(url));
      return r.ok ? read(r.body).events.map((e) => e.summary) : [];
    };
    expect(await names()).toEqual([]);
    expect(await setFeedApplications(ana.userId, p.profileId, true, META)).toBe(false);
    expect(await setFeedApplications(p.userId, p.profileId, true, META)).toBe(true);
    expect(await names()).toEqual([expect.stringContaining("Pessoa desenvolvedora")]);
    // O calendário do Farol mostra as duas coisas juntas.
    const page = await calendarPage(p.profileId, "mes", "2027-01-01");
    expect(page.days.find((d) => d.iso === "2027-01-15")!.items).toMatchObject([{ kind: "interview", href: `/candidaturas/${id}`, time: "14:00" }]);
  });
});

describe("calendário e painel", () => {
  it("mês, semana e dia mostram os salvos no dia certo do fuso da pessoa", async () => {
    // 2h de quinta em Londres ainda é quarta à noite em São Paulo.
    const talk = await saveEvent("luma", { title: "Conversa online", city: null, country: null, venue: null, format: "ONLINE", start: { at: at("2027-01-21T02:00:00Z") }, registrationDeadline: { at: at("2027-01-18T20:00:00Z") } });
    const conf = await saveEvent("confstech", { title: "Congresso", start: { date: "2027-01-30" }, end: { date: "2027-02-02" }, timeZone: null });
    await save(ana, talk);
    await save(ana, conf, "REGISTERED");
    const on = async (mode: "mes" | "semana" | "dia", date: string, day: string) => (await calendarPage(ana.profileId, mode, date)).days.find((d) => d.iso === day)?.items.map((i) => `${i.kind} ${i.title}`) ?? null;
    expect(await on("mes", "2027-01-15", "2027-01-20")).toEqual(["event Conversa online"]);
    expect(await on("mes", "2027-01-15", "2027-01-21")).toEqual([]);
    expect(await on("semana", "2027-01-18", "2027-01-18")).toEqual(["deadline Conversa online"]);
    expect(await on("dia", "2027-02-01", "2027-02-01")).toEqual(["event Congresso"]);
    // Quem se inscreveu não vê mais o prazo.
    await save(ana, talk, "REGISTERED");
    expect(await on("semana", "2027-01-18", "2027-01-18")).toEqual([]);
    expect((await calendarPage(bruno.profileId, "mes", "2027-01-15")).hasSaved).toBe(false);
  });

  it("os próximos compromissos deixam de fora o que passou e o que foi cancelado", async () => {
    await save(ana, await saveEvent("luma", { title: "Amanhã", start: { at: at("2026-12-23T22:00:00Z") } }));
    await save(ana, await saveEvent("luma", { title: "Cancelado", start: { at: at("2026-12-24T22:00:00Z") }, status: "CANCELLED" }));
    await save(ana, await saveEvent("luma", { title: "Longe", start: { at: at("2027-04-24T22:00:00Z") } }));
    expect((await upcomingItems(ana.profileId, { now: NOW })).items.map((i) => i.title)).toEqual(["Amanhã"]);
    expect(await eventsOverview(ana.profileId, NOW)).toEqual({ found: 0, unseen: 0, saved: 2, next: { title: "Amanhã", when: expect.stringContaining("19:00") } });
    expect(await eventsOverview(ana.profileId, at("2027-05-30T12:00:00Z"))).toEqual({ found: 0, unseen: 0, saved: 0, next: null });
  });
});
