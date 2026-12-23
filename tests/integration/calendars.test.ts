import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as volta } from "@/app/api/v1/integracoes/[provedor]/retorno/route";
import { prisma } from "@/lib/db";
import { deleteAccount, exportAccountData } from "@/modules/account/service";
import { addReminder, setReminderDone } from "@/modules/applications/reminders";
import { acceptPrivacyPolicy } from "@/modules/auth/consent";
import { grantCalendarConsent, hasCalendarConsent } from "@/modules/calendars/consent";
import { calendarStatuses, calendarView, disconnectCalendar, recreateCalendar, setCalendarOptions, syncNow, type CalendarOptions } from "@/modules/calendars/service";
import { syncCalendar, syncDueCalendars } from "@/modules/calendars/sync";
import { setEventReminders, setSavedStatus, unsaveEvent } from "@/modules/events/saved";
import { saveOAuthApp, removeOAuthApp } from "@/modules/oauth/apps";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { beginAuthorization } from "@/modules/oauth/flow";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { accountsFetch, fakeGoogleAccount, fakeMicrosoftAccount, GOOGLE_APP, MICROSOFT_APP, type FakeAccount } from "../fake-calendars";
import { makeJob, setupPerson } from "./applications-fixture";
import { at, NOW, saveEvent, setClock } from "./events-fixture";
import { META, PASSWORD, makeProfile, makeUser, resetDatabase } from "./helpers";
import { createApplication } from "@/modules/applications/service";

/** Gravação no Google Agenda e no Outlook, com contas de mentira. */

const jar = vi.hoisted(() => new Map<string, string>());
const later = vi.hoisted(() => [] as (() => Promise<void>)[]);
const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => void (value ? jar.set(name, value) : jar.delete(name)) }),
  headers: async () => new Headers(),
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => Promise<void>) => void later.push(work) }));
vi.mock("@/modules/auth/dal", () => ({ getAuthenticatedUser: async () => (session.userId ? { id: session.userId } : null) }));

/** Executa o que ficou para depois da resposta. */
const flush = async () => {
  while (later.length) await later.shift()!();
};

const HOUR = 3_600_000;
/** O relógio dos testes fica parado; uma mudança precisa acontecer depois da anterior. */
const wait = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
const DEFAULT: CalendarOptions = { includeApplications: false, reminders: true };
let google: FakeAccount;
let microsoft: FakeAccount;
let userId: string;
let profileId: string;

const app = (provider: OAuthProvider) => (provider === "google" ? GOOGLE_APP : MICROSOFT_APP);
const account = (provider: OAuthProvider) => (provider === "google" ? google : microsoft);
const sync = (provider: OAuthProvider = "google") => prisma.calendarSync.findFirstOrThrow({ where: { grant: { profileId, provider } }, include: { grant: true, entries: true } });
const run = async (provider: OAuthProvider = "google", check = false) => syncCalendar((await sync(provider)).grantId, { deadline: Date.now() + 60_000, check });
const save = (eventId: string, status: "SAVED" | "REGISTERED" = "SAVED") => setSavedStatus(userId, profileId, eventId, status, META);
const notices = () => prisma.notification.findMany({ where: { kind: "connection" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, link: true, profileId: true } });
const titles = (a: FakeAccount) => a.live().map((b) => b.summary ?? b.subject);

const callback = async (provider: string, query: string | URLSearchParams) => {
  const res = await volta(new NextRequest(`http://localhost:3000/api/v1/integracoes/${provider}/retorno?${query}`), { params: Promise.resolve({ provedor: provider }) });
  const to = res.headers.get("location");
  return { status: res.status, to: to && new URL(to).pathname + new URL(to).search };
};

/** Faz o caminho da pessoa: cadastra o aplicativo, autoriza e volta da página de login. Ainda não grava. */
async function connect(provider: OAuthProvider = "google", options: CalendarOptions = DEFAULT, who = profileId) {
  await saveOAuthApp(userId, who, provider, app(provider), META);
  await grantCalendarConsent(userId, who, provider, META);
  const url = await beginAuthorization(userId, { profileId: who, provider, purpose: "calendar", options });
  return callback(provider, account(provider).signIn(url).searchParams);
}

