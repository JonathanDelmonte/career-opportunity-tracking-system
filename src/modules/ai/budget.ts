import "server-only";
import { prisma } from "@/lib/db";
import { getAiSettings } from "./settings";

/**
 * Limite de gasto mensal (mês UTC). Antes de cada chamada paga, o pior caso (entrada estimada e
 * saída máxima pelo preço do modelo) é reservado numa transação com trava por conta: duas tarefas
 * ao mesmo tempo nunca passam juntas do limite. Ao terminar, a reserva vira o custo real.
 */

/** Reservas de chamadas que caíram no meio (sem registro de término) deixam de contar depois disso. */
const STALE_RESERVATION_MS = 15 * 60_000;

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function nextMonthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

export interface MonthUsage {
  spentMicroUsd: number;
  reservedMicroUsd: number;
  limitMicroUsd: number;
  calls: number;
}

type Db = Pick<typeof prisma, "aiCall">;

async function usageWith(db: Db, userId: string, now: Date) {
  const [spent, reserved] = await Promise.all([
    db.aiCall.aggregate({ where: { userId, createdAt: { gte: monthStart(now) } }, _sum: { costMicroUsd: true }, _count: { _all: true } }),
    db.aiCall.aggregate({
      where: { userId, status: "running", createdAt: { gte: new Date(now.getTime() - STALE_RESERVATION_MS) } },
      _sum: { reservedMicroUsd: true },
    }),
  ]);
  return { spent: spent._sum.costMicroUsd ?? 0, reserved: reserved._sum.reservedMicroUsd ?? 0, calls: spent._count._all };
}

export async function monthUsage(userId: string, now = new Date()): Promise<MonthUsage> {
  const [u, settings] = await Promise.all([usageWith(prisma, userId, now), getAiSettings(userId)]);
  return { spentMicroUsd: u.spent, reservedMicroUsd: u.reserved, limitMicroUsd: settings.monthlyLimitMicroUsd, calls: u.calls };
}

export interface CallStart {
  userId: string;
  profileId: string | null;
  taskId: string | null;
  task: string;
  provider: string;
  model: string;
  /** Custo máximo possível desta chamada (0 nos planos gratuitos). */
  worstCaseMicroUsd: number;
  free: boolean;
}

export type Reservation = { ok: true; callId: string } | { ok: false; spentMicroUsd: number; limitMicroUsd: number };

/** Registra a chamada e reserva o pior caso no limite do mês; recusa se não couber. */
export async function reserveCall(start: CallStart, now = new Date()): Promise<Reservation> {
  const data = {
    userId: start.userId,
    profileId: start.profileId,
    taskId: start.taskId,
    task: start.task,
    provider: start.provider,
    model: start.model,
    status: "running",
    free: start.free,
    reservedMicroUsd: start.free ? 0 : start.worstCaseMicroUsd,
  };
  if (start.free || start.worstCaseMicroUsd <= 0) {
    const call = await prisma.aiCall.create({ data, select: { id: true } });
    return { ok: true, callId: call.id };
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-budget:${start.userId}`}))`;
    const settings = await tx.aiSettings.findUnique({ where: { userId: start.userId }, select: { monthlyLimitMicroUsd: true } });
    const limit = settings?.monthlyLimitMicroUsd ?? (await getAiSettings(start.userId)).monthlyLimitMicroUsd;
    const u = await usageWith(tx, start.userId, now);
    if (u.spent + u.reserved + start.worstCaseMicroUsd > limit) return { ok: false as const, spentMicroUsd: u.spent, limitMicroUsd: limit };
    const call = await tx.aiCall.create({ data, select: { id: true } });
    return { ok: true as const, callId: call.id };
  });
}

export interface CallEnd {
  status: "ok" | "error";
  errorKind?: string | null;
  error?: string | null;
  inputTokens: number;
  outputTokens: number;
  costMicroUsd: number;
  servedModels: string[];
  latencyMs: number;
}

/** Fecha a chamada: grava tokens e custo real e libera a reserva. */
export async function finishCall(callId: string, end: CallEnd): Promise<void> {
  await prisma.aiCall.update({
    where: { id: callId },
    data: {
      status: end.status,
      errorKind: end.errorKind ?? null,
      error: end.error?.slice(0, 300) ?? null,
      inputTokens: Math.max(0, Math.round(end.inputTokens)),
      outputTokens: Math.max(0, Math.round(end.outputTokens)),
      costMicroUsd: Math.max(0, Math.round(end.costMicroUsd)),
      servedModels: end.servedModels.slice(0, 5),
      latencyMs: Math.round(end.latencyMs),
      reservedMicroUsd: 0,
      finishedAt: new Date(),
    },
  });
}
