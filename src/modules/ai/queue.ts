import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { AiTask, AiTaskType, Prisma } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { SOURCES_WITHOUT_AD } from "@/modules/opportunities/ad-text";
import { refreshStaleMatches } from "@/modules/opportunities/evaluations";
import type { AiTaskKind } from "./catalog";
import { aiAccess } from "./consent";
import { AiAccessError, AiTaskError } from "./errors";
import { AiFailedError, AiRetryLaterError } from "./gateway";
import { utcDayStart } from "./quotas";
import { runTaskHandler } from "./tasks";

/**
 * Fila das tarefas de IA. O pedido grava a tarefa e ela roda logo em seguida, depois da resposta
 * (after()); se nenhum provedor puder atender (limite por minuto, instabilidade), a tarefa volta
 * para a fila com espera crescente e o agendador tenta de novo. Quando ninguém chegou a trabalhar no
 * pedido (cota esgotada, servidor desligado), esperar não custa nada, e a tarefa fica até dois dias na
 * fila. Uma reserva de tempo (lease) impede que duas execuções peguem a mesma tarefa; se a execução cair
 * no meio, a reserva vence e a tarefa é retomada.
 */

export const TASK_KIND: Record<AiTaskType, AiTaskKind> = {
  MATCH_ANALYSIS: "analysis",
  TAILORED_RESUME: "documents",
  COVER_LETTER: "documents",
  SEARCH_TERMS: "terms",
  ANSWER_DRAFT: "answers",
  FORM_ANSWERS: "answers",
  EVENT_EXTRACTION: "events",
  MARKET_REPORT: "market",
};

export { TASK_LABELS } from "./catalog";

/** Duração de uma execução: na Vercel, a função para em 300 s (maxDuration); num servidor próprio, um modelo local pode precisar de mais. */
export const taskWindowMs = () => (env().ON_VERCEL ? 280_000 : 15 * 60_000);
const leaseMs = () => taskWindowMs() + 80_000;
export const MAX_ATTEMPTS = 5;
export const PATIENCE_MS = 2 * 86_400_000;
/** Pedidos manuais por hora, por conta (protege o limite de gasto e os limites dos provedores). */
export const MANUAL_PER_HOUR = 60;
const AUTO_WINDOW_MS = 7 * 86_400_000;
/** Espera curta que ainda vale fazer dentro da mesma execução (ex.: limite por minuto do plano gratuito). */
const INLINE_WAIT_MS = 45_000;

const ACTIVE: AiTask["status"][] = ["QUEUED", "RUNNING"];

export interface EnqueueInput {
  userId: string;
  profileId: string;
  type: AiTaskType;
  matchId?: string | null;
  params?: Record<string, unknown>;
  origin?: "MANUAL" | "AUTO";
  /** Identifica pedidos repetidos (mesma vaga, mesma pergunta...). */
  dedupe?: string;
}