beforeEach(async () => {
  setClock();
  await resetDatabase();
  jar.clear();
  later.length = 0;
  google = fakeGoogleAccount();
  microsoft = fakeMicrosoftAccount();
  vi.stubGlobal("fetch", accountsFetch({ google, microsoft }));
  userId = await makeUser("ana@example.com");
  await acceptPrivacyPolicy(userId, META);
  session.userId = userId;
  profileId = (await makeProfile(userId, { label: "Ana" })).id;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("conectar", () => {
  it("leva à página de login com o mínimo de permissão, volta e grava os eventos por vir num calendário próprio", async () => {
    await save(await saveEvent("luma", { title: "Encontro de Python" }));
    const past = await saveEvent("luma", { title: "Já passou", start: { at: at("2026-12-01T22:00:00Z") } }, { now: at("2026-11-20T12:00:00Z") });
    await save(past);
    expect(await connect()).toEqual({ status: 303, to: "/configuracoes/integracoes/agenda/google?volta=conectada" });
    expect(google.calendars.size).toBe(0);
    await flush();

    expect(google.only).toMatchObject({ name: "Farol: Ana", timeZone: "America/Sao_Paulo" });
    expect(titles(google)).toEqual(["Encontro de Python"]);
    expect(google.live()[0]).toMatchObject({ start: { dateTime: "2027-01-20T22:00:00Z" }, location: expect.stringContaining("São Paulo") });
    expect(google.live()[0]!.reminders).toMatchObject({ useDefault: false, overrides: expect.arrayContaining([{ method: "popup", minutes: expect.any(Number) }]) });
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "ok", working: false, written: 1, refused: 0, removed: 0, lastSyncAt: NOW });
    expect(await calendarStatuses(profileId)).toEqual({ google: "ok" });
  });

  it("o pedido leva PKCE, o endereço de retorno e a permissão que só alcança os calendários do aplicativo", async () => {
    await saveOAuthApp(userId, profileId, "google", GOOGLE_APP, META);
    const p = new URL(await beginAuthorization(userId, { profileId, provider: "google", purpose: "calendar", options: DEFAULT })).searchParams;
    expect(Object.fromEntries(p)).toMatchObject({ client_id: GOOGLE_APP.clientId, scope: "https://www.googleapis.com/auth/calendar.app.created", redirect_uri: expect.stringMatching(/\/api\/v1\/integracoes\/google\/retorno$/), access_type: "offline", prompt: "consent", code_challenge_method: "S256" });
    // O que liga a volta à ida fica no navegador, ilegível.
    expect([...jar.values()].join()).not.toContain(p.get("state")!);
  });

  it("guarda a chave secreta e os tokens criptografados", async () => {
    await connect();
    const [saved, { grant }] = [await prisma.oAuthApp.findFirstOrThrow(), await sync()];
    expect(saved.secretEnc).toMatch(/^v1\./);
    expect(grant.refreshTokenEnc).toMatch(/^v1\./);
    const everything = JSON.stringify([saved, grant, await prisma.auditLog.findMany()]);
    for (const secret of [GOOGLE_APP.clientSecret, ...google.refresh, ...google.access]) expect(everything).not.toContain(secret);
  });

  it("cada volta vale uma vez só, para a mesma conta do Farol, o mesmo serviço e por dez minutos", async () => {
    await saveOAuthApp(userId, profileId, "google", GOOGLE_APP, META);
    await grantCalendarConsent(userId, profileId, "google", META);
    const begin = () => beginAuthorization(userId, { profileId, provider: "google", purpose: "calendar", options: DEFAULT });
    const lost = "/configuracoes/integracoes/agenda/google?volta=vencida";

    const first = google.signIn(await begin()).searchParams;
    const cookie = [...jar][0]!;
    expect((await callback("google", first)).to).toMatch(/conectada$/);
    expect((await callback("google", first)).to).toBe(lost);
    // Repetir o cookie não adianta: o código já foi usado.
    jar.set(...cookie);
    expect((await callback("google", first)).to).toBe(lost);

    const forged = google.signIn(await begin()).searchParams;
    forged.set("state", "outro-valor");
    expect((await callback("google", forged)).to).toBe(lost);

    const slow = google.signIn(await begin()).searchParams;
    vi.setSystemTime(new Date(NOW.getTime() + 11 * 60_000));
    expect((await callback("google", slow)).to).toBe(lost);

    const swapped = google.signIn(await begin()).searchParams;
    expect((await callback("microsoft", swapped)).to).toBe("/configuracoes/integracoes/agenda/microsoft?volta=vencida");

    const stolen = google.signIn(await begin()).searchParams;
    session.userId = await makeUser("outra@example.com");
    await acceptPrivacyPolicy(session.userId, META);
    expect((await callback("google", stolen)).to).toBe(lost);
  });

  it("explica por que não conectou", async () => {
    await saveOAuthApp(userId, profileId, "google", GOOGLE_APP, META);
    await grantCalendarConsent(userId, profileId, "google", META);
    const begin = () => beginAuthorization(userId, { profileId, provider: "google", purpose: "calendar", options: DEFAULT });
    const state = (url: string) => new URL(url).searchParams.get("state")!;
    const code = async (query: string | URLSearchParams) => (await callback("google", query)).to!.split("volta=")[1];

    expect(await code(`error=access_denied&state=${state(await begin())}`)).toBe("negada");
    expect(await code(`error=server_error&state=${state(await begin())}`)).toBe("recusada");
    google.grants = "openid";
    expect(await code(google.signIn(await begin()).searchParams)).toBe("permissao");
    google.grants = null;
    const signed = google.signIn(await begin()).searchParams;
    await saveOAuthApp(userId, profileId, "google", { ...GOOGLE_APP, clientSecret: "GOCSPX-chaveTrocada0000" }, META);
    expect(await code(signed)).toBe("aplicativo");
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("fetch failed")));
    expect(await code(google.signIn(await begin()).searchParams)).toBe("falhou");
    expect(await prisma.oAuthGrant.count()).toBe(0);
  });

  it("sem sessão, pede para entrar; sem o consentimento, não conecta", async () => {
    await saveOAuthApp(userId, profileId, "google", GOOGLE_APP, META);
    const back = google.signIn(await beginAuthorization(userId, { profileId, provider: "google", purpose: "calendar", options: DEFAULT })).searchParams;
    expect((await callback("google", back)).to).toMatch(/volta=vencida$/);
    session.userId = null;
    expect((await callback("google", back)).to).toBe("/entrar?next=%2Fconfiguracoes%2Fintegracoes%2Fagenda%2Fgoogle");
    expect((await callback("apple", back)).status).toBe(404);
    expect(await prisma.oAuthGrant.count()).toBe(0);
  });

  it("sem aplicativo cadastrado nem o da instalação, diz o que falta", async () => {
    await expect(beginAuthorization(userId, { profileId, provider: "google", purpose: "calendar", options: DEFAULT })).rejects.toThrow("cadastre um aplicativo no Google");
  });
});

