import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { notifyDueEventReminders, syncProfileReminders } from "@/modules/events/reminders";
import { setEventReminders, setSavedStatus } from "@/modules/events/saved";
import { calendarPrefs, saveCalendarPrefs } from "@/modules/events/settings";
import { markMissing, upsertEvents } from "@/modules/events/store";
import { at, eventNotices, later, makeEvent, NOW, saveEvent, setClock } from "./events-fixture";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";

/** Gravação dos eventos: cópias entre fontes, mudanças, avisos e lembretes de quem salvou. */

beforeEach(async () => {
  setClock();
  await resetDatabase();
});
afterEach(() => {
  vi.useRealTimers();
});

async function person(email = "ana@example.com") {
  const userId = await makeUser(email);
  const { id: profileId } = await makeProfile(userId);
  return { userId, profileId };
}
const save = (p: { userId: string; profileId: string }, eventId: string, status: "SAVED" | "INTERESTED" | "REGISTERED" | "ATTENDED" = "SAVED") => setSavedStatus(p.userId, p.profileId, eventId, status, META, NOW);
const reminders = (profileId: string) => prisma.calendarReminder.findMany({ where: { savedEvent: { profileId } }, orderBy: { remindAt: "asc" } });
const changesOf = async (eventId: string) => (await prisma.eventChange.findMany({ where: { eventId }, orderBy: { detectedAt: "asc" } })).map((c) => c.kind);

describe("gravação", () => {
  it("reler o mesmo evento não conta como mudança; o que mudou é regravado", async () => {
    const base = { externalId: "e1", title: "Congresso de Exemplo" };
    const [first] = await upsertEvents([makeEvent("confstech", base)], { now: NOW });
    expect(first).toMatchObject({ isNew: true, changed: false });
    const stored = await prisma.event.findUniqueOrThrow({ where: { id: first!.id } });

    const [again] = await upsertEvents([makeEvent("confstech", { ...base, url: stored.url })], { now: later(60) });
    expect(again).toMatchObject({ id: first!.id, isNew: false, changed: false });
    const same = await prisma.event.findUniqueOrThrow({ where: { id: first!.id } });
    expect(same.updatedAt).toEqual(stored.updatedAt);
    expect(same.lastSeenAt).toEqual(later(60));

    const [edited] = await upsertEvents([makeEvent("confstech", { ...base, url: stored.url, venue: "Ginásio" })], { now: later(120) });
    expect(edited).toMatchObject({ id: first!.id, changed: true });
    expect(await changesOf(first!.id)).toEqual(["place"]);
    expect(await prisma.event.count()).toBe(1);
  });

  it("a identificação de um evento privado nunca alcança o de outro perfil", async () => {
    const [ana, bruno] = [await person(), await person("bruno@example.com")];
    const id = await saveEvent("link", { externalId: "x", title: "Evento da Ana" }, { owner: ana.profileId });
    await upsertEvents([makeEvent("link", { externalId: "x", title: "Trocado" })], { ownerProfileId: bruno.profileId, now: NOW });
    await upsertEvents([makeEvent("link", { externalId: "x", title: "Trocado" })], { now: NOW });
    expect(await prisma.event.findMany({ select: { id: true, title: true, ownerProfileId: true } })).toEqual([{ id, title: "Evento da Ana", ownerProfileId: ana.profileId }]);
  });
});

