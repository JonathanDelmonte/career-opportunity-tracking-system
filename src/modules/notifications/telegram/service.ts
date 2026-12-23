import "server-only";
import { decryptField, encryptField, randomToken, safeEqual, sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { grantNoticeConsent } from "../consent";
import { telegramChatContext, telegramTokenContext } from "../crypto-context";
import { NoticeError, type SendOutcome } from "../errors";
import { callTelegram, sendTelegram, TOKEN_PATTERN, type TelegramUpdate } from "./client";

/** Liga um bot do Telegram da própria pessoa e a conversa dela com ele. */

const CODE_MS = 30 * 60_000;

export const getTelegram = (userId: string) => prisma.telegramLink.findUnique({ where: { userId } });

/** Confere o token no Telegram e devolve o link que abre a conversa com o código desta conta. */
export async function connectBot(userId: string, rawToken: string, opts: { consent: boolean }, meta: RequestMeta): Promise<string> {
  const token = rawToken.trim();
  if (!TOKEN_PATTERN.test(token)) throw new NoticeError("O token do BotFather tem números, dois-pontos e uma sequência longa, como 123456789:AAE…");
  const me = await callTelegram<{ id: number; username?: string; is_bot?: boolean }>(token, "getMe");
  if (!me.ok) throw new NoticeError(me.status === 401 || me.status === 404 ? "O Telegram não reconheceu este token. Confira se ele foi copiado inteiro." : "O Telegram não respondeu agora. Tente de novo em um minuto.");
  if (!me.result.username) throw new NoticeError("O Telegram não informou o nome deste bot. Confira se o token é de um bot.");
  await grantNoticeConsent(userId, "telegram", opts.consent, meta);
  const data = { botId: String(me.result.id), botUsername: me.result.username, tokenEnc: encryptField(token, telegramTokenContext(userId)), chatEnc: null, status: "pending", lastError: null };
  await prisma.telegramLink.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  await audit({ action: "notice.telegram.connect", userId, entityType: "telegramLink", entityId: userId, ...meta });
  return newLink(userId);
}

/** Link t.me com um código que só vale para esta conta, por meia hora. */
export async function newLink(userId: string): Promise<string> {
  const link = await getTelegram(userId);
  if (!link) throw new NoticeError("Cole o token do bot primeiro.");
  const code = randomToken(24);
  await prisma.telegramLink.update({ where: { userId }, data: { codeHash: sha256Hex(code), codeExpiresAt: new Date(Date.now() + CODE_MS) } });
  return `https://t.me/${link.botUsername}?start=${code}`;
}

/**
 * Procura a mensagem "/start <código>" entre as que o bot recebeu. As outras são descartadas sem leitura:
 * só interessa a conversa que trouxe o código desta conta.
 */
export async function confirmChat(userId: string, meta: RequestMeta, now = new Date()): Promise<void> {
  const link = await getTelegram(userId);
  if (!link) throw new NoticeError("Cole o token do bot primeiro.");
  if (!link.codeHash || !link.codeExpiresAt || link.codeExpiresAt <= now) throw new NoticeError("O link venceu. Gere outro e toque em Iniciar na conversa.");
  const token = decryptField(link.tokenEnc, telegramTokenContext(userId));
  let offset = 0;
  let chatId: number | null = null;
  for (let page = 0; page < 5; page++) {
    const updates = await callTelegram<TelegramUpdate[]>(token, "getUpdates", { offset, limit: 100, timeout: 0, allowed_updates: ["message"] });
    if (!updates.ok) {
      if (updates.status === 409) throw new NoticeError("Este bot já está ligado a outro serviço (webhook). Crie um bot só para o Farol.");
      throw new NoticeError("O Telegram não respondeu agora. Tente de novo em um minuto.");
    }
    if (!updates.result.length) break;
    offset = updates.result.at(-1)!.update_id + 1;
    for (const u of updates.result) {
      const code = /^\/start\s+([A-Za-z0-9_-]{10,64})$/.exec(u.message?.text ?? "")?.[1];
      if (code && u.message?.chat?.type === "private" && safeEqual(sha256Hex(code), link.codeHash)) chatId = u.message.chat.id;
    }
  }
  if (chatId === null) throw new NoticeError("Ainda não chegou nada. Abra a conversa pelo link, toque em Iniciar e confirme aqui de novo.");
  await prisma.telegramLink.update({ where: { userId }, data: { chatEnc: encryptField(String(chatId), telegramChatContext(userId)), codeHash: null, codeExpiresAt: null, status: "ok", lastError: null } });
  await audit({ action: "notice.telegram.link", userId, entityType: "telegramLink", entityId: userId, ...meta });
  await sendTelegram(token, String(chatId), "<b>Farol conectado</b>\nOs avisos que você escolher chegam por aqui.");
}

export async function sendToTelegram(userId: string, html: string): Promise<SendOutcome> {
  const link = await getTelegram(userId);
  if (!link?.chatEnc) return { kind: "gone", message: "O Telegram não está conectado." };
  const outcome = await sendTelegram(decryptField(link.tokenEnc, telegramTokenContext(userId)), decryptField(link.chatEnc, telegramChatContext(userId)), html);
  await prisma.telegramLink.updateMany({
    where: { userId },
    data: outcome.kind === "ok" ? { lastSentAt: new Date(), lastError: null, status: "ok" } : { lastError: outcome.message, ...(outcome.kind === "gone" ? { status: "error" } : {}) },
  });
  return outcome;
}
