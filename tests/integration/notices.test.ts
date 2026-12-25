import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { deleteAccount } from "@/modules/account/service";
import { connectEmailSender, createEmailSender } from "@/modules/applications/email/service";
import { grantNoticeConsent, hasNoticeConsent, revokeNoticeConsent } from "@/modules/notifications/consent";
import { deliverDue } from "@/modules/notifications/deliver";
import { openNotification } from "@/modules/notifications/open";
import { addDevice, listDevices, pushOrigin, pushPublicKey, removeDevice, subscriptionSchema, testDevice } from "@/modules/notifications/push/service";
import { listNotifications, markRead, notify, type NoticeInput } from "@/modules/notifications/service";
import { clearProfileChoices, connectEmailNotices, noticeState, saveChoices, saveNoticeSettings, type NoticeSettingsInput } from "@/modules/notifications/settings";
import { confirmChat, connectBot, getTelegram, newLink } from "@/modules/notifications/telegram/service";
import { noticeRefusedKeys, noticeSearchReports, noticeSourcesDown } from "@/modules/notifications/watch";
import { grantAutomatedSearch } from "@/modules/operations/consent";
import { saveCredential, markCredential } from "@/modules/search/credentials";
import { fakeGoogle, googleFetch, SCRIPT_URL, type FakeGoogle } from "../apps-script";
import { BOT_TOKEN, channelsFetch, fakeBot, fakeDevice, type FakeBot } from "../fake-channels";
import { META, PASSWORD, exportedAccount, makeProfile, makeUser, resetDatabase } from "./helpers";

/** Avisos fora do Farol, com aparelhos, bot e conta do Google de mentira. */

const HOUR = 3_600_000;
const RULES: NoticeSettingsInput = { emailMode: "digest", digestMinutes: 480, quietFrom: null, quietTo: null, timeZone: "America/Sao_Paulo", discreet: false, searchReport: false };

let userId: string;
let profileId: string;

const deliver = () => deliverDue({ deadline: Date.now() + 60_000 });
const jobs = (over: Partial<NoticeInput> = {}): NoticeInput => ({ userId, profileId, kind: "new_jobs", title: "3 novas vagas em “Estágio”", body: "2 sem impedimento.", link: "/oportunidades?operacao=1", ...over });
const deliveries = () => prisma.noticeDelivery.findMany({ orderBy: { createdAt: "asc" }, select: { channel: true, status: true, digest: true, error: true, attempts: true, notBefore: true } });
/** Faz de conta que o tempo passou para o que espera na fila. */
const release = () => prisma.noticeDelivery.updateMany({ where: { status: "PENDING" }, data: { notBefore: new Date(0) } });

async function turnOnPush(device = fakeDevice(), user = userId) {
  await grantNoticeConsent(user, "push", true, META);
  await addDevice(user, subscriptionSchema.parse(device.subscription), META);
  return device;
}

async function turnOnTelegram(bot: FakeBot, chatId = 777) {
  const link = await connectBot(userId, BOT_TOKEN, { consent: true }, META);
  bot.write(chatId, `/start ${new URL(link).searchParams.get("start")}`);
  await confirmChat(userId, META);
}

async function turnOnEmail(): Promise<FakeGoogle> {
  const google = fakeGoogle(await createEmailSender(userId, profileId, { consent: true }, META));
  vi.stubGlobal("fetch", googleFetch(google));
  await connectEmailSender(userId, profileId, SCRIPT_URL, META);
  await connectEmailNotices(userId, profileId, { consent: true }, META);
  return google;
}

beforeEach(async () => {
  await resetDatabase();
  userId = await makeUser("ana@example.com");
  profileId = (await makeProfile(userId, { label: "Ana" })).id;
  await prisma.notification.deleteMany();
});
afterEach(() => vi.unstubAllGlobals());