describe("o mesmo evento em fontes diferentes", () => {
  const twin = { title: "Appdevcon", url: "https://appdevcon.nl/", start: { date: "2027-03-16" }, city: "Amsterdam", country: "NL", venue: null };

  it("liga as cópias à que foi vista primeiro", async () => {
    const root = await saveEvent("confstech", { ...twin, externalId: "a" });
    const copy = await saveEvent("developers_events", { ...twin, externalId: "b", title: "AppDevCon 2027", url: "https://www.appdevcon.nl" });
    const other = await saveEvent("developers_events", { ...twin, externalId: "c", title: "Outro no mesmo dia", url: "https://exemplo.org/outro" });
    const rows = new Map((await prisma.event.findMany()).map((e) => [e.id, e.canonicalId]));
    expect([rows.get(root), rows.get(copy), rows.get(other)]).toEqual([null, root, null]);
  });

  it("uma cidade diferente no mesmo site e dia é outro evento", async () => {
    await saveEvent("confstech", { ...twin, externalId: "a", title: "Global Day" });
    await saveEvent("confstech", { ...twin, externalId: "b", title: "Global Day", city: "Lisbon", country: "PT" });
    expect(await prisma.event.count({ where: { canonicalId: null } })).toBe(2);
  });

  it("quando a fonte da referência deixa de mostrar o evento, a outra cópia assume com tudo o que a pessoa registrou", async () => {
    const ana = await person();
    const root = await saveEvent("confstech", { ...twin, externalId: "a" }, { feedKey: "confstech" });
    const copy = await saveEvent("developers_events", { ...twin, externalId: "b" }, { feedKey: "developers_events" });
    await save(ana, copy, "REGISTERED");
    expect(await prisma.savedEvent.findFirstOrThrow()).toMatchObject({ eventId: root, status: "REGISTERED" });

    expect(await markMissing("confstech", { seen: [] }, later(60))).toBe(1);
    expect(await prisma.event.findUniqueOrThrow({ where: { id: copy } })).toMatchObject({ canonicalId: null });
    expect(await prisma.event.findUniqueOrThrow({ where: { id: root } })).toMatchObject({ canonicalId: copy });
    expect(await prisma.savedEvent.findMany({ select: { eventId: true, status: true } })).toEqual([{ eventId: copy, status: "REGISTERED" }]);
    expect((await reminders(ana.profileId)).length).toBeGreaterThan(0);
    // O evento continua anunciado: não há o que avisar.
    expect(await eventNotices(ana.userId)).toEqual([]);
  });

  it("dois eventos salvos que se revelam o mesmo viram um, com o registro mais adiantado e as duas observações", async () => {
    const ana = await person();
    const a = await saveEvent("confstech", { ...twin, externalId: "a", url: "https://exemplo.org/a" });
    const b = await saveEvent("developers_events", { ...twin, externalId: "b", title: "Conferência de aplicativos", url: "https://exemplo.org/b" });
    await save(ana, a);
    await save(ana, b, "REGISTERED");
    await prisma.savedEvent.updateMany({ where: { eventId: a }, data: { notes: "Ver passagem" } });
    await prisma.savedEvent.updateMany({ where: { eventId: b }, data: { notes: "Ingresso pago" } });
    // A segunda fonte corrige o endereço, e fica claro que é o mesmo.
    await upsertEvents([makeEvent("developers_events", { ...twin, externalId: "b", title: "Conferência de aplicativos", url: "https://exemplo.org/a" })], { now: later(60) });
    expect(await prisma.savedEvent.findMany({ select: { eventId: true, status: true, notes: true } })).toEqual([{ eventId: a, status: "REGISTERED", notes: "Ver passagem\n\nIngresso pago" }]);
  });
});

