import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { pluralize } from "@/lib/utils";
import { PROVIDER_INFO, isAiProvider } from "@/modules/ai/catalog";
import { eventFeedKeysOf } from "@/modules/events/tick";
import { EVENT_SOURCE_INFO } from "@/modules/events/registry";
import { ASKED_SOURCE } from "@/modules/search/asked";
import { parseBoardKey } from "@/modules/sources/boards";
import { SOURCE_INFO, sourceLabel } from "@/modules/sources/registry";
import { notify } from "./service";

/** Avisos que ninguém pede, mas a pessoa precisa saber: fonte fora do ar, chave recusada e o resumo do dia. */

const DAY_MS = 86_400_000;

type SourceKey = keyof typeof SOURCE_INFO;
const nameOf = (key: string, label: string | null): string => {
  const board = parseBoardKey(key);
  if (board) return `${SOURCE_INFO[board.source as SourceKey]?.label ?? board.source}: ${label ?? board.slug}`;
  return label ?? sourceLabel(key);
};

/** Fontes sem resposta há mais de um dia, para quem tem uma busca automática que depende delas. */
export async function noticeSourcesDown(now = new Date()): Promise<number> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const feeds = await prisma.sourceFeed.findMany({
    where: {
      source: { notIn: ["system", "market", ASKED_SOURCE] },
      consecutiveErrors: { gte: 3 },
      lastAttemptAt: { gt: new Date(now.getTime() - 3 * DAY_MS) },
      OR: [{ lastSuccessAt: { lt: dayAgo } }, { lastSuccessAt: null, createdAt: { lt: dayAgo } }],
    },
    select: { key: true, label: true, lastSuccessAt: true, createdAt: true, lastStatus: true, lastError: true },
  });
  if (!feeds.length) return 0;
  const [ops, agendas] = await Promise.all([
    prisma.searchOperation.findMany({ where: { status: "ACTIVE", autoRun: true }, include: { profile: { select: { userId: true } } } }),
    prisma.eventAgenda.findMany({ where: { feedKey: { in: feeds.map((f) => f.key) } }, select: { feedKey: true, profile: { select: { userId: true } } } }),
  ]);
  const users = new Map<string, Set<string>>();
  const add = (key: string, userId: string) => users.set(key, (users.get(key) ?? new Set()).add(userId));
  for (const op of ops) for (const key of op.kind === "EVENTS" ? eventFeedKeysOf(op) : [...op.sources, ...op.boards]) add(key, op.profile.userId);
  for (const a of agendas) add(a.feedKey, a.profile.userId);

  let sent = 0;
  for (const f of feeds) {
    const name = nameOf(f.key, f.label);
    const gone = f.lastStatus === "not_found";
    for (const userId of users.get(f.key) ?? []) {
      const created = await notify({
        userId,
        kind: "source_down",
        title: gone ? `Página não encontrada: ${name}` : `Fonte sem resposta: ${name}`,
        body: `${f.lastError ?? "A fonte não responde."} ${gone ? "Se a empresa mudou de site, troque o endereço nas suas operações." : "As suas buscas continuam com as outras fontes, e o Farol segue tentando esta."}`.slice(0, 600),
        link: "/configuracoes/integracoes",
        // A mesma queda avisa uma vez só; se a fonte voltar e cair de novo, é outra.
        dedupeKey: `fonte:${f.key}:${(f.lastSuccessAt ?? f.createdAt).getTime()}`,
      });
      if (created) sent++;
    }
  }
  return sent;
}