describe("acompanhar as mudanças", () => {
  let eventId: string;
  beforeEach(async () => {
    eventId = await saveEvent("luma", { title: "Encontro de Python" });
    await save(eventId);
    await connect();
    await flush();
    google.calls.length = 0;
  });

  it("sem mudança, não chama o Google", async () => {
    expect(await run()).toMatchObject({ status: "ok", written: 0 });
    expect(google.calls).toEqual([]);
  });

  it("o que muda aqui muda lá logo depois, sem perder os ajustes da pessoa", async () => {
    const [mine] = google.only.events.values();
    Object.assign(mine!.body, { colorId: "7", attendees: [{ email: "colega@example.com" }] });
    await save(eventId, "REGISTERED");
    await flush();
    expect(google.live()).toHaveLength(1);
    expect(google.live()[0]).toMatchObject({ transparency: "opaque", colorId: "7", attendees: [{ email: "colega@example.com" }], description: expect.stringContaining("Situação: ") });
    expect(google.count("PUT", /events/)).toBe(1);

    await setEventReminders(userId, profileId, eventId, [], META);
    await flush();
    expect(google.live()[0]).toMatchObject({ reminders: { overrides: [] }, colorId: "7" });
  });

  it("remover dos salvos apaga lá; salvar de novo recria", async () => {
    await unsaveEvent(userId, profileId, eventId, META);
    await flush();
    expect(google.live()).toEqual([]);
    await save(eventId);
    await flush();
    expect(titles(google)).toEqual(["Encontro de Python"]);
  });

  it("o que a pessoa apagou por lá não volta, nem quando o evento muda", async () => {
    [...google.only.events.values()][0]!.deleted = true;
    await save(eventId, "REGISTERED");
    await flush();
    expect(google.live()).toEqual([]);
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "ok", written: 0, removed: 1 });
    google.calls.length = 0;
    await save(eventId, "SAVED");
    await flush();
    expect(google.calls).toEqual([]);
  });

  it("evento que passou fica no calendário como história, e sai se for removido dos salvos", async () => {
    vi.setSystemTime(at("2027-06-01T12:00:00Z"));
    await save(await saveEvent("luma", { title: "Outro", start: { at: at("2027-06-20T22:00:00Z") } }, { now: at("2027-06-01T12:00:00Z") }));
    await flush();
    expect(titles(google)).toEqual(["Encontro de Python", "Outro"]);
    await unsaveEvent(userId, profileId, eventId, META);
    await flush();
    expect(titles(google)).toEqual(["Outro"]);
  });

  it("a rodada do agendador leva o que mudou na fonte e respeita o intervalo", async () => {
    wait(60_000);
    await prisma.event.update({ where: { id: eventId }, data: { venue: "Sala nova" } });
    expect(await syncDueCalendars({ deadline: Date.now() + 60_000 })).toEqual({ synced: 0, written: 0, failed: 0 });
    wait(HOUR);
    expect(await syncDueCalendars({ deadline: Date.now() + 60_000 })).toEqual({ synced: 1, written: 1, failed: 0 });
    expect(google.live()[0]!.location).toContain("Sala nova");
  });

  it("os eventos de outro perfil não se misturam", async () => {
    const other = (await makeProfile(userId, { label: "Caio" })).id;
    await setSavedStatus(userId, other, await saveEvent("luma", { title: "Do outro perfil" }), "SAVED", META);
    await flush();
    await run("google", true);
    expect(titles(google)).toEqual(["Encontro de Python"]);
  });
});

