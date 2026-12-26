import "server-only";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { utcTimestamp } from "@/lib/sql";
import { aiMaintenance, enqueueAutoAnalyses, processDueTasks, taskWindowMs } from "@/modules/ai/queue";
import { applicationsAfterAi, applicationsBeforeAi, applicationsMaintenance, type ApplicationsTick } from "@/modules/applications/tick";
import { syncDueCalendars, type CalendarsTick } from "@/modules/calendars/sync";
import { eventsMaintenance, eventsTick, type EventsTick } from "@/modules/events/tick";
import { marketMaintenance, marketTick, type MarketTick } from "@/modules/market/tick";
import { deliverDue, type DeliveryTick } from "@/modules/notifications/deliver";
import { noticeRefusedKeys, noticeSearchReports, noticeSourcesDown } from "@/modules/notifications/watch";
import { noticeSilentScripts } from "@/modules/replies/mailboxes";
import { readDueMailboxes, type RepliesTick } from "@/modules/replies/reader";
import { cleanupReplies } from "@/modules/replies/service";
import { BOARD_SOURCES, isFeedSource } from "@/modules/sources/types";
import { ASKED_SOURCE, forgetOldQuestions } from "./asked";
import { claimDueFeeds, dueAfter } from "./feed-state";
import { ensureFeeds, refreshFeed, type FeedResult } from "./feeds";
import { runOperation } from "./runner";
import { closeExpired } from "./store";

/**
 * Uma rodada do agendador (chamada a cada 30 minutos pela Vercel, ou manualmente):
 *  1. lê os feeds de vagas vencidos (cada fonte no seu intervalo);
 *  2. eventos: listas e agendas vencidas, conferência dos salvos e lembretes (Fase 5);
 *  3. executa as operações automáticas vencidas, de vagas e de eventos;
 *  4. candidaturas: lembretes, prazos e escolha das vagas do modo automático (Fase 4);
 *  5. tarefas de IA: novas tentativas das que esperavam um provedor e análises automáticas (Fase 3);
 *  6. candidaturas prontas para aprovar e e-mails aprovados cuja hora chegou;
 *  7. agendas externas: leva ao Google Agenda e ao Outlook o que mudou (Fase 7);
 *  8. respostas das empresas: lê o que chegou no Outlook de quem ligou a leitura (Fase 7);
 *  9. avisos fora do Farol: fontes fora do ar, resumo do dia e a fila de entregas (Fase 7);
 * 10. estatísticas de mercado vencidas, com o tempo que sobrar (Fase 6);
 * 11. de hora em hora, faz a limpeza (vagas encerradas, eventos passados, histórico antigo, cotas).
 * Tudo com reservas no banco: rodadas simultâneas não repetem trabalho.
 */

const OPERATION_LEASE_MS = 5 * 60_000;
const MAINTENANCE_KEY = "_manutencao";
/** Linha de controle que registra cada rodada (mostra na tela se o agendador está vivo). */
const HEARTBEAT_KEY = "_agendador";

export interface TickSummary {
  startedAt: string;
  durationMs: number;
  feeds: FeedResult[];
  events: EventsTick;
  operations: { status: string; created: number }[];
  pendingOperations: number;
  ai: { autoQueued: number; processed: number; pending: number };
  applications: ApplicationsTick;
  calendars: CalendarsTick;
  replies: RepliesTick;
  notices: DeliveryTick;
  market: MarketTick;
  maintenance: boolean;
}

/** Feeds de vagas usados por pelo menos uma operação automática ativa. */
export async function neededFeedKeys(): Promise<string[]> {
  const ops = await prisma.searchOperation.findMany({ where: { kind: "JOBS", status: "ACTIVE", autoRun: true }, select: { sources: true, boards: true } });
  const keys = new Set<string>();
  for (const op of ops) {
    for (const k of [...op.sources.filter(isFeedSource), ...op.boards]) keys.add(k);
  }
  return [...keys];
}

