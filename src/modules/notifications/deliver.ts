import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { sha256Hex } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { utcTimestamp } from "@/lib/sql";
import type { NoticeStatus } from "@/generated/prisma/enums";
import { CHANNEL_LABELS, isChannel, type Channel } from "./catalog";
import { emailText, lifetime, pushText, telegramHtml, type NoticeItem } from "./compose";
import { sendNoticeEmail } from "./email";
import type { SendOutcome } from "./errors";
import { nextAt } from "./plan";
import { sendPush } from "./push/service";
import { notify } from "./service";
import { noticeState, type NoticeState } from "./settings";
import { sendToTelegram } from "./telegram/service";

/**
 * Entrega do que está na fila. Cada grupo (uma conta, um canal) é reservado no banco, então duas execuções
 * não mandam o mesmo aviso. O que falha tenta de novo sozinho; o que a pessoa já leu no Farol não sai.
 */

const LEASE_MS = 3 * 60_000;
const MAX_ATTEMPTS = 4;
/** Minutos até a próxima tentativa, conforme quantas já houve. */
const RETRY_MINUTES = [5, 30, 120];
/** Avisos por canal em 24 horas. Protege a pessoa de uma enxurrada e o Gmail dela do limite diário. */
const DAILY_MAX: Record<Channel, number> = { push: 60, telegram: 60, email: 20 };
/** Com mais do que isto esperando ao mesmo tempo, vai um aviso só com a lista. */
const SEPARATE_MAX = 3;
const DAY_MS = 86_400_000;

export interface DeliveryTick {
  sent: number;
  failed: number;
  skipped: number;
}

interface Claimed {
  id: string;
  digest: boolean;
  attempts: number;
  createdAt: Date;
  notification: { id: string; profileId: string | null; kind: string | null; title: string; body: string; readAt: Date | null; createdAt: Date };
}

async function claim(userId: string, channel: string, now: Date): Promise<Claimed[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "NoticeDelivery" SET "status" = 'SENDING', "leaseUntil" = ${utcTimestamp(new Date(now.getTime() + LEASE_MS))}, "attempts" = "attempts" + 1
    WHERE "id" IN (
      SELECT "id" FROM "NoticeDelivery"
      WHERE "userId" = ${userId} AND "channel" = ${channel} AND "status" = 'PENDING' AND "notBefore" <= ${utcTimestamp(now)}
      ORDER BY "createdAt" ASC
      LIMIT 100
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;
  if (!rows.length) return [];
  return prisma.noticeDelivery.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    orderBy: { createdAt: "asc" },
    select: { id: true, digest: true, attempts: true, createdAt: true, notification: { select: { id: true, profileId: true, kind: true, title: true, body: true, readAt: true, createdAt: true } } },
  });
}

const settle = (rows: Claimed[], status: NoticeStatus, error: string | null, extra: { notBefore?: Date; digest?: boolean; attempts?: number; sentAt?: Date } = {}) =>
  prisma.noticeDelivery.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: "SENDING" }, data: { status, error: error?.slice(0, 300) ?? null, leaseUntil: null, ...extra } });

/** Avisa, dentro do Farol e pelos outros canais, que um canal parou. No máximo uma vez por dia. */
const channelLost = (userId: string, channel: Channel, title: string, body: string, now: Date) =>
  notify({ userId, kind: "connection", title, body: body.slice(0, 600), link: "/configuracoes/notificacoes", dedupeKey: `canal:${channel}:${now.toISOString().slice(0, 10)}` });

async function deliverGroup(userId: string, channel: Channel, rows: Claimed[], tick: DeliveryTick, now: Date): Promise<void> {
  const state = await noticeState(userId);
  const skip = async (list: Claimed[], reason: string) => {
    if (!list.length) return;
    await settle(list, "SKIPPED", reason);
    tick.skipped += list.length;
  };
  if (!state.available.has(channel)) return skip(rows, "O canal não está ligado.");

  const profiles = await prisma.profile.findMany({ where: { userId }, select: { id: true, label: true } });
  const labels = new Map(profiles.map((p) => [p.id, p.label]));
  const itemOf = ({ notification: n }: Claimed): NoticeItem => ({ ...n, profile: profiles.length > 1 && n.profileId ? (labels.get(n.profileId) ?? null) : null });

  const seen = rows.filter((r) => r.notification.readAt);
  const late = rows.filter((r) => !r.notification.readAt && lifetime(itemOf(r), now) === 0);
  await skip(seen, "Você já tinha lido no Farol.");
  await skip(late, "O aviso perdeu a validade antes de sair.");
  let due = rows.filter((r) => !seen.includes(r) && !late.includes(r));
  if (!due.length) return;

  const recent = await prisma.noticeDelivery.count({ where: { userId, channel, digest: false, status: "SENT", sentAt: { gt: new Date(now.getTime() - DAY_MS) } } });
  if (recent >= DAILY_MAX[channel]) {
    const extra = due.filter((r) => !r.digest);
    due = due.filter((r) => r.digest);
    if (channel === "email" && extra.length)
      await settle(extra, "PENDING", "Muitos e-mails hoje: este vai no resumo.", { digest: true, attempts: 0, notBefore: nextAt(state.rules.digestMinutes, state.rules.timeZone, now) });
    else await skip(extra, `Mais de ${DAILY_MAX[channel]} avisos em 24 horas: este ficou só no Farol.`);
  }

  const digest = due.filter((r) => r.digest);
  const direct = due.filter((r) => !r.digest);
  const groups = [...(digest.length ? [digest] : []), ...(direct.length > SEPARATE_MAX ? [direct] : direct.map((r) => [r]))];
  for (const group of groups) await sendGroup(userId, channel, group, group.map(itemOf), state, tick, now);
}

