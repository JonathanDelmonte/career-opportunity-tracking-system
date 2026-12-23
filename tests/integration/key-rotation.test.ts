import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Secret, TOTP } from "otpauth";
import { prisma } from "@/lib/db";
import { encryptedBufferKeyId, encryptField, resetKeyCache } from "@/lib/crypto";
import { resetEnvCache } from "@/lib/env";
import { beginTotpEnrollment, confirmTotpEnrollment, loginUser, verifySecondFactor } from "@/modules/auth/service";
import { sessionIdFromToken } from "@/modules/auth/session-store";
import { readDocument, storeDocument } from "@/modules/documents/service";
import { loadAiCredentials, saveAiCredential } from "@/modules/ai/credentials";
import { answerQuestion, syncForm } from "@/modules/applications/answers";
import { loadEmailDraft, saveEmailDraft } from "@/modules/applications/email/draft";
import { connectEmailSender, createEmailSender, sendDueEmails } from "@/modules/applications/email/service";
import { readApplicationFile } from "@/modules/applications/files";
import { changeStage, createApplication, getApplication, ownedApplication, setDocuments } from "@/modules/applications/service";
import { approveApplications } from "@/modules/applications/submissions";
import { followAgenda, refreshAgenda } from "@/modules/events/agendas";
import { grantNoticeConsent } from "@/modules/notifications/consent";
import { deliverDue } from "@/modules/notifications/deliver";
import { addDevice, subscriptionSchema } from "@/modules/notifications/push/service";
import { notify } from "@/modules/notifications/service";
import { confirmChat, connectBot } from "@/modules/notifications/telegram/service";
import { saveOAuthApp } from "@/modules/oauth/apps";
import { oauthTokenContext } from "@/modules/oauth/crypto-context";
import { accessToken } from "@/modules/oauth/tokens";
import { reencryptWithCurrentKey } from "@/modules/platform/key-rotation";
import { addPastedReply, repliesOf } from "@/modules/replies/service";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { fakeGoogle, googleFetch, SCRIPT_URL } from "../apps-script";
import { accountsFetch, fakeGoogleAccount, GOOGLE_APP } from "../fake-calendars";
import { BOT_TOKEN, channelsFetch, fakeBot, fakeDevice } from "../fake-channels";
import { makeJob, openLimits, setupPerson } from "./applications-fixture";
import { icsFixture } from "./events-fixture";
import { pages, resetPages, visits } from "./fake-web";
import { META, PASSWORD, makeProfile, makeUser, personalInput, resetDatabase, storedFilePath } from "./helpers";

vi.mock("@/lib/safe-fetch", async (importOriginal) => (await import("./fake-web")).fakeSafeFetch(await importOriginal()));

const ORIGINAL_KEY = process.env.MASTER_KEY!;
const NEW_KEY = Buffer.alloc(32, 9).toString("base64");
const PDF = Buffer.from("%PDF-1.4\n% rotação de chave\n%%EOF\n", "latin1");

function useKeys(current: string, previous?: string) {
  process.env.MASTER_KEY = current;
  if (previous) process.env.MASTER_KEY_PREVIOUS = previous;
  else delete process.env.MASTER_KEY_PREVIOUS;
  resetEnvCache();
  resetKeyCache();
}

beforeEach(async () => {
  useKeys(ORIGINAL_KEY);
  await resetDatabase();
});
afterEach(() => {
  useKeys(ORIGINAL_KEY);
  vi.unstubAllGlobals();
});

