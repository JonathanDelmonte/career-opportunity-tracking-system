import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Jooble — API REST de busca de vagas com chave gratuita (cadastro em jooble.org/api/about).
 * Plano gratuito: 100 consultas por dia por chave, renovadas à meia-noite UTC; erro 403 = chave
 * inválida, 429 = limite atingido. A chave vale para o domínio do país em que foi criada.
 */

export const JOOBLE_DEFAULT_HOST = "br.jooble.org";

/** País do domínio do Jooble ("br.jooble.org" → "BR"; "jooble.org" → null). */
export function joobleHostCountry(host: string): string | null {
  const m = host.match(/^([a-z]{2})\.jooble\.org$/i);
  if (!m) return null;
  const code = m[1]!.toUpperCase();
  return code === "UK" ? "GB" : code;
}

export function isValidJoobleHost(host: string): boolean {
  return /^([a-z]{2}\.)?jooble\.org$/i.test(host);
}

export interface JoobleCredentials {
  apiKey: string;
  host: string;
}

export interface JoobleQuery {
  keyword: string;
  location: string;
  page?: number;
}

interface JoobleJob {
  id: string | number;
  title?: string;
  location?: string;
  snippet?: string;
  salary?: string;
  source?: string;
  type?: string;
  link?: string;
  company?: string;
  updated?: string;
}

export function parseJooble(json: unknown, host: string): RawPosting[] {
  const jobs = (json as { jobs?: JoobleJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Jooble: resposta sem a lista de vagas.", "invalid_response");
  const hostCountry = joobleHostCountry(host);
  return jobs
    .filter((j) => j && j.id !== undefined && j.link && j.title)
    .map((j) => ({
      externalId: String(j.id),
      url: j.link!,
      sourceUrl: j.link!,
      title: htmlToText(j.title),
      company: j.company?.trim() || null,
      locationText: j.location?.trim() || null,
      countryCodes: hostCountry ? [hostCountry] : [],
      employmentFields: [j.type],
      salary: j.salary ? { text: j.salary } : null,
      description: htmlToText(j.snippet),
      tags: [],
      postedAt: parseDate(j.updated, { assumeUtc: true }),
    }));
}

export async function searchJooble(q: JoobleQuery, creds: JoobleCredentials): Promise<RawPosting[]> {
  if (!isValidJoobleHost(creds.host)) throw new SourceError("Jooble: domínio inválido.", "invalid_response");
  const body = JSON.stringify({ keywords: q.keyword, location: q.location, page: String(q.page ?? 1), ResultOnPage: "50", companysearch: "false" });
  const json = await fetchJson(`https://${creds.host}/api/${encodeURIComponent(creds.apiKey)}`, "Jooble", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keyed: true,
  });
  return parseJooble(json, creds.host);
}