async function claimDueOperations(limit: number, now: Date): Promise<string[]> {
  const leaseUntil = new Date(now.getTime() + OPERATION_LEASE_MS);
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "SearchOperation" SET "leaseUntil" = ${utcTimestamp(leaseUntil)}
    WHERE "id" IN (
      SELECT "id" FROM "SearchOperation"
      WHERE "status" = 'ACTIVE' AND "autoRun" = true
        AND ("nextRunAt" IS NULL OR "nextRunAt" <= ${utcTimestamp(now)})
        AND ("leaseUntil" IS NULL OR "leaseUntil" < ${utcTimestamp(now)})
      ORDER BY "nextRunAt" ASC NULLS FIRST
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id"`;
  return rows.map((r) => r.id);
}

/** Reserva a manutenção horária (uma linha de controle em SourceFeed). */
async function claimMaintenance(now: Date): Promise<boolean> {
  await prisma.sourceFeed.createMany({ data: [{ key: MAINTENANCE_KEY, source: "system", label: "Manutenção", nextFetchAt: new Date(0) }], skipDuplicates: true });
  const { count } = await prisma.sourceFeed.updateMany({
    where: { key: MAINTENANCE_KEY, nextFetchAt: { lte: now } },
    data: { nextFetchAt: dueAfter(now, 60), lastAttemptAt: now },
  });
  return count > 0;
}

/** Limpeza: mantém o banco pequeno (plano gratuito da Neon) sem perder o que a pessoa guardou. */
export async function maintenance(now = new Date()) {
  const day = 86_400_000;
  // Execuções interrompidas (a função caiu no meio)
  await prisma.searchRun.updateMany({
    where: { status: "RUNNING", startedAt: { lt: new Date(now.getTime() - 15 * 60_000) } },
    data: { status: "FAILED", finishedAt: now },
  });
  // Vagas encerradas há mais de 30 dias que ninguém salvou, sem candidatura e sem o texto que a pessoa colou
  const closed = await prisma.opportunity.deleteMany({
    where: { closedAt: { lt: new Date(now.getTime() - 30 * day) }, matches: { none: { OR: [{ status: "SAVED" }, { application: { isNot: null } }, { adText: { not: null }, status: { not: "DISCARDED" } }] } } },
  });
  // Vagas que nunca interessaram a nenhum perfil e não aparecem nas fontes há 14 dias
  const stale = await prisma.opportunity.deleteMany({
    where: { lastSeenAt: { lt: new Date(now.getTime() - 14 * day) }, matches: { none: {} }, duplicates: { none: {} } },
  });
  // Histórico: as 30 execuções mais recentes de cada operação
  await prisma.$executeRaw`
    DELETE FROM "SearchRun" WHERE "id" IN (
      SELECT "id" FROM (
        SELECT "id", row_number() OVER (PARTITION BY "operationId" ORDER BY "startedAt" DESC) AS rn FROM "SearchRun"
      ) t WHERE t.rn > 30
    )`;
  // Contadores de cota de dias passados
  await prisma.sourceUsage.deleteMany({ where: { day: { lt: new Date(now.getTime() - 7 * day) } } });
  // Quadros de empresas que nenhuma operação acompanha mais
  const boardsInUse = new Set((await prisma.searchOperation.findMany({ select: { boards: true } })).flatMap((o) => o.boards));
  const boardFeeds = await prisma.sourceFeed.findMany({ where: { source: { in: [...BOARD_SOURCES] } }, select: { key: true } });
  const unused = boardFeeds.map((f) => f.key).filter((k) => !boardsInUse.has(k));
  if (unused.length) await prisma.sourceFeed.deleteMany({ where: { key: { in: unused } } });
  await forgetOldQuestions(now);
  return { closedDeleted: closed.count, staleDeleted: stale.count, feedsRemoved: unused.length };
}

export async function runTick(opts: { budgetMs?: number } = {}): Promise<TickSummary> {
  const started = Date.now();
  const now = new Date(started);
  const budget = opts.budgetMs ?? 240_000;
  let deadline = started + budget;
  const summary: TickSummary = {
    startedAt: now.toISOString(),
    durationMs: 0,
    feeds: [],
    events: { feeds: 0, failed: 0, checked: 0, changed: 0, reminders: 0 },
    operations: [],
    pendingOperations: 0,
    ai: { autoQueued: 0, processed: 0, pending: 0 },
    applications: { prepared: 0, ready: 0, emails: 0, reminders: 0, expired: 0 },
    calendars: { synced: 0, written: 0, failed: 0 },
    replies: { read: 0, recognized: 0, failed: 0 },
    notices: { sent: 0, failed: 0, skipped: 0 },
    market: { read: 0, failed: 0 },
    maintenance: false,
  };
  await prisma.sourceFeed.upsert({
    where: { key: HEARTBEAT_KEY },
    create: { key: HEARTBEAT_KEY, source: "system", label: "Agendador", lastAttemptAt: now },
    update: { lastAttemptAt: now },
  });

  // 1. Feeds
  const keys = await neededFeedKeys();
  await ensureFeeds(keys);
  while (Date.now() < deadline - 90_000) {
    const claimed = await claimDueFeeds(keys, 3, new Date());
    if (!claimed.length) break;
    const results = await Promise.all(claimed.map((k) => refreshFeed(k, new Date()).catch((err) => {
      logger.error({ err, feed: k }, "falha ao atualizar feed");
      return { key: k, status: "error", fetched: 0, created: 0, closed: 0 } as FeedResult;
    })));
    summary.feeds.push(...results);
  }
  await closeExpired(new Date());

  // 2. Eventos: no máximo um minuto e meio, para sobrar tempo às operações
  summary.events = await eventsTick({ deadline: Math.min(deadline - 60_000, Date.now() + 90_000) });

  // 3. Operações automáticas
  while (Date.now() < deadline - 45_000) {
    const [id] = await claimDueOperations(1, new Date());
    if (!id) break;
    const result = await runOperation(id, "SCHEDULE", { deadline: deadline - 15_000 });
    summary.operations.push({ status: result.status, created: result.created });
  }
  summary.pendingOperations = await prisma.searchOperation.count({
    where: { status: "ACTIVE", autoRun: true, OR: [{ nextRunAt: null }, { nextRunAt: { lte: new Date() } }] },
  });

  // 4. Candidaturas: lembretes, prazos e modo automático
  try {
    Object.assign(summary.applications, await applicationsBeforeAi({ deadline }));
  } catch (err) {
    logger.error({ err }, "falha nas candidaturas do agendador");
  }

  // 5. Tarefas de IA (o que esperava um provedor e as análises automáticas das vagas novas)
  try {
    summary.ai.autoQueued = await enqueueAutoAnalyses(new Date());
    const aiStarted = Date.now();
    const ai = await processDueTasks({ deadline: env().ON_VERCEL ? deadline - 10_000 : aiStarted + taskWindowMs() });
    summary.ai.processed = ai.processed;
    summary.ai.pending = ai.pending;
    // Num servidor próprio, um modelo local leva minutos por tarefa: esse tempo não sai do das etapas seguintes.
    if (!env().ON_VERCEL) deadline += Date.now() - aiStarted;
  } catch (err) {
    logger.error({ err }, "falha nas tarefas de IA do agendador");
  }

  // 6. Candidaturas prontas e e-mails aprovados
  try {
    Object.assign(summary.applications, await applicationsAfterAi({ deadline }));
  } catch (err) {
    logger.error({ err }, "falha no envio de candidaturas do agendador");
  }

  // 7. Agendas externas: a primeira gravação pode ser grande, e o que não couber sai na próxima rodada
  try {
    summary.calendars = await syncDueCalendars({ deadline: Math.min(deadline - 20_000, Date.now() + 45_000) });
  } catch (err) {
    logger.error({ err }, "falha nas agendas externas do agendador");
  }

  // 8. Respostas das empresas no Outlook: a primeira leitura cobre duas semanas e pode continuar na próxima rodada
  try {
    summary.replies = await readDueMailboxes({ deadline: Math.min(deadline - 20_000, Date.now() + 45_000) });
  } catch (err) {
    logger.error({ err }, "falha na leitura das respostas das empresas");
  }

  // 9. Avisos fora do Farol, já com tudo o que esta rodada descobriu
  try {
    await noticeSourcesDown();
    await noticeRefusedKeys();
    await noticeSilentScripts();
    await noticeSearchReports();
  } catch (err) {
    logger.error({ err }, "falha nos avisos automáticos do agendador");
  }
  try {
    summary.notices = await deliverDue({ deadline: Math.min(deadline - 10_000, Date.now() + 60_000) });
  } catch (err) {
    logger.error({ err }, "falha na entrega de avisos do agendador");
  }

  // 10. Estatísticas de mercado: mudam pouco e podem esperar a próxima rodada
  try {
    summary.market = await marketTick({ deadline: Math.min(deadline - 15_000, Date.now() + 75_000) });
  } catch (err) {
    logger.error({ err }, "falha nas fontes de mercado do agendador");
  }

  // 11. Manutenção (no máximo uma vez por hora)
  if (Date.now() < deadline - 10_000 && (await claimMaintenance(new Date()))) {
    try {
      await maintenance(new Date());
      await aiMaintenance(new Date());
      await applicationsMaintenance(new Date());
      await cleanupReplies(new Date());
      await eventsMaintenance(new Date());
      await marketMaintenance();
      summary.maintenance = true;
    } catch (err) {
      logger.error({ err }, "falha na manutenção");
    }
  }

  summary.durationMs = Date.now() - started;
  await prisma.sourceFeed.update({
    where: { key: HEARTBEAT_KEY },
    data: { lastSuccessAt: new Date(), itemCount: summary.operations.length, lastStatus: summary.pendingOperations ? "backlog" : "ok" },
  });
  return summary;
}

/** A última rodada do agendador e se ela deixou operações para a seguinte. */
export async function lastRound(): Promise<{ at: Date | null; backlog: boolean }> {
  const row = await prisma.sourceFeed.findUnique({ where: { key: HEARTBEAT_KEY }, select: { lastAttemptAt: true, lastStatus: true } });
  return { at: row?.lastAttemptAt ?? null, backlog: row?.lastStatus === "backlog" };
}

/** A última leitura de cada fonte de vagas e de eventos, para a tela de Integrações. */
export async function feedReadings() {
  return prisma.sourceFeed.findMany({
    // Pela fonte: num filtro de texto, o "_" das linhas de controle seria um curinga do SQL. As de mercado têm tela própria.
    where: { source: { notIn: ["system", "market", ASKED_SOURCE] } },
    orderBy: { key: "asc" },
    select: { key: true, label: true, lastSuccessAt: true, lastStatus: true, lastError: true, note: true, itemCount: true },
  });
}
