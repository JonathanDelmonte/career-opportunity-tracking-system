import "server-only";
import { prisma } from "@/lib/db";
import type { SourceRunResult } from "@/modules/search/runner";
import { criteriaOfOperation } from "./criteria";
import { matchOperation, newEventsNotice, type EventNotice, type EventOperation } from "./matches";
import { readEventSources } from "./refresh";
import { profileTimeZone } from "./settings";
import { isEventSearchSource } from "./types";
import { readWebForOperation, type WebState } from "./web";

/** Execução de uma operação de eventos: lê as fontes dela, cruza com os critérios e grava o que é novo para o perfil. */

export interface CollectedEvents {
  results: SourceRunResult[];
  matched: number;
  created: number;
  notice: EventNotice | null;
  /** Estado da busca na web, guardado na operação. */
  web: WebState | null;
}

export async function collectEvents(op: EventOperation, opts: { manual: boolean; now: Date; deadline: number; web: WebState | undefined }): Promise<CollectedEvents> {
  const { now } = opts;
  const criteria = criteriaOfOperation(op);
  const timeZone = await profileTimeZone(op.profileId);
  const sources = op.sources.filter(isEventSearchSource);
  // Reserva dez segundos para cruzar e gravar.
  const { reads } = await readEventSources(criteria, { sources: sources.filter((s) => s !== "web"), now, deadline: opts.deadline - 10_000, timeZone });
  const results: SourceRunResult[] = reads.map((r) => ({ ...r, matched: 0, created: 0 }));
  let web: WebState | null = null;
  if (sources.includes("web")) {
    const read = await readWebForOperation(op, opts.web ?? {}, { ...opts, deadline: opts.deadline - 5_000, timeZone });
    results.push(read.result);
    web = read.state;
  }

  // As agendas que a pessoa acompanha entram em todas as operações dela.
  const agendas = (await prisma.eventAgenda.findMany({ where: { profileId: op.profileId }, select: { feedKey: true } })).map((a) => a.feedKey);
  const { rows, matched, fresh, news } = await matchOperation(op, { sources, agendas, timeZone, now });
  const bySource = new Map(results.map((r) => [r.source, r]));
  for (const row of rows) {
    let entry = [row, ...row.duplicates].map((e) => bySource.get(e.source)).find(Boolean) ?? bySource.get("agendas");
    if (!entry) {
      entry = { source: "agendas", label: "Agendas que você acompanha", status: "ok", fetched: 0, matched: 0, created: 0 };
      bySource.set("agendas", entry);
      results.push(entry);
    }
    entry.matched++;
    if (entry.source === "agendas") entry.fetched++;
    if (fresh.has(row.id)) entry.created++;
  }
  return { results, matched, created: news.length, notice: await newEventsNotice(op, news, timeZone, now), web };
}
