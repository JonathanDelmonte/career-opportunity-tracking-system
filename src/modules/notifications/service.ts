import { after } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { typeOf, type NoticeKind } from "./catalog";
import { planDeliveries, type PlannedDelivery } from "./plan";
import { noticeState, profileChoices } from "./settings";

export type { NoticeKind, NotificationType } from "./catalog";

export interface NoticeInput {
  userId: string;
  profileId?: string | null;
  kind: NoticeKind;
  title: string;
  body: string;
  link?: string;
  /** Um mesmo fato gera um aviso só: a segunda vez com a mesma chave não cria nada. */
  dedupeKey?: string;
  /** false: fica só dentro do Farol, mesmo com canais ligados. */
  outside?: boolean;
}

/** Por onde e quando o aviso sai. Nunca impede o aviso dentro do Farol. */
async function plan(input: NoticeInput, now: Date): Promise<PlannedDelivery[]> {
  if (input.outside === false) return [];
  try {
    const state = await noticeState(input.userId);
    if (!state.available.size) return [];
    // Dados de adolescente sem a autorização do responsável não saem do Farol (LGPD, art. 14).
    if (input.profileId && (await minorWithoutGuardian(input.profileId))) return [];
    const profile = input.profileId ? await profileChoices(input.profileId) : null;
    return planDeliveries({ kind: input.kind, account: state.choices, profile, available: state.available, rules: state.rules, now });
  } catch (err) {
    logger.error({ err, kind: input.kind }, "falha ao planejar o aviso fora do Farol");
    return [];
  }
}

/** Cria o aviso dentro do Farol e coloca na fila o que vai por fora. Devolve nulo se ele já existia. */
export async function notify(input: NoticeInput): Promise<string | null> {
  const { userId, dedupeKey } = input;
  if (dedupeKey && (await prisma.notification.count({ where: { userId, dedupeKey } }))) return null;
  const planned = await plan(input, new Date());
  try {
    const { id } = await prisma.notification.create({
      data: {
        userId,
        profileId: input.profileId ?? null,
        type: typeOf(input.kind),
        kind: input.kind,
        dedupeKey: dedupeKey ?? null,
        title: input.title,
        body: input.body,
        link: input.link ?? null,
        ...(planned.length ? { deliveries: { create: planned.map((p) => ({ userId, ...p })) } } : {}),
      },
      select: { id: true },
    });
    if (planned.length) deliverSoon(userId);
    return id;
  } catch (err) {
    if (dedupeKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
    throw err;
  }
}

/** Contas com uma entrega já marcada para depois desta resposta. */
const marked = new Set<string>();

/**
 * Manda logo depois da resposta, sem esperar a próxima rodada do agendador. Fora de uma requisição (linha
 * de comando) não há "depois": aí fica para a rodada.
 */
function deliverSoon(userId: string): void {
  if (marked.has(userId)) return;
  try {
    after(async () => {
      marked.delete(userId);
      try {
        const { deliverDue } = await import("./deliver");
        await deliverDue({ userId, deadline: Date.now() + 45_000 });
      } catch (err) {
        logger.error({ err }, "falha ao entregar avisos");
      }
    });
    marked.add(userId);
  } catch {
    // Sem requisição em andamento.
  }
}

export async function listNotifications(userId: string, opts: { unreadOnly?: boolean; take?: number } = {}) {
  return prisma.notification.findMany({
    where: { userId, ...(opts.unreadOnly ? { readAt: null } : {}) },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 50,
    select: { id: true, profileId: true, type: true, title: true, body: true, link: true, readAt: true, createdAt: true },
  });
}

export async function getNotification(userId: string, id: string) {
  return prisma.notification.findFirst({ where: { id, userId } });
}

export async function unreadCount(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

export async function markRead(userId: string, id: string) {
  await prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
}

export async function markAllRead(userId: string) {
  await prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}
