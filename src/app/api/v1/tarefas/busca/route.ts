import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import { runTick } from "@/modules/search/scheduler";

/**
 * Rodada do agendador de buscas. Chamada a cada 30 minutos pela Vercel (vercel.json → "schedules"),
 * que envia "Authorization: Bearer <CRON_SECRET>". Também pode ser chamada por outro agendador
 * (GitHub Actions, cron-job.org) ou à mão, com o mesmo segredo. A resposta não traz dados pessoais.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function authorized(request: Request): "ok" | "missing_secret" | "denied" {
  const secret = env().CRON_SECRET;
  if (!secret) return "missing_secret";
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  return token && safeEqual(token, secret) ? "ok" : "denied";
}

async function handle(request: Request) {
  const auth = authorized(request);
  if (auth === "missing_secret")
    return Response.json({ error: "Agendador desativado: defina CRON_SECRET nas variáveis de ambiente." }, { status: 503 });
  if (auth === "denied") return Response.json({ error: "Não autorizado." }, { status: 401 });

  try {
    const summary = await runTick({ budgetMs: 240_000 });
    logger.info(
      { feeds: summary.feeds.length, events: summary.events, operations: summary.operations.length, pending: summary.pendingOperations, ai: summary.ai, applications: summary.applications, calendars: summary.calendars, notices: summary.notices, market: summary.market, ms: summary.durationMs },
      "rodada do agendador concluída",
    );
    return Response.json({
      ok: true,
      startedAt: summary.startedAt,
      durationMs: summary.durationMs,
      feeds: summary.feeds.map((f) => ({ key: f.key, status: f.status, fetched: f.fetched, created: f.created, closed: f.closed })),
      events: summary.events,
      operations: summary.operations,
      pendingOperations: summary.pendingOperations,
      ai: summary.ai,
      applications: summary.applications,
      calendars: summary.calendars,
      notices: summary.notices,
      market: summary.market,
      maintenance: summary.maintenance,
    });
  } catch (err) {
    logger.error({ err }, "falha na rodada do agendador");
    return Response.json({ error: "Falha na rodada do agendador." }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
