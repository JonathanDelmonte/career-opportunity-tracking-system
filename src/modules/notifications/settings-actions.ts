"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bool, echoValues, fail, invalid, str, strList, success, type FormState } from "@/lib/forms";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { randomToken } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { isTimeZone, parseTimeInput } from "@/lib/timezone";
import { audit, type AuditAction, type RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { CHANNEL_LABELS, isChannel, OUTSIDE_KINDS, type Channel, type Choices } from "./catalog";
import { emailText, telegramHtml, type NoticeItem } from "./compose";
import { grantNoticeConsent, revokeNoticeConsent } from "./consent";
import { sendNoticeEmail } from "./email";
import { NoticeError, type SendOutcome } from "./errors";
import { addDevice, removeDevice, subscriptionSchema, testDevice } from "./push/service";
import { clearProfileChoices, connectEmailNotices, noticeState, saveChoices, saveNoticeSettings } from "./settings";
import { confirmChat, connectBot, newLink, sendToTelegram } from "./telegram/service";

/** Avisos fora do Farol: ligar e testar cada canal, escolher os assuntos e os horários. */

const PATH = "/configuracoes/notificacoes";
/** Conferências e testes que chamam serviços de fora, por conta. */
const CALLS_PER_HOUR = 30;

function handled(err: unknown, values?: Record<string, unknown>): FormState<never> {
  if (err instanceof NoticeError || err instanceof NotFoundError) return fail(err.message, undefined, values);
  logger.error({ err }, "falha em configuração de avisos");
  return fail("Algo deu errado por aqui. Tente de novo.", undefined, values);
}

/** Conta e limita as ações que chamam serviços de fora. */
async function countCall(userId: string, action: Extract<AuditAction, "notice.test">, meta: RequestMeta, metadata: { channel: Channel }): Promise<void> {
  const recent = await prisma.auditLog.count({ where: { userId, action, createdAt: { gt: new Date(Date.now() - 3_600_000) } } });
  if (recent >= CALLS_PER_HOUR) throw new NoticeError("Muitas tentativas na última hora. Tente de novo mais tarde.");
  await audit({ action, userId, metadata, ...meta });
}

const done = <T>(message: string, data?: T): FormState<T> => {
  revalidatePath(PATH);
  revalidatePath("/configuracoes/privacidade");
  return success(message, data);
};

// ───── Celular e computador ─────

/** Chamada pelo próprio navegador, depois que a pessoa permite os avisos. */
export async function addPushDeviceAction(fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = subscriptionSchema.safeParse({ endpoint: str(fd, "endpoint"), p256dh: str(fd, "p256dh"), auth: str(fd, "auth"), label: str(fd, "label") });
  if (!parsed.success) return fail("O navegador não informou o endereço para os avisos. Recarregue a página e tente de novo.");
  try {
    const meta = await requestMeta();
    await grantNoticeConsent(user.id, "push", bool(fd, "consent"), meta);
    await addDevice(user.id, parsed.data, meta);
    return done("Avisos ligados neste aparelho.");
  } catch (err) {
    return handled(err);
  }
}

export async function removePushDeviceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const endpoint = str(fd, "endpoint");
    await removeDevice(user.id, endpoint ? { endpoint } : { id: str(fd, "id") }, await requestMeta());
    return done("Aparelho desligado.");
  } catch (err) {
    return handled(err);
  }
}

const testResult = (outcome: SendOutcome | { kind: "tomorrow"; message: string }, ok: string): FormState => {
  if (outcome.kind === "ok") return done(ok);
  revalidatePath(PATH);
  return fail(outcome.message);
};

export async function testPushDeviceAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await countCall(user.id, "notice.test", await requestMeta(), { channel: "push" });
    return testResult(await testDevice(user.id, str(fd, "id")), "Teste enviado. Ele deve aparecer em alguns segundos.");
  } catch (err) {
    return handled(err);
  }
}

// ───── E-mail ─────

export async function connectEmailNoticesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await connectEmailNotices(user.id, str(fd, "profileId"), { consent: bool(fd, "consent") }, await requestMeta());
    return done("Avisos por e-mail ligados.");
  } catch (err) {
    return handled(err);
  }
}

const testItem = (): NoticeItem => ({
  id: "teste",
  kind: null,
  title: "Farol: teste de aviso",
  body: "Funcionou. É assim que os avisos chegam por aqui.",
  createdAt: new Date(),
  profile: null,
});

/** O endereço do teste é o da própria tela: não existe um aviso para abrir. */
const testLinks = (text: string) => text.replaceAll("/notificacoes/abrir/teste", PATH);

export async function testChannelAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const channel = str(fd, "channel");
  try {
    if (channel !== "email" && channel !== "telegram") throw new NoticeError("Canal desconhecido.");
    await countCall(user.id, "notice.test", await requestMeta(), { channel });
    const { rules, discreet, available } = await noticeState(user.id);
    if (!available.has(channel)) throw new NoticeError("Ligue este canal antes de testar.");
    const appUrl = env().APP_URL.replace(/\/+$/, "");
    if (channel === "telegram") return testResult(await sendToTelegram(user.id, testLinks(telegramHtml([testItem()], { discreet, appUrl }))), "Teste enviado. Confira a conversa com o seu bot.");
    const text = emailText([testItem()], { digest: false, discreet, appUrl, timeZone: rules.timeZone, now: new Date() });
    return testResult(await sendNoticeEmail(user.id, { id: `teste-${randomToken(9)}`, subject: text.subject, body: testLinks(text.body) }), `Teste enviado para ${user.email}.`);
  } catch (err) {
    return handled(err);
  }
}