describe("celular e computador", () => {
  it("sem canal ligado, o aviso fica só no Farol", async () => {
    await notify(jobs());
    expect(await prisma.notification.count()).toBe(1);
    expect(await deliveries()).toEqual([]);
  });

  it("entrega criptografado em todos os aparelhos da conta, com o link que abre o assunto no perfil certo", async () => {
    const [phone, laptop] = [fakeDevice(), fakeDevice("Firefox no Linux", "https://updates.push.services.mozilla.com/wpush/v2/abc")];
    vi.stubGlobal("fetch", channelsFetch({ devices: [phone, laptop] }));
    await turnOnPush(phone);
    await turnOnPush(laptop);
    const id = (await notify(jobs()))!;
    expect(await deliver()).toEqual({ sent: 1, failed: 0, skipped: 0 });
    for (const d of [phone, laptop]) expect(d.received).toEqual([{ title: "3 novas vagas em “Estágio”", body: "2 sem impedimento.", url: `/notificacoes/abrir/${id}`, tag: id }]);
    expect(phone.headers[0]!.get("urgency")).toBe("normal");
    expect(Number(phone.headers[0]!.get("ttl"))).toBeGreaterThan(47 * 3600);
    // Nada em aberto no banco: o endereço e as chaves do aparelho ficam criptografados.
    const row = await prisma.pushDevice.findFirstOrThrow({ where: { label: "Chrome no Android" } });
    expect(row.subscriptionEnc).toMatch(/^v1\./);
    expect(JSON.stringify(row)).not.toContain(phone.subscription.endpoint);
    expect(row).toMatchObject({ service: "fcm.googleapis.com", lastError: null });
    expect(await deliver()).toEqual({ sent: 0, failed: 0, skipped: 0 });

    const other = (await makeProfile(userId, { label: "Outro" })).id;
    await prisma.user.update({ where: { id: userId }, data: { activeProfileId: other } });
    expect(await openNotification({ id: userId, activeProfileId: other }, id)).toBe("/oportunidades?operacao=1");
    expect(await prisma.user.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({ activeProfileId: profileId });
    expect((await prisma.notification.findUniqueOrThrow({ where: { id } })).readAt).not.toBeNull();
    const bruno = await makeUser("bruno@example.com");
    expect(await openNotification({ id: bruno, activeProfileId: null }, id)).toBe("/notificacoes");
  });

  it("usa a mesma identificação por horas, como a Apple pede, e a mesma chave da instalação", async () => {
    const device = fakeDevice("Safari no iPhone", "https://web.push.apple.com/QExemplo");
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    const key = await pushPublicKey();
    await turnOnPush(device);
    await testDevice(userId, (await listDevices(userId))[0]!.id);
    await testDevice(userId, (await listDevices(userId))[0]!.id);
    const [first, second] = device.headers.map((h) => h.get("authorization"));
    expect(first).toBe(second);
    expect(first).toContain(`k=${key}`);
    expect(await pushPublicKey()).toBe(key);
    expect((await prisma.platformSecret.findMany()).every((s) => s.valueEnc.startsWith("v1."))).toBe(true);
  });

  it("só fala com serviços de entrega conhecidos", async () => {
    for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.exemplo.org/x", "https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com:8443/x", "https://a:b@fcm.googleapis.com/x"]) expect(pushOrigin(bad), bad).toBeNull();
    for (const good of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"]) expect(pushOrigin(good), good).not.toBeNull();
    await expect(addDevice(userId, subscriptionSchema.parse(fakeDevice("x", "https://interno.example/x").subscription), META)).rejects.toThrow("não conhece");
    expect(await listDevices(userId)).toEqual([]);
  });

  it("aparelho que não aceita mais sai da lista e a pessoa fica sabendo", async () => {
    const [dead, alive] = [fakeDevice("Chrome no Windows"), fakeDevice()];
    dead.status = 410;
    vi.stubGlobal("fetch", channelsFetch({ devices: [dead, alive] }));
    await turnOnPush(dead);
    await turnOnPush(alive);
    await notify(jobs());
    expect(await deliver()).toMatchObject({ sent: 2, failed: 0 });
    expect((await listDevices(userId)).map((d) => d.label)).toEqual(["Chrome no Android"]);
    expect(alive.received.map((r) => r.title)).toEqual(["3 novas vagas em “Estágio”", "Um aparelho parou de receber avisos"]);
    expect(alive.received[1]!.body).toContain("Chrome no Windows");
  });

  it("serviço fora do ar: tenta de novo mais tarde e desiste depois de quatro vezes", async () => {
    const device = fakeDevice();
    device.status = 503;
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    await turnOnPush(device);
    await notify(jobs());
    await deliver();
    expect(await deliveries()).toMatchObject([{ status: "PENDING", attempts: 1, error: expect.stringContaining("503") }]);
    expect((await deliveries())[0]!.notBefore.getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);
    expect(await deliver()).toEqual({ sent: 0, failed: 0, skipped: 0 });
    for (let i = 0; i < 3; i++) {
      await release();
      await deliver();
    }
    expect(await deliveries()).toMatchObject([{ status: "FAILED", attempts: 4 }]);
    expect(device.headers).toHaveLength(4);
  });

  it("o aparelho passa para a conta que o ligou por último, e cada conta só mexe nos seus", async () => {
    const device = await turnOnPush();
    const bruno = await makeUser("bruno@example.com");
    const [mine] = await listDevices(userId);
    expect(await removeDevice(bruno, { id: mine!.id }, META)).toBe(false);
    await expect(testDevice(bruno, mine!.id)).rejects.toThrow("não está mais na lista");
    await turnOnPush(device, bruno);
    expect(await listDevices(userId)).toEqual([]);
    expect(await listDevices(bruno)).toHaveLength(1);
    expect(await removeDevice(bruno, { endpoint: device.subscription.endpoint }, META)).toBe(true);
  });
});

describe("fila", () => {
  it("o que a pessoa já leu no Farol não sai, e o que perdeu a validade também não", async () => {
    const device = fakeDevice();
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    await turnOnPush(device);
    const read = (await notify(jobs()))!;
    await markRead(userId, read);
    const late = (await notify(jobs({ kind: "interview", title: "Entrevista em 3 de jan." })))!;
    await prisma.notification.update({ where: { id: late }, data: { createdAt: new Date(Date.now() - 13 * HOUR) } });
    expect(await deliver()).toEqual({ sent: 0, failed: 0, skipped: 2 });
    expect((await deliveries()).map((d) => d.error)).toEqual(["Você já tinha lido no Farol.", "O aviso perdeu a validade antes de sair."]);
    expect(device.received).toEqual([]);
  });

  it("muitos ao mesmo tempo viram um aviso só, e há um teto por dia", async () => {
    const device = fakeDevice();
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    await turnOnPush(device);
    for (let i = 1; i <= 5; i++) await notify(jobs({ title: `Aviso ${i}` }));
    expect(await deliver()).toMatchObject({ sent: 5 });
    expect(device.received).toMatchObject([{ title: "5 avisos novos no Farol", body: "Aviso 1\nAviso 2\nAviso 3\nAviso 4\nAviso 5", url: "/notificacoes" }]);
    const n = (await notify(jobs({ title: "Antigo", outside: false })))!;
    const past = await Promise.all(Array.from({ length: 55 }, () => prisma.notification.create({ data: { userId, type: "system", title: "x", body: "y" } })));
    await prisma.noticeDelivery.createMany({ data: past.map((p) => ({ notificationId: p.id, userId, channel: "push", status: "SENT" as const, sentAt: new Date() })) });
    await notify(jobs({ title: "Passou do teto" }));
    expect(await deliver()).toMatchObject({ sent: 0, skipped: 1 });
    expect(await prisma.noticeDelivery.count({ where: { notificationId: n } })).toBe(0);
  });

  it("duas rodadas ao mesmo tempo não repetem o aviso; uma rodada que caiu no meio é retomada", async () => {
    const device = fakeDevice();
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    await turnOnPush(device);
    await notify(jobs());
    await Promise.all([deliver(), deliver(), deliver()]);
    expect(device.received).toHaveLength(1);
    await notify(jobs({ title: "Interrompido" }));
    await prisma.noticeDelivery.updateMany({ where: { status: "PENDING" }, data: { status: "SENDING", attempts: 1, leaseUntil: new Date(Date.now() - 1_000) } });
    expect(await deliver()).toMatchObject({ sent: 1 });
    expect(device.received.at(-1)).toMatchObject({ title: "Interrompido" });
  });

  it("um mesmo fato avisa uma vez só", async () => {
    expect(await notify(jobs({ dedupeKey: "fato" }))).not.toBeNull();
    expect(await notify(jobs({ dedupeKey: "fato" }))).toBeNull();
    const both = await Promise.all([notify(jobs({ dedupeKey: "junto" })), notify(jobs({ dedupeKey: "junto" }))]);
    expect(both.filter(Boolean)).toHaveLength(1);
    const bruno = await makeUser("bruno@example.com");
    expect(await notify({ ...jobs({ dedupeKey: "fato" }), userId: bruno, profileId: null })).not.toBeNull();
  });
});

describe("escolhas", () => {
  it("por perfil, pela conta e pela operação", async () => {
    await turnOnPush();
    const other = (await makeProfile(userId, { label: "Outro" })).id;
    const planned = async (input: NoticeInput) => {
      const id = (await notify(input))!;
      return prisma.noticeDelivery.count({ where: { notificationId: id } });
    };
    expect(await planned(jobs())).toBe(1);
    expect(await planned(jobs({ outside: false }))).toBe(0);
    await saveChoices(userId, other, { new_jobs: [], security: [] }, META);
    expect(await planned(jobs({ profileId: other }))).toBe(0);
    expect(await planned(jobs())).toBe(1);
    // O que é da conta não muda por perfil, nem se vier no formulário.
    expect((await prisma.profileNotices.findUniqueOrThrow({ where: { profileId: other } })).choices).toEqual({ new_jobs: [] });
    await saveChoices(userId, null, { new_jobs: ["telegram"] }, META);
    expect(await planned(jobs())).toBe(0);
    expect(await planned(jobs({ kind: "interview" }))).toBe(1);
    await clearProfileChoices(userId, other, META);
    expect(await planned(jobs({ profileId: other, kind: "send_error" }))).toBe(1);
  });

  it("no silêncio o aviso espera; segurança e entrevista passam", async () => {
    await turnOnPush();
    // Silêncio que inclui agora, em qualquer hora do dia.
    const now = new Date();
    const at = now.getUTCHours() * 60 + now.getUTCMinutes();
    await saveNoticeSettings(userId, { ...RULES, timeZone: "UTC", quietFrom: (at + 1430) % 1440, quietTo: (at + 60) % 1440 }, META);
    await notify(jobs());
    await notify(jobs({ kind: "interview" }));
    const [held, urgent] = await deliveries();
    expect(held!.notBefore.getTime()).toBeGreaterThan(now.getTime() + 50 * 60_000);
    expect(urgent!.notBefore.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("perfil de adolescente sem a autorização do responsável não manda nada para fora", async () => {
    await turnOnPush();
    const teen = (await makeProfile(userId, { label: "Adolescente", birthDate: "2011-01-10" })).id;
    await prisma.personalInformation.update({ where: { profileId: teen }, data: { guardianConsentAt: null } });
    await notify(jobs({ profileId: teen, kind: "event_reminder" }));
    expect(await deliveries()).toEqual([]);
    await prisma.personalInformation.update({ where: { profileId: teen }, data: { guardianConsentAt: new Date() } });
    await notify(jobs({ profileId: teen, kind: "event_reminder" }));
    expect(await deliveries()).toHaveLength(1);
  });

  it("no modo discreto, o aparelho só mostra que há um aviso", async () => {
    const device = fakeDevice();
    vi.stubGlobal("fetch", channelsFetch({ devices: [device] }));
    await turnOnPush(device);
    await saveNoticeSettings(userId, { ...RULES, discreet: true }, META);
    await notify(jobs());
    await deliver();
    expect(device.received).toMatchObject([{ title: "Farol", body: "Há um aviso novo para você." }]);
  });
});

describe("Telegram", () => {
  it("liga pelo código da conta, guarda tudo criptografado e entrega com o texto de fora escapado", async () => {
    const bot = fakeBot();
    vi.stubGlobal("fetch", channelsFetch({ bot }));
    await expect(connectBot(userId, "não é um token", { consent: true }, META)).rejects.toThrow("BotFather");
    await expect(connectBot(userId, BOT_TOKEN.replace("AAE", "BBB"), { consent: true }, META)).rejects.toThrow("não reconheceu");
    await expect(connectBot(userId, BOT_TOKEN, { consent: false }, META)).rejects.toThrow("marque a autorização");
    const link = await connectBot(userId, BOT_TOKEN, { consent: true }, META);
    expect(link).toMatch(/^https:\/\/t\.me\/avisos_da_ana_bot\?start=[A-Za-z0-9_-]{32}$/);
    const code = new URL(link).searchParams.get("start")!;
    await expect(confirmChat(userId, META)).rejects.toThrow("Ainda não chegou nada");
    bot.write(1, "oi, bot");
    bot.write(2, "/start codigo-de-outra-pessoa");
    await expect(confirmChat(userId, META)).rejects.toThrow("Ainda não chegou nada");
    expect((await noticeState(userId)).available.has("telegram")).toBe(false);
    bot.write(777, `/start ${code}`);
    await confirmChat(userId, META);
    expect(bot.sent).toMatchObject([{ chat_id: 777, text: expect.stringContaining("Farol conectado") }]);
    const row = (await getTelegram(userId))!;
    expect(row).toMatchObject({ status: "ok", codeHash: null, botUsername: "avisos_da_ana_bot" });
    expect(JSON.stringify(row)).not.toMatch(/AAExemplo|"777"/);

    await notify(jobs({ title: "Dev <script> & cia" }));
    expect(await deliver()).toMatchObject({ sent: 1 });
    expect(bot.sent.at(-1)).toMatchObject({ chat_id: 777, parse_mode: "HTML", text: expect.stringContaining("<b>Dev &lt;script&gt; &amp; cia</b>") });
  });

  it("código vencido não liga, e bot com webhook é recusado", async () => {
    const bot = fakeBot();
    vi.stubGlobal("fetch", channelsFetch({ bot }));
    const link = await connectBot(userId, BOT_TOKEN, { consent: true }, META);
    bot.write(9, `/start ${new URL(link).searchParams.get("start")}`);
    await expect(confirmChat(userId, META, new Date(Date.now() + 31 * 60_000))).rejects.toThrow("venceu");
    await newLink(userId);
    await expect(confirmChat(userId, META)).rejects.toThrow("Ainda não chegou nada");
    bot.webhook = true;
    await expect(confirmChat(userId, META)).rejects.toThrow("webhook");
  });

  it("bot bloqueado: para de tentar, marca o canal e avisa pelos outros", async () => {
    const [bot, device] = [fakeBot(), fakeDevice()];
    vi.stubGlobal("fetch", channelsFetch({ bot, devices: [device] }));
    await turnOnTelegram(bot);
    await turnOnPush(device);
    await saveChoices(userId, null, { new_jobs: ["telegram"] }, META);
    bot.refuse = { error_code: 403, description: "Forbidden: bot was blocked by the user" };
    await notify(jobs());
    expect(await deliver()).toMatchObject({ failed: 1, sent: 1 });
    expect((await noticeState(userId)).available).toEqual(new Set(["push"]));
    expect(device.received).toMatchObject([{ title: "Os avisos por Telegram pararam" }]);
    expect(await listNotifications(userId)).toHaveLength(2);
  });

  it("limite do Telegram espera a próxima tentativa", async () => {
    const bot = fakeBot();
    vi.stubGlobal("fetch", channelsFetch({ bot }));
    await turnOnTelegram(bot);
    bot.refuse = { error_code: 429, description: "Too Many Requests: retry after 30" };
    await notify(jobs());
    await deliver();
    expect(await deliveries()).toMatchObject([{ status: "PENDING", error: "O Telegram pediu para esperar." }]);
    bot.refuse = null;
    await release();
    expect(await deliver()).toMatchObject({ sent: 1 });
  });
});

describe("e-mail", () => {
  it("junta os avisos do dia num resumo para o e-mail da conta; entrevista sai na hora", async () => {
    const google = await turnOnEmail();
    await notify(jobs());
    await notify(jobs({ kind: "application_sent", title: "Candidatura enviada" }));
    await notify(jobs({ kind: "interview", title: "Entrevista hoje às 14:00" }));
    await deliver();
    expect(google.sent).toMatchObject([{ to: "ana@example.com", subject: "Entrevista hoje às 14:00" }]);
    await release();
    expect(await deliver()).toMatchObject({ sent: 2 });
    expect(google.sent).toHaveLength(2);
    expect(google.sent[1]).toMatchObject({ to: "ana@example.com", subject: "Farol: resumo com 2 avisos novos" });
    expect(JSON.stringify(google.sent[1])).toContain("Candidatura enviada");
  });

  it("deixa a cota do Gmail para as candidaturas", async () => {
    const google = await turnOnEmail();
    google.quota = 12;
    await prisma.emailSender.update({ where: { profileId }, data: { remainingQuota: 12 } });
    await notify(jobs({ kind: "interview" }));
    await deliver();
    expect(google.sent).toEqual([]);
    expect(await deliveries()).toMatchObject([{ status: "PENDING", error: expect.stringContaining("candidaturas") }]);
    google.quota = 90;
    await release();
    expect(await deliver()).toMatchObject({ sent: 1 });
  });

  it("só liga com o Gmail do perfil funcionando, e só por um perfil da própria conta", async () => {
    await expect(connectEmailNotices(userId, profileId, { consent: true }, META)).rejects.toThrow("Envio pelo Gmail");
    await turnOnEmail();
    const bruno = await makeUser("bruno@example.com");
    await expect(connectEmailNotices(bruno, profileId, { consent: true }, META)).rejects.toThrow("Envio pelo Gmail");
    expect((await noticeState(bruno)).available.size).toBe(0);
  });
});

describe("autorização", () => {
  it("revogar desliga o canal, apaga o que ele guardava e tira da fila", async () => {
    const bot = fakeBot();
    vi.stubGlobal("fetch", channelsFetch({ bot }));
    await turnOnPush();
    await turnOnTelegram(bot);
    await notify(jobs());
    await revokeNoticeConsent(userId, "push", META);
    await revokeNoticeConsent(userId, "telegram", META);
    expect(await hasNoticeConsent(userId, "push")).toBe(false);
    expect([await prisma.pushDevice.count(), await prisma.telegramLink.count()]).toEqual([0, 0]);
    expect((await deliveries()).map((d) => d.status)).toEqual(["SKIPPED", "SKIPPED"]);
    expect(await prisma.consent.findMany({ where: { kind: { startsWith: "notice_" } }, select: { kind: true, revokedAt: true, metadata: true } })).toEqual([
      { kind: "notice_push", revokedAt: expect.any(Date), metadata: { terms: expect.stringContaining("criptografado") } },
      { kind: "notice_telegram", revokedAt: expect.any(Date), metadata: { terms: expect.stringContaining("bot") } },
    ]);
  });

  it("a exportação leva escolhas, canais e envios, sem endereço, chave ou token; a exclusão da conta apaga tudo", async () => {
    const [bot, device] = [fakeBot(), fakeDevice()];
    vi.stubGlobal("fetch", channelsFetch({ bot, devices: [device] }));
    await turnOnPush(device);
    await turnOnTelegram(bot);
    await saveChoices(userId, profileId, { interview: ["push"] }, META);
    await saveNoticeSettings(userId, { ...RULES, discreet: true }, META);
    await notify(jobs({ dedupeKey: "interno" }));
    await deliver();
    const data = await exportedAccount(userId);
    expect(data.notices).toMatchObject({ settings: { discreet: true }, devices: [{ label: "Chrome no Android", service: "fcm.googleapis.com" }], telegram: { botUsername: "avisos_da_ana_bot", status: "ok" } });
    expect(data.profiles[0]!.noticeChoices).toMatchObject({ choices: { interview: ["push"] } });
    expect(data.notifications.find((n: { kind: string }) => n.kind === "new_jobs").deliveries).toEqual([
      { channel: "push", digest: false, status: "SENT", error: null, sentAt: expect.any(String) },
      { channel: "telegram", digest: false, status: "SENT", error: null, sentAt: expect.any(String) },
    ]);
    const text = JSON.stringify(data);
    for (const secret of [device.subscription.endpoint, device.subscription.auth, BOT_TOKEN, "AAExemplo", '"777"', "subscriptionEnc", "tokenEnc", "chatEnc", "endpointHash", "dedupeKey"]) expect(text, secret).not.toContain(secret);

    expect(await deleteAccount(userId, PASSWORD, "EXCLUIR", META)).toEqual({ ok: true });
    expect(await Promise.all([prisma.pushDevice.count(), prisma.telegramLink.count(), prisma.noticeSettings.count(), prisma.profileNotices.count(), prisma.noticeDelivery.count(), prisma.notification.count()])).toEqual([0, 0, 0, 0, 0, 0]);
    // A chave que identifica a instalação não é de ninguém: fica.
    expect(await prisma.platformSecret.count()).toBeGreaterThan(0);
  });

  it("autorização de um texto antigo não vale para o novo", async () => {
    await turnOnPush();
    await prisma.consent.updateMany({ where: { kind: "notice_push" }, data: { version: "2020-01" } });
    await notify(jobs());
    expect(await deliveries()).toEqual([]);
  });
});

describe("avisos automáticos", () => {
  const operation = (over: Record<string, unknown> = {}) => prisma.searchOperation.create({ data: { profileId, name: "Estágio", keywords: ["estágio"], sources: ["remotive", "jobicy"], boards: ["greenhouse:exemplo"], ...over } });
  const feed = (key: string, over: Record<string, unknown> = {}) =>
    prisma.sourceFeed.create({ data: { key, source: key.split(":")[0]!, label: null, consecutiveErrors: 5, lastStatus: "error", lastError: "O site não respondeu.", lastAttemptAt: new Date(), lastSuccessAt: new Date(Date.now() - 30 * HOUR), ...over } });

  it("fonte sem resposta há mais de um dia avisa uma vez por queda, só quem usa", async () => {
    await grantAutomatedSearch(userId, profileId, META);
    await operation();
    await feed("jobicy");
    await feed("remotive", { lastSuccessAt: new Date(Date.now() - 2 * HOUR) });
    await feed("greenhouse:exemplo", { label: "Empresa Exemplo", lastStatus: "not_found", lastError: "O quadro não existe mais.", lastSuccessAt: null, createdAt: new Date(Date.now() - 40 * HOUR) });
    await feed("himalayas");
    await makeUser("bruno@example.com");
    expect(await noticeSourcesDown()).toBe(2);
    expect(await noticeSourcesDown()).toBe(0);
    const titles = (await listNotifications(userId)).map((n) => n.title).sort();
    expect(titles).toEqual(["Fonte sem resposta: Jobicy", "Página não encontrada: Greenhouse: Empresa Exemplo"]);
    // Voltou e caiu de novo: é outra queda.
    await prisma.sourceFeed.update({ where: { key: "jobicy" }, data: { lastSuccessAt: new Date(Date.now() - 26 * HOUR) } });
    expect(await noticeSourcesDown()).toBe(1);
  });

  it("chave recusada avisa uma vez por chave", async () => {
    await saveCredential(userId, "adzuna", { appId: "abcd1234", appKey: "chave-antiga-1" }, {});
    expect(await noticeRefusedKeys()).toBe(0);
    await markCredential(userId, "adzuna", "error", "Adzuna: acesso recusado.");
    expect([await noticeRefusedKeys(), await noticeRefusedKeys()]).toEqual([1, 0]);
    await saveCredential(userId, "adzuna", { appId: "abcd1234", appKey: "chave-nova-22" }, {});
    await markCredential(userId, "adzuna", "error", "Adzuna: acesso recusado.");
    expect(await noticeRefusedKeys()).toBe(1);
  });

  it("o relatório diário sai uma vez, na hora escolhida, com o que as buscas acharam", async () => {
    const op = await operation();
    await prisma.searchRun.create({ data: { operationId: op.id, profileId, trigger: "SCHEDULE", status: "PARTIAL", sources: [{ source: "jobicy", label: "Jobicy", status: "error" }, { source: "remotive", label: "Remotive", status: "ok" }] } });
    const o = await prisma.opportunity.create({ data: { source: "remotive", externalId: "1", url: "https://example.com/1", title: "Estágio", company: "Exemplo", postedAt: new Date(), contentHash: "x", dedupKey: "x" } });
    await prisma.opportunityMatch.create({ data: { profileId, opportunityId: o.id, operationIds: [op.id], eligibilityStatus: "ELIGIBLE" } });
    const at = new Date();
    const minutes = at.getUTCHours() * 60 + at.getUTCMinutes();
    await saveNoticeSettings(userId, { ...RULES, timeZone: "UTC", digestMinutes: minutes, searchReport: true }, META, new Date(at.getTime() - 25 * HOUR));
    expect(await noticeSearchReports(new Date(at.getTime() - 5 * 60_000))).toBe(0);
    expect(await noticeSearchReports(at)).toBe(1);
    expect(await noticeSearchReports(new Date(at.getTime() + 5 * 60_000))).toBe(0);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId } });
    expect(n).toMatchObject({ kind: "search_report", title: "Buscas do dia: 1 vaga nova", link: "/operacoes" });
    expect(n.body).toBe("“Estágio”: 1 vaga nova. Fontes com problema: Jobicy.");
  });
});
