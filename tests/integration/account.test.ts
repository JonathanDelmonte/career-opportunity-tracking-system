import { access } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { deleteAccount } from "@/modules/account/service";
import { loginUser } from "@/modules/auth/service";
import { storeDocument } from "@/modules/documents/service";
import { followAgenda } from "@/modules/events/agendas";
import { setEventNotes, setSavedStatus } from "@/modules/events/saved";
import { createCalendarFeed } from "@/modules/events/subscription";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { icsFixture, saveEvent } from "./events-fixture";
import { pages, resetPages } from "./fake-web";
import { META, PASSWORD, exportedAccount, makeProfile, makeUser, personalInput, resetDatabase, storedFilePath } from "./helpers";

vi.mock("@/lib/safe-fetch", async (importOriginal) => (await import("./fake-web")).fakeSafeFetch(await importOriginal()));

beforeEach(async () => {
  resetPages();
  await resetDatabase();
});

const ICS = "https://exemplo.org/agenda-secreta.ics?chave=abc123";

/** Um perfil com evento salvo, evento privado, agenda .ics e assinatura do calendário. */
async function withEvents(userId: string, profileId: string) {
  // Datas relativas a hoje: estes testes usam o relógio de verdade.
  const soon = { at: new Date(Date.now() + 10 * 86_400_000) };
  const now = new Date();
  const eventId = await saveEvent("luma", { title: "Encontro público", start: soon }, { now });
  await setSavedStatus(userId, profileId, eventId, "INTERESTED", META);
  await setEventNotes(userId, profileId, eventId, "Levar notebook", META);
  await saveEvent("manual", { title: "Reunião da turma", url: null, start: soon }, { owner: profileId, now });
  pages.set(ICS, icsFixture("google-agenda.ics"));
  const agenda = await followAgenda(userId, profileId, ICS, META);
  const { url } = await createCalendarFeed(userId, profileId, { meta: META });
  return { eventId, agenda, token: /farol_agenda_([\w-]+)/.exec(url)![1]! };
}

const PDF = Buffer.from("%PDF-1.4\n% arquivo de teste\n%%EOF\n", "latin1");

describe("exportação de dados (LGPD)", () => {
  it("entrega os dados do titular já legíveis, sem senha nem segredos", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    await updatePersonal(ana, profile.id, personalInput(), META);

    const data = await exportedAccount(ana);
    expect(data.format).toBe("farol-export/1");
    expect(data.account.email).toBe("ana@example.com");
    expect(data.profiles).toHaveLength(1);
    const [exported] = data.profiles;
    expect(exported?.personal).toMatchObject({ fullName: "Ana Beatriz Teste", phone: "(31) 98888-7777" });
    expect(exported?.resumes).toHaveLength(1);

    const json = JSON.stringify(data);
    for (const forbidden of ["passwordHash", "$argon2id$", "phoneEnc", "contactEmailEnc", "totpSecretEnc", "totpRecoveryCodes"]) {
      expect(json).not.toContain(forbidden);
    }
    expect(await prisma.auditLog.count({ where: { userId: ana, action: "account.export" } })).toBe(1);
  });
});

describe("eventos na conta (LGPD)", () => {
  it("a exportação traz salvos, privados e agendas, sem os endereços que dão acesso ao calendário", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const { token } = await withEvents(ana, profile.id);
    const [exported] = (await exportedAccount(ana)).profiles;
    expect(exported?.savedEvents).toMatchObject([{ status: "INTERESTED", notes: "Levar notebook", event: { title: "Encontro público", source: "luma" } }]);
    expect(exported?.savedEvents[0]?.reminders.length).toBeGreaterThan(0);
    expect(exported?.privateEvents.map((e: { title: string }) => e.title)).toContain("Reunião da turma");
    expect(exported?.eventAgendas).toMatchObject([{ kind: "ics", label: "Agenda da comunidade", urlHint: "exemplo.org" }]);
    expect(exported?.calendarFeed).toMatchObject({ includeApplications: false });
    const json = JSON.stringify(exported);
    for (const secret of ["urlEnc", "tokenHash", "chave=abc123", "agenda-secreta", token]) expect(json).not.toContain(secret);
  });

  it("a exclusão leva tudo o que é da pessoa e deixa os eventos públicos", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const { eventId } = await withEvents(ana, profile.id);
    expect(await deleteAccount(ana, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect((await prisma.event.findMany({ select: { id: true } })).map((e) => e.id)).toEqual([eventId]);
    expect(await Promise.all([prisma.savedEvent.count(), prisma.calendarReminder.count(), prisma.eventAgenda.count(), prisma.calendarFeed.count(), prisma.sourceFeed.count(), prisma.eventMatch.count()])).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("exclusão da conta (LGPD)", () => {
  it("exige senha e confirmação, apaga tudo da conta e deixa só um registro anônimo", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    expect((await loginUser({ email: "ana@example.com", password: PASSWORD }, META)).ok).toBe(true);

    expect(await deleteAccount(ana, "senha errada aqui", "EXCLUIR", META)).toMatchObject({ ok: false, field: "password" });
    expect(await deleteAccount(ana, PASSWORD, "apagar", META)).toMatchObject({ ok: false, field: "confirmation" });
    expect(await prisma.user.count()).toBe(2);

    expect(await deleteAccount(ana, PASSWORD, "excluir", META)).toEqual({ ok: true });

    expect(await prisma.user.findUnique({ where: { id: ana } })).toBeNull();
    expect(await prisma.profile.count()).toBe(0);
    expect(await prisma.resume.count()).toBe(0);
    expect(await prisma.personalInformation.count()).toBe(0);
    expect(await prisma.document.count()).toBe(0);
    expect(await prisma.session.count({ where: { userId: ana } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: ana } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { userId: ana } })).toBe(0);
    await expect(access(storedFilePath(doc.storageKey))).rejects.toThrow();

    const record = await prisma.auditLog.findFirstOrThrow({ where: { action: "account.delete" } });
    expect(record).toMatchObject({ userId: null, profileId: null, ipAddress: null, userAgent: null });

    // A outra conta continua intacta.
    expect(await prisma.user.findUnique({ where: { id: bruno } })).not.toBeNull();
  });
});