/** Chaves de API recusadas pelo serviço: a busca ou a IA que depende delas parou. */
export async function noticeRefusedKeys(): Promise<number> {
  const [sources, ai] = await Promise.all([
    prisma.sourceCredential.findMany({ where: { lastStatus: "error" }, select: { userId: true, source: true, secretEnc: true, lastError: true } }),
    prisma.aiCredential.findMany({ where: { lastStatus: "invalid_key", disabledAt: null }, select: { userId: true, provider: true, secretEnc: true, lastError: true } }),
  ]);
  const rows = [
    ...sources.map((c) => ({ ...c, name: c.source === "tavily" ? EVENT_SOURCE_INFO.web.label : (SOURCE_INFO[c.source as SourceKey]?.label ?? c.source), link: "/configuracoes/integracoes" })),
    ...ai.map((c) => ({ ...c, name: isAiProvider(c.provider) ? PROVIDER_INFO[c.provider].label : c.provider, link: "/configuracoes/provedores-ia" })),
  ];
  let sent = 0;
  for (const c of rows) {
    const created = await notify({
      userId: c.userId,
      kind: "connection",
      title: `Chave recusada: ${c.name}`,
      body: `${c.lastError ?? "O serviço não aceita mais a chave cadastrada."} Cadastre outra para voltar a usar.`.slice(0, 600),
      link: c.link,
      // Uma chave nova, se também for recusada, avisa de novo.
      dedupeKey: `chave:${sha256Hex(c.secretEnc).slice(0, 32)}`,
    });
    if (created) sent++;
  }
  return sent;
}

/** O resumo diário das buscas, para quem ligou, na hora escolhida. */
export async function noticeSearchReports(now = new Date()): Promise<number> {
  const rows = await prisma.noticeSettings.findMany({ where: { searchReport: true }, select: { userId: true, digestMinutes: true, timeZone: true, lastReportAt: true } });
  let sent = 0;
  for (const s of rows) {
    const today = zonedParts(now, s.timeZone);
    const at = zonedTimeToUtc(today, s.digestMinutes, s.timeZone);
    if (now < at || (s.lastReportAt && s.lastReportAt >= at)) continue;
    const { count } = await prisma.noticeSettings.updateMany({ where: { userId: s.userId, OR: [{ lastReportAt: null }, { lastReportAt: { lt: at } }] }, data: { lastReportAt: now } });
    if (!count) continue;
    const since = zonedTimeToUtc(addDays(today, -1), s.digestMinutes, s.timeZone);
    if (await searchReport(s.userId, since)) sent++;
  }
  return sent;
}

async function searchReport(userId: string, since: Date): Promise<string | null> {
  const ops = await prisma.searchOperation.findMany({
    where: { profile: { userId }, status: "ACTIVE", autoRun: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, kind: true, runs: { orderBy: { startedAt: "desc" }, take: 1, select: { startedAt: true, sources: true } } },
  });
  if (!ops.length) return null;
  const news = await Promise.all(
    ops.map((op) => {
      const where = { operationIds: { has: op.id }, firstMatchedAt: { gt: since }, profile: { userId } };
      return op.kind === "EVENTS" ? prisma.eventMatch.count({ where }) : prisma.opportunityMatch.count({ where });
    }),
  );
  const sum = (kind: "JOBS" | "EVENTS") => ops.reduce((n, op, i) => n + (op.kind === kind ? news[i]! : 0), 0);
  const [jobs, events] = [sum("JOBS"), sum("EVENTS")];
  const found = [jobs ? pluralize(jobs, "vaga nova", "vagas novas") : null, events ? pluralize(events, "evento novo", "eventos novos") : null].filter(Boolean).join(" e ");

  const failing = new Set<string>();
  for (const op of ops)
    for (const r of (op.runs[0]?.sources ?? []) as unknown as { label: string; status: string }[]) if (r.status === "error" || r.status === "not_configured") failing.add(r.label);
  const quiet = ops.filter((_, i) => !news[i]).map((op) => `“${op.name}”`);
  const idle = ops.filter((op) => !op.runs[0] || op.runs[0].startedAt < since).map((op) => `“${op.name}”`);
  const list = (items: string[]) => (items.length > 5 ? `${items.slice(0, 5).join(", ")} e mais ${items.length - 5}` : items.join(", "));
  const parts = [
    ...ops.flatMap((op, i) => (news[i] ? [`“${op.name}”: ${op.kind === "EVENTS" ? pluralize(news[i]!, "evento novo", "eventos novos") : pluralize(news[i]!, "vaga nova", "vagas novas")}.`] : [])),
    quiet.length ? `Sem novidade: ${list(quiet)}.` : null,
    idle.length ? `Não rodaram no período: ${list(idle)}.` : null,
    failing.size ? `Fontes com problema: ${list([...failing])}.` : null,
  ].filter(Boolean);
  return notify({ userId, kind: "search_report", title: found ? `Buscas do dia: ${found}` : "Buscas do dia: nada novo", body: parts.join(" ").slice(0, 1_200), link: "/operacoes" });
}
