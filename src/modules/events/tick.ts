import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import { claimDueFeeds } from "@/modules/search/feed-state";
import { criteriaOfOperation } from "./criteria";
import { ensureEventFeeds, OPENAGENDA_PREFIX, recheckOpenAgenda, refreshEventFeed } from "./feeds";
import { checkDueLinkEvents } from "./private";
import { lumaCitiesFor, lumaKey, sebraeKey, sebraeStatesFor } from "./refresh";
import { isEventGlobalFeed } from "./registry";
import { notifyDueEventReminders } from "./reminders";

/** Parte dos eventos em cada rodada do agendador: agendas, conferência do que foi salvo e lembretes. */

export interface EventsTick {
  /** Listas e agendas lidas e, delas, as que falharam. */
  feeds: number;
  failed: number;
  /** Eventos salvos conferidos na fonte ou na página oficial. */
  checked: number;
  changed: number;
  reminders: number;
}

/** Uma rodada lê poucas agendas de cada vez: há outra em meia hora. */
const FEEDS_PER_TICK = 12;
const DAY_MS = 86_400_000;

/** Listas e agendas que uma operação de eventos lê. */
export function eventFeedKeysOf(op: SearchOperation): string[] {
  const criteria = criteriaOfOperation(op);
  return [
    ...op.sources.filter(isEventGlobalFeed),
    ...(op.sources.includes("luma") ? lumaCitiesFor(criteria).map(lumaKey) : []),
    ...(op.sources.includes("sebrae") ? sebraeStatesFor(criteria).map(sebraeKey) : []),
  ];
}

/**
 * Listas e agendas que alguém usa: as das operações automáticas, as acompanhadas e as que trouxeram um
 * evento salvo que ainda vai acontecer (é por elas que se sabe de cancelamentos e mudanças).
 */
export async function neededEventFeedKeys(now = new Date()): Promise<string[]> {
  const [ops, agendas, saved] = await Promise.all([
    prisma.searchOperation.findMany({ where: { kind: "EVENTS", status: "ACTIVE", autoRun: true } }),
    prisma.eventAgenda.findMany({ distinct: ["feedKey"], select: { feedKey: true } }),
    prisma.event.findMany({
      where: { feedKey: { not: null }, lastsUntil: { gt: now }, OR: [{ saved: { some: {} } }, { canonical: { saved: { some: {} } } }] },
      distinct: ["feedKey"],
      select: { feedKey: true },
    }),
  ]);
  return [...new Set([...agendas.map((a) => a.feedKey), ...saved.map((e) => e.feedKey!), ...ops.flatMap(eventFeedKeysOf)])];
}

async function step<T>(name: string, work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (err) {
    logger.error({ err, step: name }, "falha nos eventos do agendador");
    return null;
  }
}

export async function eventsTick(opts: { deadline: number }): Promise<EventsTick> {
  const out: EventsTick = { feeds: 0, failed: 0, checked: 0, changed: 0, reminders: 0 };
  await step("agendas", async () => {
    const keys = await neededEventFeedKeys();
    await ensureEventFeeds(keys);
    while (out.feeds < FEEDS_PER_TICK && Date.now() < opts.deadline - 30_000) {
      const claimed = await claimDueFeeds(keys, Math.min(3, FEEDS_PER_TICK - out.feeds), new Date());
      if (!claimed.length) break;
      const results = await Promise.all(claimed.map((k) => refreshEventFeed(k, new Date())));
      out.feeds += results.length;
      out.failed += results.filter((r) => r.status !== "ok").length;
    }
  });
  await step("openagenda", async () => {
    const { checked, missing } = await recheckOpenAgenda();
    out.checked += checked;
    out.changed += missing;
  });
  await step("links", async () => {
    const { checked, changed } = await checkDueLinkEvents({ deadline: opts.deadline });
    out.checked += checked;
    out.changed += changed;
  });
  // Por último: o aviso já sai com a data que acabou de ser conferida.
  await step("lembretes", async () => {
    out.reminders = await notifyDueEventReminders();
  });
  return out;
}

/** Quanto tempo cada coisa fica guardada depois de perder a utilidade. */
const KEEP = { past: 60, missing: 30, unseen: 30, pages: 14, dismissedPages: 90, feeds: 7 } as const;

/** Limpeza horária. O que alguém salvou nunca é apagado. */
export async function eventsMaintenance(now = new Date()): Promise<{ events: number; pages: number; feeds: number }> {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const unsaved = { saved: { none: {} }, OR: [{ canonicalId: null }, { canonical: { saved: { none: {} } } }] } satisfies Prisma.EventWhereInput;
  const { count: past } = await prisma.event.deleteMany({ where: { AND: [unsaved, { lastsUntil: { lt: ago(KEEP.past) } }] } });
  const { count: gone } = await prisma.event.deleteMany({
    // Eventos públicos que ninguém procura há um mês podem ter mudado: uma busca nova os traz de volta, conferidos.
    where: { AND: [unsaved, { ownerProfileId: null }, { OR: [{ missingSince: { lt: ago(KEEP.missing) } }, { lastSeenAt: { lt: ago(KEEP.unseen) } }] }] },
  });
  const { count: pages } = await prisma.eventWebPage.deleteMany({ where: { OR: [{ dismissedAt: null, foundAt: { lt: ago(KEEP.pages) } }, { foundAt: { lt: ago(KEEP.dismissedPages) } }] } });
  const inUse = await neededEventFeedKeys(now);
  const { count: feeds } = await prisma.sourceFeed.deleteMany({
    where: {
      nextFetchAt: { lt: ago(KEEP.feeds) },
      OR: [{ key: { startsWith: OPENAGENDA_PREFIX } }, { source: { in: ["luma", "sebrae", "meetup", "ics"] }, key: { notIn: inUse } }],
    },
  });
  return { events: past + gone, pages, feeds };
}