async function sendGroup(userId: string, channel: Channel, rows: Claimed[], items: NoticeItem[], state: NoticeState, tick: DeliveryTick, now: Date): Promise<void> {
  const { discreet, rules } = state;
  const appUrl = env().APP_URL.replace(/\/+$/, "");
  let outcome: SendOutcome | { kind: "tomorrow"; message: string };
  if (channel === "push") {
    const push = await sendPush(userId, pushText(items, { discreet, now }), now);
    outcome = push.outcome;
    if (push.lost.length)
      await channelLost(
        userId,
        channel,
        "Um aparelho parou de receber avisos",
        `${push.lost.join(", ")}: o navegador não aceita mais os avisos do Farol. Para voltar a receber, abra o Farol nesse aparelho e ligue de novo.`,
        now,
      );
  } else if (channel === "telegram") outcome = await sendToTelegram(userId, telegramHtml(items, { discreet, appUrl }));
  else {
    // O mesmo grupo sempre leva o mesmo número: o script reconhece um pedido repetido e não manda duas vezes.
    const id = `aviso-${sha256Hex(rows.map((r) => r.id).sort().join()).slice(0, 40)}`;
    outcome = await sendNoticeEmail(userId, { id, ...emailText(items, { digest: rows[0]!.digest, discreet, appUrl, timeZone: rules.timeZone, now }) });
  }

  switch (outcome.kind) {
    case "ok":
      await settle(rows, "SENT", null, { sentAt: new Date() });
      tick.sent += rows.length;
      return;
    case "tomorrow":
      await settle(rows, "PENDING", outcome.message, { attempts: 0, notBefore: new Date(now.getTime() + DAY_MS / 2) });
      return;
    case "retry": {
      const tried = Math.max(...rows.map((r) => r.attempts));
      if (tried < MAX_ATTEMPTS) await settle(rows, "PENDING", outcome.message, { notBefore: new Date(now.getTime() + RETRY_MINUTES[tried - 1]! * 60_000) });
      else {
        await settle(rows, "FAILED", outcome.message);
        tick.failed += rows.length;
      }
      return;
    }
    case "gone":
    case "refused":
      await settle(rows, "FAILED", outcome.message);
      tick.failed += rows.length;
      // No push, os aparelhos perdidos já foram avisados acima.
      if (channel !== "push") await channelLost(userId, channel, `Os avisos por ${channel === "email" ? "e-mail" : CHANNEL_LABELS[channel]} pararam`, `${outcome.message} Confira em Configurações › Avisos fora do Farol.`, now);
  }
}

/** Manda o que já pode sair, de uma conta ou de todas. */
export async function deliverDue(opts: { deadline: number; userId?: string }): Promise<DeliveryTick> {
  const tick: DeliveryTick = { sent: 0, failed: 0, skipped: 0 };
  const mine = opts.userId ? { userId: opts.userId } : {};
  // A execução anterior caiu no meio: volta para a fila, ou desiste se já tentou o bastante.
  const stuck = { ...mine, status: "SENDING", leaseUntil: { lt: new Date() } } as const;
  await prisma.noticeDelivery.updateMany({ where: { ...stuck, attempts: { gte: MAX_ATTEMPTS } }, data: { status: "FAILED", error: "O envio foi interrompido.", leaseUntil: null } });
  await prisma.noticeDelivery.updateMany({ where: stuck, data: { status: "PENDING", leaseUntil: null } });

  while (Date.now() < opts.deadline - 15_000) {
    const now = new Date();
    const next = await prisma.noticeDelivery.findFirst({ where: { ...mine, status: "PENDING", notBefore: { lte: now } }, orderBy: { notBefore: "asc" }, select: { userId: true, channel: true } });
    if (!next) break;
    const rows = await claim(next.userId, next.channel, now);
    // Outra execução reservou primeiro.
    if (!rows.length) continue;
    try {
      if (isChannel(next.channel)) await deliverGroup(next.userId, next.channel, rows, tick, now);
      else await settle(rows, "SKIPPED", "Canal desconhecido.");
    } catch (err) {
      // Fica reservado até o prazo vencer e então tenta de novo.
      logger.error({ err, channel: next.channel }, "falha ao entregar avisos");
    }
  }
  return tick;
}
