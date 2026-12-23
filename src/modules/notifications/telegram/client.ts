import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";
import type { SendOutcome } from "../errors";

/**
 * API de bots do Telegram (https://core.telegram.org/bots/api). O bot é da própria pessoa, criado no
 * @BotFather. O token vai no endereço, então nenhum erro daqui leva o endereço junto.
 */

export const TOKEN_PATTERN = /^\d{5,20}:[A-Za-z0-9_-]{30,60}$/;
const TIMEOUT_MS = 12_000;

const Envelope = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error_code: z.number().optional(),
  description: z.string().optional(),
  parameters: z.object({ retry_after: z.number().optional() }).optional(),
});

export type TelegramReply<T> = { ok: true; result: T } | { ok: false; status: number; description: string; retryAfter: number | null };

export async function callTelegram<T>(token: string, method: string, params: Record<string, unknown> = {}): Promise<TelegramReply<T>> {
  const base = (env().TELEGRAM_API_URL ?? "https://api.telegram.org").replace(/\/+$/, "");
  try {
    const res = await fetch(`${base}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const parsed = Envelope.safeParse(await res.json().catch(() => null));
    if (!parsed.success) return { ok: false, status: res.status, description: "resposta fora do formato", retryAfter: null };
    if (parsed.data.ok) return { ok: true, result: parsed.data.result as T };
    return { ok: false, status: parsed.data.error_code ?? res.status, description: parsed.data.description ?? "", retryAfter: parsed.data.parameters?.retry_after ?? null };
  } catch {
    return { ok: false, status: 0, description: "sem resposta", retryAfter: null };
  }
}

export interface TelegramUpdate {
  update_id: number;
  message?: { text?: string; chat?: { id: number; type?: string } };
}

export async function sendTelegram(token: string, chatId: string, html: string): Promise<SendOutcome> {
  const reply = await callTelegram(token, "sendMessage", { chat_id: Number(chatId), text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
  if (reply.ok) return { kind: "ok" };
  if (reply.status === 401 || reply.status === 404) return { kind: "gone", message: "O Telegram não reconhece mais o token do bot." };
  if (reply.status === 403 || /chat not found/i.test(reply.description)) return { kind: "gone", message: "A conversa com o bot foi apagada ou bloqueada no Telegram." };
  if (reply.status === 0 || reply.status === 429 || reply.status >= 500) return { kind: "retry", message: reply.status === 429 ? "O Telegram pediu para esperar." : "O Telegram não respondeu." };
  return { kind: "refused", message: "O Telegram recusou a mensagem." };
}