/** Grava a tarefa (ou devolve a que já está na fila para o mesmo pedido). */
export async function enqueueTask(input: EnqueueInput, meta?: RequestMeta): Promise<{ id: string; existing: boolean }> {
  const profile = await prisma.profile.findFirst({ where: { id: input.profileId, userId: input.userId }, select: { id: true } });
  if (!profile) throw new AiTaskError("Perfil não encontrado.");
  const access = await aiAccess(input.userId, input.profileId);
  if (!access.ok) throw new AiAccessError(access.message, access.reason);

  const key = `${input.type}:${input.matchId ?? ""}:${input.dedupe ?? ""}`;
  const existing = await prisma.aiTask.findFirst({
    where: { profileId: input.profileId, type: input.type, status: { in: ACTIVE }, params: { path: ["_key"], equals: key } },
    select: { id: true },
  });
  if (existing) return { id: existing.id, existing: true };

  const origin = input.origin ?? "MANUAL";
  if (origin === "MANUAL") {
    const recent = await prisma.aiTask.count({ where: { userId: input.userId, origin: "MANUAL", createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
    if (recent >= MANUAL_PER_HOUR) throw new AiTaskError(`Limite de ${MANUAL_PER_HOUR} pedidos de IA por hora atingido. Tente de novo em alguns minutos.`);
  }
  const task = await prisma.aiTask.create({
    data: {
      userId: input.userId,
      profileId: input.profileId,
      type: input.type,
      origin,
      matchId: input.matchId ?? null,
      params: { ...(input.params ?? {}), _key: key } as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  if (meta) {
    await audit({
      action: "ai.task.create",
      userId: input.userId,
      profileId: input.profileId,
      entityType: "aiTask",
      entityId: task.id,
      metadata: { type: input.type, origin },
      ...meta,
    });
  }
  return { id: task.id, existing: false };
}

/** Reserva a tarefa para esta execução, se ela estiver vencida e livre. */
async function claim(id: string): Promise<AiTask | null> {
  const now = new Date();
  const { count } = await prisma.aiTask.updateMany({
    where: {
      id,
      OR: [
        { status: "QUEUED", nextAttemptAt: { lte: now } },
        { status: "RUNNING", leaseUntil: { lt: now } },
      ],
    },
    data: { status: "RUNNING", leaseUntil: new Date(now.getTime() + leaseMs()), attempts: { increment: 1 }, startedAt: now },
  });
  if (!count) return null;
  return prisma.aiTask.findUnique({ where: { id } });
}

async function finish(id: string, status: "DONE" | "FAILED" | "CANCELED", data: { result?: Prisma.InputJsonValue; error?: string | null }) {
  await prisma.aiTask.update({
    where: { id },
    data: { status, result: data.result, error: data.error ?? null, finishedAt: new Date(), leaseUntil: null },
  });
}

type Outcome = { kind: "done" } | { kind: "retry"; waitMs: number };

async function execute(task: AiTask, deadline: number): Promise<Outcome> {
  if (task.attempts > MAX_ATTEMPTS) {
    await finish(task.id, "FAILED", { error: "Não foi possível concluir depois de várias tentativas." });
    return { kind: "done" };
  }
  const access = await aiAccess(task.userId, task.profileId);
  if (!access.ok) {
    // Sem provedor em uso, a pessoa pode reativar um e tentar de novo; sem autorização, a tarefa acabou.
    await finish(task.id, access.reason === "no_provider" ? "FAILED" : "CANCELED", { error: access.message });
    return { kind: "done" };
  }
  try {
    const result = await runTaskHandler(task, { deadline });
    await finish(task.id, "DONE", { result });
    return { kind: "done" };
  } catch (err) {
    if (err instanceof AiRetryLaterError) {
      const age = Date.now() - task.createdAt.getTime();
      const patient = err.idle && age < PATIENCE_MS;
      if (!patient && task.attempts >= MAX_ATTEMPTS) {
        await finish(task.id, "FAILED", { error: `${err.message} (desisti depois de ${MAX_ATTEMPTS} tentativas)` });
        return { kind: "done" };
      }
      const backoff = patient ? Math.min(3_600_000, Math.max(30_000, age / 2)) : Math.min(30 * 60_000, 30_000 * 2 ** (task.attempts - 1));
      const waitMs = err.retryAfterMs > 0 ? Math.max(5_000, err.retryAfterMs) : backoff;
      await prisma.aiTask.update({
        where: { id: task.id },
        data: { status: "QUEUED", nextAttemptAt: new Date(Date.now() + waitMs), leaseUntil: null, error: err.message, ...(patient ? { attempts: { decrement: 1 } } : {}) },
      });
      return { kind: "retry", waitMs };
    }
    if (err instanceof AiFailedError || err instanceof AiTaskError || err instanceof AiAccessError) {
      await finish(task.id, "FAILED", { error: err.message });
      return { kind: "done" };
    }
    logger.error({ err, taskId: task.id, type: task.type }, "falha inesperada em tarefa de IA");
    await finish(task.id, "FAILED", { error: "Falha inesperada ao processar a tarefa. Tente de novo." }).catch(() => undefined);
    return { kind: "done" };
  }
}

/**
 * Executa a tarefa, se estiver livre. Com `wait`, espera curtas (limite por minuto) acontecem na
 * mesma execução enquanto houver tempo; senão, a tarefa fica para o agendador.
 */
export async function processTask(id: string, opts: { deadline: number; wait?: boolean }): Promise<void> {
  for (let round = 0; round < 3; round++) {
    const task = await claim(id);
    if (!task) return;
    const outcome = await execute(task, opts.deadline);
    if (outcome.kind === "done" || !opts.wait) return;
    if (outcome.waitMs > INLINE_WAIT_MS || Date.now() + outcome.waitMs + 60_000 > opts.deadline) return;
    await new Promise((r) => setTimeout(r, outcome.waitMs + 250));
  }
}

/** Rodada do agendador: tarefas vencidas (novas tentativas e as automáticas), as manuais primeiro. Com `userId`, só as da conta. */
export async function processDueTasks(opts: { deadline: number; max?: number; userId?: string }): Promise<{ processed: number; pending: number }> {
  let processed = 0;
  const tried: string[] = [];
  while (Date.now() < opts.deadline - 60_000 && processed < (opts.max ?? 20)) {
    const now = new Date();
    const next = await prisma.aiTask.findFirst({
      where: {
        id: { notIn: tried },
        userId: opts.userId,
        OR: [
          { status: "QUEUED", nextAttemptAt: { lte: now } },
          { status: "RUNNING", leaseUntil: { lt: now } },
        ],
      },
      orderBy: [{ origin: "desc" }, { nextAttemptAt: "asc" }],
      select: { id: true },
    });
    if (!next) break;
    tried.push(next.id);
    await processTask(next.id, { deadline: opts.deadline, wait: false });
    processed++;
  }
  const pending = await prisma.aiTask.count({ where: { status: "QUEUED", userId: opts.userId } });
  return { processed, pending };
}

/** Um provedor novo ou reativado pode atender o que esperava outro: adianta as tarefas da conta. */
export async function wakeTasks(userId: string): Promise<number> {
  const now = new Date();
  const { count } = await prisma.aiTask.updateMany({ where: { userId, status: "QUEUED", nextAttemptAt: { gt: now } }, data: { nextAttemptAt: now } });
  return count;
}

/**
 * Análise automática (opcional, por conta): vagas novas dos últimos 7 dias, sem impedimento de
 * elegibilidade, ainda não analisadas, dentro do limite diário. Só perfis com o consentimento de IA.
 * As que chegaram sem o anúncio esperam a pessoa colar o texto: só com o título, a nota não diria nada.
 */
export async function enqueueAutoAnalyses(now = new Date()): Promise<number> {
  const accounts = await prisma.aiSettings.findMany({ where: { autoAnalysis: true }, select: { userId: true, autoAnalysisDailyMax: true } });
  let created = 0;
  for (const account of accounts) {
    // Só as análises contam aqui: o modo automático também cria tarefas "AUTO" (currículo e carta).
    const used = await prisma.aiTask.count({ where: { userId: account.userId, origin: "AUTO", type: "MATCH_ANALYSIS", createdAt: { gte: utcDayStart(now) } } });
    let room = account.autoAnalysisDailyMax - used;
    if (room <= 0) continue;
    const profiles = await prisma.profile.findMany({ where: { userId: account.userId }, select: { id: true }, orderBy: { createdAt: "asc" } });
    for (const p of profiles) {
      if (room <= 0) break;
      const access = await aiAccess(account.userId, p.id);
      if (!access.ok) continue;
      await refreshStaleMatches(account.userId, p.id);
      const matches = await prisma.opportunityMatch.findMany({
        where: {
          profileId: p.id,
          status: "NEW",
          aiAnalyzedAt: null,
          firstMatchedAt: { gte: new Date(now.getTime() - AUTO_WINDOW_MS) },
          AND: [
            { OR: [{ eligibilityStatus: null }, { eligibilityStatus: { in: ["ELIGIBLE", "CONDITIONAL", "UNKNOWN"] } }] },
            { OR: [{ adText: { not: null } }, { opportunity: { description: { not: null }, source: { notIn: SOURCES_WITHOUT_AD } } }] },
          ],
          aiTasks: { none: { type: "MATCH_ANALYSIS" } },
        },
        orderBy: { firstMatchedAt: "desc" },
        take: room,
        select: { id: true },
      });
      for (const m of matches) {
        await enqueueTask({ userId: account.userId, profileId: p.id, type: "MATCH_ANALYSIS", matchId: m.id, origin: "AUTO" });
        created++;
        room--;
      }
    }
  }
  return created;
}

export async function cancelTask(userId: string, taskId: string, meta: RequestMeta): Promise<boolean> {
  const task = await prisma.aiTask.findFirst({ where: { id: taskId, userId }, select: { id: true, profileId: true, type: true } });
  if (!task) return false;
  const { count } = await prisma.aiTask.updateMany({
    where: { id: task.id, status: "QUEUED" },
    data: { status: "CANCELED", finishedAt: new Date(), error: "Cancelada por você." },
  });
  if (count) await audit({ action: "ai.task.cancel", userId, profileId: task.profileId, entityType: "aiTask", entityId: task.id, metadata: { type: task.type }, ...meta });
  return count > 0;
}

/** Tenta agora uma tarefa que está esperando ou que falhou. Devolve o id para rodar em seguida. */
export async function retryTask(userId: string, taskId: string): Promise<string | null> {
  const task = await prisma.aiTask.findFirst({ where: { id: taskId, userId, status: { in: ["QUEUED", "FAILED"] } }, select: { id: true, profileId: true } });
  if (!task) return null;
  const access = await aiAccess(userId, task.profileId);
  if (!access.ok) throw new AiAccessError(access.message, access.reason);
  await prisma.aiTask.update({ where: { id: task.id }, data: { status: "QUEUED", nextAttemptAt: new Date(), attempts: 0, error: null, finishedAt: null } });
  return task.id;
}

export interface TaskView {
  id: string;
  type: AiTaskType;
  status: AiTask["status"];
  origin: string;
  matchId: string | null;
  attempts: number;
  error: string | null;
  result: unknown;
  params: Record<string, unknown> | null;
  createdAt: Date;
  finishedAt: Date | null;
  nextAttemptAt: Date;
}

const VIEW_SELECT = {
  id: true,
  type: true,
  status: true,
  origin: true,
  matchId: true,
  attempts: true,
  error: true,
  result: true,
  params: true,
  createdAt: true,
  finishedAt: true,
  nextAttemptAt: true,
} as const;

/** Última tarefa de cada tipo para a vaga (para os painéis da página da vaga). */
export async function latestTasksForMatch(userId: string, matchId: string): Promise<Partial<Record<AiTaskType, TaskView>>> {
  const rows = await prisma.aiTask.findMany({ where: { userId, matchId }, orderBy: { createdAt: "desc" }, take: 30, select: VIEW_SELECT });
  const out: Partial<Record<AiTaskType, TaskView>> = {};
  for (const r of rows) if (!out[r.type]) out[r.type] = r as TaskView;
  return out;
}

export async function latestTasks(userId: string, profileId: string, type: AiTaskType, take = 10): Promise<TaskView[]> {
  const rows = await prisma.aiTask.findMany({ where: { userId, profileId, type }, orderBy: { createdAt: "desc" }, take, select: VIEW_SELECT });
  return rows as TaskView[];
}

/** Manutenção: chamadas e tarefas presas (a função caiu no meio) e histórico antigo. */
export async function aiMaintenance(now = new Date()) {
  const day = 86_400_000;
  const stuckCalls = await prisma.aiCall.updateMany({
    where: { status: "running", createdAt: { lt: new Date(now.getTime() - 20 * 60_000) } },
    data: { status: "error", errorKind: "timeout", error: "A execução foi interrompida.", reservedMicroUsd: 0, finishedAt: now },
  });
  const stuckTasks = await prisma.aiTask.updateMany({
    where: { status: "RUNNING", leaseUntil: { lt: new Date(now.getTime() - 60 * 60_000) }, attempts: { gte: MAX_ATTEMPTS } },
    data: { status: "FAILED", finishedAt: now, leaseUntil: null, error: "A execução foi interrompida várias vezes." },
  });
  const oldTasks = await prisma.aiTask.deleteMany({ where: { status: { in: ["DONE", "FAILED", "CANCELED"] }, createdAt: { lt: new Date(now.getTime() - 90 * day) } } });
  const oldCalls = await prisma.aiCall.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 400 * day) } } });
  return { stuckCalls: stuckCalls.count, stuckTasks: stuckTasks.count, oldTasks: oldTasks.count, oldCalls: oldCalls.count };
}