describe("candidaturas", () => {
  it("entrevistas só vão com a opção ligada, e saem quando ela é desligada", async () => {
    const person = await setupPerson({ userId, label: "Candidata" });
    profileId = person.profileId;
    const { match } = await makeJob(profileId, { title: "Pessoa Desenvolvedora", company: "Empresa Beta" });
    const { id } = await createApplication(userId, profileId, match.id, META);
    const interview = (title: string, days: number) => addReminder(userId, id, { kind: "INTERVIEW", title, dueAt: new Date(NOW.getTime() + days * 24 * HOUR), leadMinutes: 60, place: "Por vídeo", notes: "não contar para ninguém" }, META);
    await interview("Conversa com o RH", 5);
    await connect();
    await flush();
    expect(google.live()).toEqual([]);

    await setCalendarOptions(userId, profileId, "google", { includeApplications: true, reminders: true }, META);
    await run();
    expect(google.live()).toHaveLength(1);
    expect(google.live()[0]).toMatchObject({ summary: "Entrevista: Pessoa Desenvolvedora (Empresa Beta)", location: "Por vídeo", transparency: "opaque", reminders: { overrides: [{ method: "popup", minutes: 60 }] } });
    expect(JSON.stringify(google.live())).not.toContain("não contar");

    // Resolvida antes da hora: sai da agenda.
    const reminder = await prisma.applicationReminder.findFirstOrThrow({ where: { applicationId: id, kind: "INTERVIEW" } });
    wait(60_000);
    await setReminderDone(userId, reminder.id, true);
    await flush();
    expect(google.live()).toEqual([]);
    wait(60_000);
    await setReminderDone(userId, reminder.id, false);
    await flush();
    expect(google.live()).toHaveLength(1);

    await setCalendarOptions(userId, profileId, "google", DEFAULT, META);
    await run();
    expect(google.live()).toEqual([]);
  });
});

