import "server-only";
import { logger } from "@/lib/logger";
import { robotsAllows } from "@/lib/robots";
import { checkPublicUrl, safeFetchHtml, safeFetchRobots, SafeFetchError } from "@/lib/safe-fetch";
import { noFetchSite } from "@/modules/opportunities/no-fetch";
import { stripTracking } from "@/modules/sources/text";
import { factsOnlySite, readEventList, readEventPage, type EventPage } from "./connectors/page";

/**
 * Abre a página de um evento. A pedido da pessoa, qualquer site que permita; sem ela por perto (páginas
 * achadas na web, conferência diária), só os que o robots.txt libera e cujos termos não vedam robôs.
 */

const AGENT = "Farol";

export type PageReading =
  /** `page` é o evento da página; `list`, todos os futuros que ela descreve. */
  | { kind: "read"; url: string; page: EventPage | null; list: EventPage[] }
  /** O site não permite, ou o Farol não abre páginas dele. */
  | { kind: "refused"; message: string }
  | { kind: "gone"; message: string }
  | { kind: "error"; message: string };

export interface ReadPageOptions {
  automatic: boolean;
  now?: Date;
  timeoutMs?: number;
  /** robots.txt já lidos nesta rodada, por site. */
  robots?: Map<string, Promise<string | null>>;
}

/** Endereço limpo: sem parâmetros de rastreamento e sem âncora. */
export function cleanPageUrl(raw: string): URL {
  const trimmed = raw.trim();
  const url = new URL(stripTracking(checkPublicUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).toString()));
  url.hash = "";
  return url;
}

/** O Farol pode reler esta página sozinho? (sem olhar o robots.txt, que é lido na hora) */
export const mayReadAlone = (host: string) => noFetchSite(host) === null && factsOnlySite(host) === null;

export async function readPage(raw: string, opts: ReadPageOptions): Promise<PageReading> {
  try {
    const url = cleanPageUrl(raw);
    const closed = noFetchSite(url.hostname);
    if (closed) return { kind: "refused", message: `O Farol não abre páginas do ${closed}: os termos do site não permitem leitura automatizada.` };
    if (opts.automatic) {
      const manualOnly = factsOnlySite(url.hostname);
      if (manualOnly) return { kind: "refused", message: `Páginas do ${manualOnly} só são abertas quando você cola o link.` };
      const cache = opts.robots ?? new Map<string, Promise<string | null>>();
      const robots = cache.get(url.origin) ?? safeFetchRobots(url.origin);
      cache.set(url.origin, robots);
      if (!robotsAllows(await robots, url.pathname + url.search, AGENT)) return { kind: "refused", message: "O site pede que robôs não leiam esta página." };
    }
    const res = await safeFetchHtml(url.toString(), { timeoutMs: opts.timeoutMs });
    const final = stripTracking(res.url);
    const host = new URL(final).hostname;
    if (noFetchSite(host) || (opts.automatic && factsOnlySite(host))) return { kind: "refused", message: "O endereço leva a um site que o Farol não lê sozinho." };
    return { kind: "read", url: final, page: readEventPage(res.html, final, opts.now), list: readEventList(res.html, final, opts.now) };
  } catch (err) {
    if (err instanceof SafeFetchError) return { kind: err.kind === "gone" ? "gone" : "error", message: err.message };
    logger.warn({ err }, "falha ao ler página de evento");
    return { kind: "error", message: "Não foi possível ler a página." };
  }
}
