import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Arbeitnow — API pública de vagas na Europa, sem chave (https://www.arbeitnow.com/blog/job-board-api).
 * Atualizada de hora em hora, ordenada da mais recente para a mais antiga. O Farol lê só as páginas
 * novas desde a última leitura (até 3 por vez) e pede que se use com moderação, como os termos pedem.
 */

export const ARBEITNOW_URL = "https://www.arbeitnow.com/api/job-board-api";
export const ARBEITNOW_MAX_PAGES = 3;

interface ArbeitnowJob {
  slug: string;
  company_name?: string;
  title: string;
  description?: string;
  remote?: boolean;
  url: string;
  tags?: string[];
  job_types?: string[];
  location?: string;
  created_at?: number;
}

export function parseArbeitnow(json: unknown): { postings: RawPosting[]; hasNext: boolean } {
  const body = json as { data?: ArbeitnowJob[]; links?: { next?: string | null } };
  if (!Array.isArray(body?.data)) throw new SourceError("Arbeitnow: resposta sem a lista de vagas.", "invalid_response");
  const postings = body.data
    .filter((j) => j && j.slug && j.url && j.title)
    .map((j) => ({
      externalId: j.slug,
      url: j.url,
      sourceUrl: j.url,
      title: j.title,
      company: j.company_name ?? null,
      locationText: j.location || null,
      workMode: j.remote ? ("REMOTE" as const) : null,
      remoteRestriction: j.remote ? j.location || null : null,
      employmentFields: j.job_types ?? [],
      seniorityHints: j.job_types ?? [],
      description: htmlToText(j.description),
      tags: j.tags ?? [],
      postedAt: parseDate(j.created_at),
    }));
  return { postings, hasNext: Boolean(body.links?.next) };
}

/**
 * Lê as páginas mais recentes. Para na primeira que traz alguma vaga já conhecida (`anyKnown`),
 * pois as seguintes já foram lidas antes.
 */
export async function fetchArbeitnow(anyKnown: (externalIds: string[]) => Promise<boolean>): Promise<{ postings: RawPosting[]; pages: number }> {
  const all: RawPosting[] = [];
  let pages = 0;
  for (let page = 1; page <= ARBEITNOW_MAX_PAGES; page++) {
    const json = await fetchJson(`${ARBEITNOW_URL}?page=${page}`, "Arbeitnow");
    const { postings, hasNext } = parseArbeitnow(json);
    pages++;
    all.push(...postings);
    if (!hasNext || postings.length === 0 || (await anyKnown(postings.map((p) => p.externalId)))) break;
  }
  return { postings: all, pages };
}