describe("quando algo dá errado", () => {
  let eventId: string;
  beforeEach(async () => {
    eventId = await saveEvent("luma", { title: "Encontro de Python" });
    await save(eventId);
  });

  it.each(["google", "microsoft"] as const)("resposta perdida na criação não repete o compromisso (%s)", async (provider) => {
    for (let i = 0; i < 4; i++) await save(await saveEvent("luma", { title: `Evento ${i}`, start: { at: at(`2027-02-1${i}T22:00:00Z`) } }));
    const fake = account(provider);
    let lost = 0;
    // Todo compromisso é criado, mas a primeira resposta de cada um se perde.
    fake.before = (call) => (call.method === "POST" && /events$/.test(call.path) && ++lost % 2 ? "lost" : null);
    await connect(provider);
    await flush();
    expect(titles(fake)).toEqual(["Encontro de Python", "Evento 0", "Evento 1", "Evento 2", "Evento 3"]);
    expect(await calendarView(profileId, provider)).toMatchObject({ status: "ok", written: 5 });
  });

  it("token vencido é renovado sozinho; recusado antes da hora, uma vez mais", async () => {
    await connect();
    await flush();
    google.expireAccess();
    await save(eventId, "REGISTERED");
    await flush();
    expect(google.live()[0]).toMatchObject({ transparency: "opaque" });
    vi.setSystemTime(new Date(NOW.getTime() + 3 * HOUR));
    google.expireAccess();
    await save(eventId, "SAVED");
    await flush();
    expect(google.live()[0]).toMatchObject({ transparency: "transparent" });
  });

  it("autorização retirada: para, avisa uma vez e volta ao mesmo calendário quando a pessoa reconecta", async () => {
    await connect();
    await flush();
    google.refresh.clear();
    google.expireAccess();
    await save(eventId, "REGISTERED");
    await flush();
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "expired", error: expect.stringContaining("Conecte de novo") });
    expect(await calendarStatuses(profileId)).toEqual({ google: "expired" });
    expect(await notices()).toEqual([{ title: "O Google Agenda precisa ser conectado de novo", body: expect.stringContaining("venceu ou foi retirada"), link: "/configuracoes/integracoes/agenda/google", profileId }]);
    google.calls.length = 0;
    await save(eventId, "SAVED");
    await flush();
    expect((await syncDueCalendars({ deadline: Date.now() + 60_000 })).synced).toBe(0);
    expect(google.calls).toEqual([]);

    await save(eventId, "REGISTERED");
    await flush();
    await connect();
    await flush();
    expect(google.calendars.size).toBe(1);
    expect(google.live()).toHaveLength(1);
    expect(google.live()[0]).toMatchObject({ transparency: "opaque" });
    expect(await notices()).toHaveLength(1);
  });

  it("calendário apagado por lá: para, avisa e só recria quando a pessoa pede", async () => {
    await connect();
    await flush();
    google.calendars.clear();
    await save(eventId, "REGISTERED");
    await flush();
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "gone" });
    expect((await notices()).map((n) => n.title)).toEqual(["O calendário do Farol foi apagado no Google Agenda"]);
    google.calls.length = 0;
    expect(await run()).toMatchObject({ status: "off" });
    expect(google.calls).toEqual([]);

    await recreateCalendar(userId, profileId, "google", META);
    expect(await syncNow(userId, profileId, "google")).toMatchObject({ status: "ok", written: 1, error: null });
    expect(titles(google)).toEqual(["Encontro de Python"]);
  });

  it("“Gravar agora” percebe o calendário apagado mesmo sem nada para gravar", async () => {
    await connect();
    await flush();
    google.calendars.clear();
    expect(await syncNow(userId, profileId, "google")).toMatchObject({ status: "failed", error: "O calendário do Farol não está mais no Google Agenda." });
  });

  it("limite do serviço: espera o que ele pediu e tenta de novo depois, sem gastar chamadas", async () => {
    await connect();
    await flush();
    google.before = () => Response.json({ error: { errors: [{ reason: "rateLimitExceeded" }] } }, { status: 403, headers: { "retry-after": "7200" } });
    await save(eventId, "REGISTERED");
    google.calls.length = 0;
    await flush();
    expect(google.calls).toHaveLength(1);
    const { failures, nextSyncAt, lastError, leaseUntil } = await sync();
    expect({ failures, lastError, leaseUntil }).toEqual({ failures: 1, lastError: "O Google Agenda pediu para esperar. O Farol tenta de novo.", leaseUntil: null });
    expect(nextSyncAt.getTime()).toBe(NOW.getTime() + 2 * HOUR);
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "failing", working: false });

    // Uma mudança nova não fura a espera.
    await save(eventId, "SAVED");
    await flush();
    expect(google.calls).toHaveLength(1);
    google.before = null;
    vi.setSystemTime(new Date(NOW.getTime() + 2 * HOUR));
    expect(await syncDueCalendars({ deadline: Date.now() + 60_000 })).toMatchObject({ synced: 1, failed: 0 });
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "ok", error: null });
  });

  it("falha por muito tempo avisa a pessoa uma vez", async () => {
    await connect();
    await flush();
    google.before = () => new Response("", { status: 503, headers: { "retry-after": "60" } });
    await save(eventId, "REGISTERED");
    for (let i = 1; i <= 7; i++) {
      await run();
      expect((await sync()).failures).toBe(i);
      expect(await notices()).toHaveLength(i >= 5 ? 1 : 0);
    }
  });

  it("API do calendário desativada no projeto da pessoa: diz o que ativar", async () => {
    google.before = () => Response.json({ error: { status: "PERMISSION_DENIED", details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "SERVICE_DISABLED" }] } }, { status: 403 });
    await connect();
    await flush();
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "failing", error: expect.stringContaining("Google Calendar API não está ativada") });
  });

  it("compromisso recusado não impede os outros nem é repetido até mudar", async () => {
    const odd = await saveEvent("luma", { title: "Recusado", start: { at: at("2027-01-10T22:00:00Z") } });
    await save(odd);
    google.before = (call) => (call.body?.summary === "Recusado" ? Response.json({ error: { errors: [{ reason: "invalid" }] } }, { status: 400 }) : null);
    await connect();
    await flush();
    expect(titles(google)).toEqual(["Encontro de Python"]);
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "ok", written: 1, refused: 1 });
    google.calls.length = 0;
    await save(eventId, "REGISTERED");
    await flush();
    expect(google.calls.some((c) => c.body?.summary === "Recusado")).toBe(false);
    google.before = null;
    await save(odd, "REGISTERED");
    await flush();
    expect(titles(google)).toEqual(["Recusado", "Encontro de Python"]);
    expect(await calendarView(profileId, "google")).toMatchObject({ written: 2, refused: 0 });
  });

  it("duas gravações ao mesmo tempo criam um calendário só", async () => {
    await connect();
    const { grantId } = await sync();
    const results = await Promise.all([1, 2, 3].map(() => syncCalendar(grantId, { deadline: Date.now() + 60_000 })));
    expect(results.map((r) => r.status).sort()).toEqual(["busy", "busy", "ok"]);
    expect(google.live()).toHaveLength(1);
    // Quem achou ocupado deixa uma nova conferência marcada.
    expect((await sync()).nextSyncAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
  });

  it("sem tempo para tudo, continua de onde parou", async () => {
    for (let i = 0; i < 3; i++) await save(await saveEvent("luma", { title: `Evento ${i}`, start: { at: at(`2027-02-1${i}T22:00:00Z`) } }));
    await connect();
    let posts = 0;
    google.before = (call) => {
      if (call.method === "POST" && /events$/.test(call.path) && ++posts === 2) vi.setSystemTime(new Date(Date.now() + 2 * 60_000));
      return null;
    };
    expect(await run()).toMatchObject({ status: "partial", written: 2 });
    google.before = null;
    expect(await run()).toMatchObject({ status: "ok", written: 2 });
    expect(google.live()).toHaveLength(4);
    expect(google.calendars.size).toBe(1);
  });
});

