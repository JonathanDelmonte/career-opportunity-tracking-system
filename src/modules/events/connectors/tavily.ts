import { fetchJson } from "@/modules/sources/http";
import { SourceError } from "@/modules/sources/types";
import { oneLine, safeUrl, stripTracking, tidyText, truncate } from "@/modules/sources/text";

/**
 * Busca na web pela API da Tavily, com a chave da própria pessoa (plano gratuito: 1.000 créditos por mês;
 * uma busca básica gasta 1). Só o texto da busca sai do Farol: tema, lugar e período.
 */

const API = "https://api.tavily.com/search";
const USAGE_API = "https://api.tavily.com/usage";
export const TAVILY_MAX_RESULTS = 10;
/** Texto guardado de cada página: o bastante para a IA achar o evento sem estourar o limite dela. */
export const PAGE_TEXT_MAX = 12_000;

/** Países aceitos para dar preferência aos resultados (o nome, em inglês e em minúsculas). */
const COUNTRIES: Record<string, string> = {
  BR: "brazil", PT: "portugal", IT: "italy", ES: "spain", FR: "france", DE: "germany", CH: "switzerland", AT: "austria", BE: "belgium",
  NL: "netherlands", IE: "ireland", GB: "united kingdom", US: "united states", CA: "canada", AR: "argentina", CL: "chile", CO: "colombia",
  MX: "mexico", UY: "uruguay", PL: "poland", SE: "sweden", NO: "norway", DK: "denmark", FI: "finland",
};

export interface WebResult {
  url: string;
  title: string;
  snippet: string | null;
  content: string | null;
}

interface Response {
  results?: { title?: string; url?: string; content?: string; raw_content?: string | null }[];
}

export function parseTavily(data: Response): WebResult[] {
  const seen = new Set<string>();
  return (data.results ?? []).flatMap((r) => {
    const url = safeUrl(stripTracking(r.url ?? ""));
    const title = oneLine(r.title, 240);
    if (!url || !title || seen.has(url)) return [];
    seen.add(url);
    const content = tidyText(r.raw_content ?? "");
    return [{ url, title, snippet: oneLine(r.content, 400), content: truncate(content || null, PAGE_TEXT_MAX) }];
  });
}

export async function searchTavily(apiKey: string, query: string, opts: { country?: string | null; maxResults?: number; withContent?: boolean } = {}): Promise<WebResult[]> {
  const country = opts.country ? COUNTRIES[opts.country] : undefined;
  try {
    const data = await fetchJson<Response>(API, "Tavily", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        query: query.slice(0, 380),
        topic: "general",
        search_depth: "basic",
        max_results: opts.maxResults ?? TAVILY_MAX_RESULTS,
        include_raw_content: opts.withContent === false ? false : "text",
        // Com `auto_parameters`, a Tavily pode trocar a busca básica pela avançada, que custa o dobro.
        auto_parameters: false,
        ...(country ? { country } : {}),
      }),
      timeoutMs: 30_000,
      maxBytes: 10 * 1024 * 1024,
      keyed: true,
    });
    return parseTavily(data);
  } catch (err) {
    if (err instanceof SourceError && (err.status === 432 || err.status === 433))
      throw new SourceError("Tavily: os créditos do seu plano acabaram. Eles voltam no próximo mês.", "rate_limited", err.status);
    throw err;
  }
}

export interface TavilyUsage {
  used: number;
  limit: number | null;
}

/** Créditos usados no mês. Não gasta crédito, então também serve para conferir a chave. */
export async function tavilyUsage(apiKey: string): Promise<TavilyUsage> {
  const data = await fetchJson<{ key?: { usage?: number; limit?: number | null }; account?: { plan_usage?: number; plan_limit?: number | null } }>(USAGE_API, "Tavily", {
    headers: { authorization: `Bearer ${apiKey}` },
    timeoutMs: 15_000,
    maxBytes: 256 * 1024,
    retry: false,
    keyed: true,
  });
  return { used: data.account?.plan_usage ?? data.key?.usage ?? 0, limit: data.account?.plan_limit ?? data.key?.limit ?? null };
}