describe("rotação da MASTER_KEY", () => {
  it("recriptografa dados pessoais, segredo do autenticador e arquivos; depois a chave antiga pode sair", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await updatePersonal(userId, profile.id, personalInput(), META);
    const doc = await storeDocument({ userId, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    const { secret } = await beginTotpEnrollment(userId);
    const totp = new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 });
    const enrolled = await confirmTotpEnrollment(userId, totp.generate(), META);
    if (!enrolled.ok) throw new Error(enrolled.error);
    const oldFileKey = encryptedBufferKeyId(await readFile(storedFilePath(doc.storageKey)));

    // Troca de chave: a anterior continua disponível para leitura.
    useKeys(NEW_KEY, ORIGINAL_KEY);
    const dry = await reencryptWithCurrentKey({ dryRun: true });
    expect(dry.fields).toEqual({ total: 4, pending: 4, reencrypted: 0 }); // 3 campos pessoais + segredo TOTP
    expect(dry.files).toMatchObject({ total: 1, pending: 1, reencrypted: 0, failed: [] });
    expect(dry.legacyRecoveryCodeAccounts).toBe(0);

    const run = await reencryptWithCurrentKey({ dryRun: false });
    expect(run.fields).toEqual({ total: 4, pending: 4, reencrypted: 4 });
    expect(run.files).toMatchObject({ total: 1, pending: 1, reencrypted: 1, failed: [] });
    expect(encryptedBufferKeyId(await readFile(storedFilePath(doc.storageKey)))).not.toBe(oldFileKey);

    const again = await reencryptWithCurrentKey({ dryRun: true });
    expect(again.fields.pending + again.files.pending).toBe(0);

    // Sem a chave antiga, tudo continua legível e o login com 2FA funciona.
    useKeys(NEW_KEY);
    const agg = await loadProfileAggregate(userId, profile.id);
    expect(agg.personal).toMatchObject({ phone: "(31) 98888-7777", contactEmail: "ana.contato@example.com" });
    expect((await readDocument(userId, doc.id, META)).data.equals(PDF)).toBe(true);

    const login = await loginUser({ email: "ana@example.com", password: PASSWORD }, META);
    if (!login.ok) throw new Error(login.error);
    expect(await verifySecondFactor(sessionIdFromToken(login.token), enrolled.recoveryCodes[0]!, META)).toEqual({ ok: true });
    expect(await prisma.user.count()).toBe(1);
  });

  it("recriptografa as chaves dos provedores de IA, inclusive a vazia de um servidor sem chave", async () => {
    const userId = await makeUser("ana@example.com");
    const key = `gsk_${"r".repeat(40)}`;
    await saveAiCredential(userId, "groq", key, { plan: "free" }, { status: "ok" });
    await saveAiCredential(userId, "compatible", "", { model: "qwen3:14b", baseUrl: "http://192.0.2.10:11434/v1" }, { status: "ok" });

    useKeys(NEW_KEY, ORIGINAL_KEY);
    const run = await reencryptWithCurrentKey({ dryRun: false });
    expect(run.fields).toEqual({ total: 2, pending: 2, reencrypted: 2 });

    useKeys(NEW_KEY);
    expect((await loadAiCredentials(userId)).map((c) => c.apiKey)).toEqual([key, ""]);
  });

  it("recriptografa aparelhos, bot do Telegram e a chave dos avisos, que continuam chegando", async () => {
    const userId = await makeUser("ana@example.com");
    const [bot, device] = [fakeBot(), fakeDevice()];
    vi.stubGlobal("fetch", channelsFetch({ bot, devices: [device] }));
    await grantNoticeConsent(userId, "push", true, META);
    await addDevice(userId, subscriptionSchema.parse(device.subscription), META);
    const link = await connectBot(userId, BOT_TOKEN, { consent: true }, META);
    bot.write(777, `/start ${new URL(link).searchParams.get("start")}`);
    await confirmChat(userId, META);
    await notify({ userId, kind: "security", title: "Antes", body: "x" });
    await deliverDue({ deadline: Date.now() + 30_000 });

    useKeys(NEW_KEY, ORIGINAL_KEY);
    // Endereço do aparelho, token e conversa do bot, chave da instalação e a identificação do serviço.
    expect((await reencryptWithCurrentKey({ dryRun: false })).fields).toEqual({ total: 5, pending: 5, reencrypted: 5 });
    useKeys(NEW_KEY);
    await notify({ userId, kind: "security", title: "Depois", body: "x" });
    await deliverDue({ deadline: Date.now() + 30_000 });
    expect(device.received.map((r) => r.title)).toEqual(["Antes", "Depois"]);
    expect(device.headers[0]!.get("authorization")).toBe(device.headers[1]!.get("authorization"));
    expect(bot.sent.at(-1)!.text).toContain("Depois");
  });

  it("recriptografa as respostas das empresas; a descartada não tem mais o que ler", async () => {
    const p = await setupPerson();
    const { match } = await makeJob(p.profileId, { title: "Analista de Dados", company: "Acme" });
    const { id } = await createApplication(p.userId, p.profileId, match.id, META);
    await addPastedReply(p.userId, id, { text: "Olá! Recebemos a sua candidatura para Analista de Dados.", receivedAt: null }, META);
    await prisma.companyReply.create({ data: { profileId: p.profileId, messageKey: "x", source: "google", kind: "other", status: "DISMISSED", receivedAt: new Date() } });
    const before = (await reencryptWithCurrentKey({ dryRun: true })).fields.total;

    useKeys(NEW_KEY, ORIGINAL_KEY);
    expect((await reencryptWithCurrentKey({ dryRun: false })).fields).toEqual({ total: before, pending: before, reencrypted: before });
    useKeys(NEW_KEY);
    expect((await repliesOf(id))[0]!.content!.excerpt).toBe("Olá! Recebemos a sua candidatura para Analista de Dados.");
  });

  it("recriptografa o aplicativo de login e as autorizações das contas, que continuam valendo", async () => {
    const userId = await makeUser("ana@example.com");
    const { id: profileId } = await makeProfile(userId);
    const account = fakeGoogleAccount();
    account.refresh.add("renova-1");
    vi.stubGlobal("fetch", accountsFetch({ google: account }));
    await saveOAuthApp(userId, profileId, "google", GOOGLE_APP, META);
    const key = { profileId, provider: "google", purpose: "calendar" };
    const token = (value: string, kind: "refresh" | "access") => encryptField(value, oauthTokenContext(key, kind));
    await prisma.oAuthGrant.create({ data: { ...key, clientId: GOOGLE_APP.clientId, scope: "x", refreshTokenEnc: token("renova-1", "refresh"), accessTokenEnc: token("acesso-1", "access"), accessExpiresAt: new Date(Date.now() + 3_600_000) } });

    useKeys(NEW_KEY, ORIGINAL_KEY);
    expect((await reencryptWithCurrentKey({ dryRun: false })).fields).toEqual({ total: 3, pending: 3, reencrypted: 3 });
    useKeys(NEW_KEY);
    const grant = await prisma.oAuthGrant.findFirstOrThrow();
    expect(await accessToken(grant)).toBe("acesso-1");
    expect(account.access.has(await accessToken(grant, { renew: true }))).toBe(true);
  });

  it("recriptografa o endereço das agendas .ics, que continuam sendo lidas", async () => {
    resetPages();
    const ICS = "https://exemplo.org/agenda.ics?chave=abc";
    pages.set(ICS, icsFixture("google-agenda.ics"));
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    const agenda = await followAgenda(userId, profile.id, ICS, META);

    useKeys(NEW_KEY, ORIGINAL_KEY);
    expect((await reencryptWithCurrentKey({ dryRun: false })).fields).toEqual({ total: 1, pending: 1, reencrypted: 1 });
    useKeys(NEW_KEY);
    visits.length = 0;
    await refreshAgenda(userId, agenda.id, new Date(Date.now() + 3_600_000));
    expect(visits).toEqual([ICS]);
  });

  it("recriptografa candidaturas: rascunho, respostas, registro do envio, arquivos e segredo do script", async () => {
    const p = await setupPerson();
    await openLimits(p.profileId);
    const google = fakeGoogle(await createEmailSender(p.userId, p.profileId, { consent: true }, META));
    vi.stubGlobal("fetch", googleFetch(google));
    await connectEmailSender(p.userId, p.profileId, SCRIPT_URL, META);

    const start = async (over: Parameters<typeof makeJob>[1]) => {
      const { match } = await makeJob(p.profileId, over);
      const { id } = await createApplication(p.userId, p.profileId, match.id, META);
      await setDocuments(p.userId, id, { resumeId: p.resumeId, coverLetterId: null }, META);
      return id;
    };
    // Um e-mail aprovado, ainda na fila, e um formulário respondido e registrado como enviado.
    const byEmail = await start({ url: "https://empresabeta.example/vagas/1", source: "link", description: "Envie seu currículo para vagas@empresabeta.example." });
    await saveEmailDraft(p.userId, byEmail, { to: "vagas@empresabeta.example", subject: "Vaga Python", body: "Texto revisado pela pessoa." }, META);
    expect((await approveApplications(p.userId, [byEmail], META)).refused).toEqual([]);
    const byForm = await start({});
    const question = "Por que você quer trabalhar aqui?";
    await syncForm(p.userId, await ownedApplication(p.userId, byForm), [{ id: "q1", label: question, type: "LONG_TEXT", options: [], required: true }]);
    const { key } = await prisma.applicationAnswer.findFirstOrThrow({ where: { applicationId: byForm }, select: { key: true } });
    await answerQuestion(p.userId, byForm, { key, values: ["Gosto do produto."], remember: false }, META);
    await changeStage(p.userId, byForm, "SENT", META);

    useKeys(NEW_KEY, ORIGINAL_KEY);
    const dry = await reencryptWithCurrentKey({ dryRun: true });
    expect(dry.fields.pending).toBe(dry.fields.total);
    expect(dry.files.pending).toBe(dry.files.total);
    const run = await reencryptWithCurrentKey({ dryRun: false });
    expect(run.fields.reencrypted).toBe(dry.fields.total);
    expect(run.files).toMatchObject({ reencrypted: dry.files.total, failed: [] });

    useKeys(NEW_KEY);
    expect(await loadEmailDraft(p.userId, await ownedApplication(p.userId, byEmail))).toMatchObject({ body: "Texto revisado pela pessoa." });
    const sent = await getApplication(p.userId, byForm);
    expect(sent.submissions[0]!.answers).toMatchObject([{ question, value: "Gosto do produto." }]);
    expect((await readApplicationFile(p.userId, sent.submissions[0]!.resumeFile!.id)).data.subarray(0, 5).toString()).toBe("%PDF-");
    // A assinatura do script continua valendo: o e-mail da fila sai normalmente.
    expect(await sendDueEmails({ deadline: Date.now() + 120_000, meta: META })).toMatchObject({ sent: 1 });
    expect(google.sent).toMatchObject([{ to: "vagas@empresabeta.example", body: expect.stringContaining("Texto revisado") }]);
    expect((await getApplication(p.userId, byEmail)).submissions[0]).toMatchObject({ status: "SENT", email: { to: "vagas@empresabeta.example" } });
  });
});