describe("Outlook", () => {
  it("grava, muda e apaga num calendário próprio, com a autorização que se renova a cada uso", async () => {
    const eventId = await saveEvent("luma", { title: "Encontro de Python" });
    await save(eventId);
    expect((await connect("microsoft")).to).toBe("/configuracoes/integracoes/agenda/microsoft?volta=conectada");
    await flush();
    expect(microsoft.only.name).toBe("Farol: Ana");
    expect(microsoft.live()[0]).toMatchObject({ subject: "Encontro de Python", showAs: "free", isReminderOn: true, start: { timeZone: "UTC" } });
    for (let i = 1; i <= 3; i++) {
      vi.setSystemTime(new Date(NOW.getTime() + i * 2 * HOUR));
      microsoft.expireAccess();
      await save(eventId, i % 2 ? "REGISTERED" : "SAVED");
      await flush();
      expect(microsoft.live()[0]).toMatchObject({ showAs: i % 2 ? "busy" : "free" });
    }
    expect(microsoft.refresh.size).toBe(1);
    await unsaveEvent(userId, profileId, eventId, META);
    await flush();
    expect(microsoft.live()).toEqual([]);
  });

  it("fuso que a Microsoft não aceita para gravar: o dia inteiro vai em UTC, nas mesmas datas", async () => {
    await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, timeZone: "America/Fortaleza" }, update: { timeZone: "America/Fortaleza" } });
    await save(await saveEvent("luma", { title: "Feira", start: { date: "2027-03-10" }, end: { date: "2027-03-12" } }));
    await connect("microsoft");
    await flush();
    expect(microsoft.live()[0]).toMatchObject({ isAllDay: true, start: { dateTime: "2027-03-10T00:00:00", timeZone: "UTC" }, end: { dateTime: "2027-03-13T00:00:00", timeZone: "UTC" } });
  });
});