// ───── Telegram ─────

export async function connectTelegramAction(_prev: FormState<{ link: string }>, fd: FormData): Promise<FormState<{ link: string }>> {
  const user = await requireUser();
  try {
    const meta = await requestMeta();
    await countCall(user.id, "notice.test", meta, { channel: "telegram" });
    const link = await connectBot(user.id, str(fd, "token"), { consent: bool(fd, "consent") }, meta);
    return done("Bot reconhecido. Agora abra a conversa com ele.", { link });
  } catch (err) {
    return handled(err, { consent: bool(fd, "consent") });
  }
}

export async function newTelegramLinkAction(_prev: FormState<{ link: string }>): Promise<FormState<{ link: string }>> {
  const user = await requireUser();
  try {
    return done("Link novo, válido por 30 minutos.", { link: await newLink(user.id) });
  } catch (err) {
    return handled(err);
  }
}

export async function confirmTelegramAction(_prev: FormState): Promise<FormState> {
  const user = await requireUser();
  try {
    const meta = await requestMeta();
    await countCall(user.id, "notice.test", meta, { channel: "telegram" });
    await confirmChat(user.id, meta);
    return done("Telegram conectado. O bot acabou de mandar uma mensagem.");
  } catch (err) {
    return handled(err);
  }
}

/** Desliga um canal inteiro e apaga o que ele guardava. */
export async function disconnectChannelAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const channel = str(fd, "channel");
  if (!isChannel(channel)) return fail("Canal desconhecido.");
  try {
    await revokeNoticeConsent(user.id, channel, await requestMeta());
    return done(`Avisos por ${channel === "push" ? "celular e computador" : CHANNEL_LABELS[channel]} desligados.`);
  } catch (err) {
    return handled(err);
  }
}

// ───── Assuntos e horários ─────

/** Cada assunto traz um campo `canal:<assunto>` por canal marcado. */
function readChoices(fd: FormData): Choices {
  return Object.fromEntries(OUTSIDE_KINDS.map((k) => [k, strList(fd, `canal:${k}`).filter(isChannel)]));
}

const time = z.number({ error: "Informe um horário." }).int().min(0).max(1439);
const settingsSchema = z
  .object({
    emailMode: z.enum(["digest", "now"]),
    digestMinutes: time,
    quiet: z.boolean(),
    quietFrom: time.nullable(),
    quietTo: time.nullable(),
    timeZone: z.string().refine(isTimeZone, "Escolha um fuso da lista."),
    discreet: z.boolean(),
    searchReport: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.quiet) return;
    if (v.quietFrom === null) ctx.addIssue({ code: "custom", path: ["quietFrom"], message: "Informe um horário." });
    if (v.quietTo === null) ctx.addIssue({ code: "custom", path: ["quietTo"], message: "Informe um horário." });
    if (v.quietFrom !== null && v.quietFrom === v.quietTo) ctx.addIssue({ code: "custom", path: ["quietTo"], message: "O fim precisa ser diferente do começo." });
  });

export async function saveNoticeSettingsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = {
    emailMode: str(fd, "emailMode") || "digest",
    digestMinutes: parseTimeInput(str(fd, "digestAt")),
    quiet: bool(fd, "quiet"),
    quietFrom: parseTimeInput(str(fd, "quietFrom")),
    quietTo: parseTimeInput(str(fd, "quietTo")),
    timeZone: str(fd, "timeZone"),
    discreet: bool(fd, "discreet"),
    searchReport: bool(fd, "searchReport"),
  };
  const choices = readChoices(fd);
  const values = echoValues({ ...raw, choices, digestAt: str(fd, "digestAt"), quietFrom: str(fd, "quietFrom"), quietTo: str(fd, "quietTo") }, [], fd);
  const parsed = settingsSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  try {
    const { quiet, ...settings } = parsed.data;
    const meta = await requestMeta();
    await saveChoices(user.id, null, choices, meta);
    await saveNoticeSettings(user.id, { ...settings, ...(quiet ? {} : { quietFrom: null, quietTo: null }) }, meta);
    return done("Avisos salvos.");
  } catch (err) {
    return handled(err, values);
  }
}

/** Assuntos de um perfil: os próprios ou os mesmos da conta. */
export async function saveProfileNoticesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const choices = readChoices(fd);
  const values = { choices, own: bool(fd, "own") };
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const meta = await requestMeta();
    if (bool(fd, "own")) await saveChoices(user.id, profile.id, choices, meta);
    else await clearProfileChoices(user.id, profile.id, meta);
    return done(bool(fd, "own") ? `Avisos de ${profile.label} salvos.` : `${profile.label} segue as escolhas da conta.`);
  } catch (err) {
    return handled(err, values);
  }
}