describe("mudanças avisadas a quem salvou", () => {
  const meeting = { externalId: "e1", title: "Encontro de IA", url: "https://exemplo.org/ia" };
  const reread = (over: Parameters<typeof makeEvent>[1], minutes = 60) => upsertEvents([makeEvent("luma", { ...meeting, ...over })], { now: later(minutes) });

  it("horário, local e cancelamento viram aviso e refazem os lembretes", async () => {
    const [ana, bruno] = [await person(), await person("bruno@example.com")];
    const id = await saveEvent("luma", meeting);
    await save(ana, id);
    expect((await reminders(ana.profileId)).map((r) => `${r.kind}:${r.lead} ${r.remindAt.toISOString()}`)).toEqual([
      "DAYS:7 2027-01-13T12:00:00.000Z",
      "DAYS:3 2027-01-17T12:00:00.000Z",
      "DAYS:1 2027-01-19T12:00:00.000Z",
      "DAYS:0 2027-01-20T12:00:00.000Z",
    ]);

    await reread({ start: { at: at("2027-01-27T23:00:00Z") }, venue: "Ginásio" });
    const [moved] = await eventNotices(ana.userId);
    expect(moved).toMatchObject({ title: "Nova data: Encontro de IA", link: `/eventos/${id}`, profileId: ana.profileId });
    expect(moved!.body).toBe("Nova data: qua, 27 de jan de 2027, 20:00 (antes: qua, 20 de jan de 2027, 19:00). Novo local: Ginásio, São Paulo, SP (antes: Auditório, São Paulo, SP).");
    expect((await reminders(ana.profileId))[0]!.remindAt).toEqual(at("2027-01-20T12:00:00Z"));

    await reread({ start: { at: at("2027-01-27T23:00:00Z") }, venue: "Ginásio", status: "CANCELLED" }, 120);
    expect((await eventNotices(ana.userId))[0]).toMatchObject({ title: "Cancelado: Encontro de IA", body: "Luma: o evento foi cancelado." });
    expect(await reminders(ana.profileId)).toEqual([]);
    expect(await changesOf(id)).toEqual(["date", "place", "cancelled"]);
    // Quem não salvou não recebe nada.
    expect(await eventNotices(bruno.userId)).toEqual([]);
  });

  it("respeita quem desligou os avisos de mudança e quem já participou", async () => {
    const [ana, bruno] = [await person(), await person("bruno@example.com")];
    const id = await saveEvent("luma", { ...meeting, start: { at: at("2026-12-22T14:00:00Z") }, end: { at: at("2026-12-22T20:00:00Z") } });
    await save(ana, id);
    await save(bruno, id, "ATTENDED");
    await saveCalendarPrefs(ana.profileId, { ...(await calendarPrefs(ana.profileId)), notifyChanges: false });
    await reread({ start: { at: at("2026-12-22T14:00:00Z") }, end: { at: at("2026-12-22T20:00:00Z") }, venue: "Ginásio" });
    expect(await changesOf(id)).toEqual(["place"]);
    expect([await eventNotices(ana.userId), await eventNotices(bruno.userId)]).toEqual([[], []]);
  });

  it("o mesmo cancelamento lido em duas fontes avisa uma vez", async () => {
    const ana = await person();
    const twin = { title: "Appdevcon", url: "https://appdevcon.nl", start: { date: "2027-03-16" }, city: "Amsterdam", country: "NL", venue: null };
    const root = await saveEvent("confstech", { ...twin, externalId: "a" });
    await saveEvent("developers_events", { ...twin, externalId: "b" });
    await save(ana, root);
    await upsertEvents([makeEvent("developers_events", { ...twin, externalId: "b", status: "CANCELLED" })], { now: later(60) });
    await upsertEvents([makeEvent("confstech", { ...twin, externalId: "a", status: "CANCELLED" })], { now: later(120) });
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["Cancelado: Appdevcon"]);
  });

  it("sair da lista avisa sem chamar de cancelamento; voltar não gera outro aviso", async () => {
    const ana = await person();
    const id = await saveEvent("luma", meeting, { feedKey: "luma:saopaulo" });
    await save(ana, id);
    expect(await markMissing("luma:saopaulo", { seen: [] }, later(60))).toBe(1);
    const [gone] = await eventNotices(ana.userId);
    expect(gone!.title).toBe("Saiu da lista da fonte: Encontro de IA");
    expect(gone!.body).toContain("Isso não quer dizer que foi cancelado");
    await upsertEvents([makeEvent("luma", meeting, { feedKey: "luma:saopaulo" })], { now: later(120) });
    expect(await prisma.event.findUniqueOrThrow({ where: { id } })).toMatchObject({ missingSince: null });
    expect(await eventNotices(ana.userId)).toHaveLength(1);
    expect(await changesOf(id)).toEqual(["missing", "back"]);
  });

  it("uma lista que encolhe de repente é tratada como defeito da fonte", async () => {
    await upsertEvents(Array.from({ length: 12 }, (_, i) => makeEvent("confstech", { externalId: `m${i}` }, { feedKey: "confstech" })), { now: NOW });
    expect(await markMissing("confstech", { seen: ["m0"] }, later(60))).toBe(0);
    expect(await prisma.event.count({ where: { missingSince: { not: null } } })).toBe(0);
    expect(await markMissing("confstech", { seen: Array.from({ length: 9 }, (_, i) => `m${i}`) }, later(60))).toBe(3);
  });

  it("a correção feita pela própria pessoa refaz os lembretes, mas não vira aviso", async () => {
    const ana = await person();
    const event = makeEvent("manual", { externalId: "meu" });
    const [ref] = await upsertEvents([event], { ownerProfileId: ana.profileId, byOwner: true, now: NOW });
    await save(ana, ref!.id);
    await upsertEvents([makeEvent("manual", { externalId: "meu", start: { at: at("2027-02-20T22:00:00Z") } })], { ownerProfileId: ana.profileId, byOwner: true, now: later(60) });
    expect((await reminders(ana.profileId))[0]!.remindAt).toEqual(at("2027-02-13T12:00:00Z"));
    expect([await changesOf(ref!.id), await eventNotices(ana.userId)]).toEqual([[], []]);
  });
});