describe("desligar", () => {
  beforeEach(async () => {
    await save(await saveEvent("luma", { title: "Encontro de Python" }));
    await connect();
    await flush();
  });

  it("desconectar devolve a autorização, apaga o que o Farol guardava e deixa o calendário", async () => {
    const [token] = google.refresh;
    expect(await disconnectCalendar(userId, profileId, "google", { deleteCalendar: false }, META)).toEqual({ deleted: null });
    expect(google.revoked).toEqual([token]);
    expect(google.live()).toHaveLength(1);
    expect(await calendarView(profileId, "google")).toBeNull();
    expect([await prisma.oAuthGrant.count(), await prisma.calendarSync.count(), await prisma.calendarEntry.count()]).toEqual([0, 0, 0]);
    expect(await hasCalendarConsent(userId, profileId, "google")).toBe(false);
  });

  it("a pedido, apaga também o calendário", async () => {
    expect(await disconnectCalendar(userId, profileId, "google", { deleteCalendar: true }, META)).toEqual({ deleted: true });
    expect(google.calendars.size).toBe(0);
  });

  it("não derruba a conexão de outro perfil que usa o mesmo aplicativo", async () => {
    const other = (await makeProfile(userId, { label: "Caio" })).id;
    await connect("google", DEFAULT, other);
    await flush();
    await disconnectCalendar(userId, profileId, "google", { deleteCalendar: false }, META);
    expect(google.revoked).toEqual([]);
    await deleteProfile(userId, other, META);
    expect(google.revoked).toHaveLength(1);
  });

  it("trocar ou remover o aplicativo exige conectar de novo", async () => {
    await saveOAuthApp(userId, profileId, "google", { ...GOOGLE_APP, clientId: "999999999999-outro.apps.googleusercontent.com" }, META);
    expect(await calendarView(profileId, "google")).toMatchObject({ status: "expired", error: "O aplicativo de login mudou. Conecte de novo." });
    await removeOAuthApp(userId, profileId, "google", META);
    expect(await prisma.oAuthApp.count()).toBe(0);
  });

  it("menor de idade sem a autorização do responsável: nada é gravado", async () => {
    await prisma.personalInformation.update({ where: { profileId }, data: { birthDate: at("2010-05-10T00:00:00Z"), guardianConsentAt: null } });
    google.calls.length = 0;
    await save(await saveEvent("luma", { title: "Outro" }));
    await flush();
    expect(google.calls).toEqual([]);
    await prisma.personalInformation.update({ where: { profileId }, data: { guardianConsentAt: NOW } });
    expect(await run()).toMatchObject({ status: "ok", written: 1 });
  });

  it("a exportação mostra a conexão sem segredos, e a exclusão da conta devolve a autorização", async () => {
    const data = await exportAccountData(userId, META);
    expect(data.profiles[0]).toMatchObject({
      oauthApps: [{ provider: "google", clientId: GOOGLE_APP.clientId }],
      externalAccounts: [{ provider: "google", purpose: "calendar", status: "ok", calendar: { includeApplications: false, entries: [{ state: "ok" }] } }],
    });
    const text = JSON.stringify(data);
    const { grant } = await sync();
    for (const secret of [GOOGLE_APP.clientSecret, grant.refreshTokenEnc, grant.accessTokenEnc!, ...google.refresh]) expect(text).not.toContain(secret);
    expect(await deleteAccount(userId, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect(google.revoked).toHaveLength(1);
    expect(await prisma.oAuthApp.count()).toBe(0);
  });
});