describe("lembretes", () => {
  it("avisa uma vez, na hora marcada, com os dados do momento", async () => {
    const ana = await person();
    const id = await saveEvent("luma", { title: "Encontro de IA" });
    await save(ana, id);
    expect(await notifyDueEventReminders(at("2027-01-13T11:00:00Z"))).toBe(0);
    // A rodada das 8h50 já entrega o das 9h: a seguinte só passaria às 9h20.
    const early = at("2027-01-13T11:50:00Z");
    expect(await notifyDueEventReminders(early)).toBe(1);
    expect(await notifyDueEventReminders(early)).toBe(0);
    expect(await eventNotices(ana.userId)).toEqual([{ title: "Em 7 dias: Encontro de IA", body: "qua, 20 de jan, 19:00, Auditório, São Paulo.", link: `/eventos/${id}`, profileId: ana.profileId }]);
  });

  it("lembretes atrasados do mesmo evento viram um aviso só", async () => {
    const ana = await person();
    await save(ana, await saveEvent("luma", { title: "Encontro de IA" }));
    // O agendador ficou parado de 13 a 18 de janeiro: venceram os de 7 e de 3 dias.
    expect(await notifyDueEventReminders(at("2027-01-18T12:00:00Z"))).toBe(1);
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["Em 2 dias: Encontro de IA"]);
    expect(await prisma.calendarReminder.count({ where: { notifiedAt: null } })).toBe(2);
  });

  it("um lembrete já enviado não se repete quando o evento é relido ou a preferência muda", async () => {
    const ana = await person();
    const id = await saveEvent("luma", { title: "Encontro de IA" });
    await save(ana, id);
    await notifyDueEventReminders(at("2027-01-13T12:00:00Z"));
    await save(ana, id, "INTERESTED");
    expect(await notifyDueEventReminders(at("2027-01-13T12:00:00Z"))).toBe(0);
  });

  it("o fim das inscrições avisa só quem ainda não se inscreveu", async () => {
    const [ana, bruno] = [await person(), await person("bruno@example.com")];
    const id = await saveEvent("luma", { title: "Encontro de IA", registrationDeadline: { at: at("2027-01-06T02:59:00Z") } });
    await save(ana, id);
    await save(bruno, id, "REGISTERED");
    await notifyDueEventReminders(at("2027-01-04T12:00:00Z"));
    expect((await eventNotices(ana.userId)).map((n) => n.title)).toEqual(["Inscrições até amanhã: Encontro de IA"]);
    expect(await eventNotices(bruno.userId)).toEqual([]);
  });

  it("o lembrete do fim das inscrições acompanha o prazo que o site muda, sem virar aviso de mudança", async () => {
    const ana = await person();
    const until = (date: string) => ({ externalId: "a", title: "Encontro de IA", registrationDeadline: { date } });
    const id = await saveEvent("luma", until("2027-01-05"));
    await save(ana, id);
    const planned = async () => (await prisma.calendarReminder.findMany({ where: { savedEvent: { eventId: id }, kind: "DEADLINE" }, orderBy: { remindAt: "asc" } })).map((r) => r.remindAt.toISOString().slice(0, 10));
    const before = await planned();
    await saveEvent("luma", until("2027-01-08"), { now: later(60) });
    expect([before, await planned()]).toEqual([["2027-01-02", "2027-01-04"], ["2027-01-05", "2027-01-07"]]);
    expect(await eventNotices(ana.userId)).toEqual([]);
  });

  it("lembretes escolhidos para um evento acompanham a data nova; os padrões seguem as preferências do perfil", async () => {
    const ana = await person();
    const [a, b] = [await saveEvent("luma", { externalId: "a", title: "A", url: "https://exemplo.org/a" }), await saveEvent("luma", { externalId: "b", title: "B", url: "https://exemplo.org/b", start: { at: at("2027-01-21T22:00:00Z") } })];
    await save(ana, a);
    await save(ana, b);
    await setEventReminders(ana.userId, ana.profileId, a, [{ kind: "MINUTES", lead: 60 }, { kind: "DATE", lead: null, at: at("2027-01-02T15:00:00Z") }], META, NOW);
    await upsertEvents([makeEvent("luma", { externalId: "a", title: "A", url: "https://exemplo.org/a", start: { at: at("2027-01-22T22:00:00Z") } })], { now: later(60) });
    const of = async (eventId: string) =>
      (await prisma.calendarReminder.findMany({ where: { savedEvent: { eventId } }, orderBy: { remindAt: "asc" } })).map((r) => r.remindAt.toISOString());
    expect(await of(a)).toEqual(["2027-01-02T15:00:00.000Z", "2027-01-22T21:00:00.000Z"]);

    await saveCalendarPrefs(ana.profileId, { leadDays: [1], deadlineLeadDays: [], remindAtMinutes: 18 * 60, notifyChanges: true, timeZone: "America/Manaus" });
    await syncProfileReminders(ana.profileId, NOW);
    expect(await of(b)).toEqual(["2027-01-20T22:00:00.000Z"]);
    expect(await of(a)).toHaveLength(2);

    await setEventReminders(ana.userId, ana.profileId, a, null, META, NOW);
    expect(await of(a)).toEqual(["2027-01-21T22:00:00.000Z"]);
  });
});
