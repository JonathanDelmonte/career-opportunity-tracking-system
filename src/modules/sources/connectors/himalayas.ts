import { fetchJson } from "../http";
import { periodFrom } from "../salary";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Himalayas — API pública de vagas remotas (https://himalayas.app/api).
 * Sem chave: limites menores; com chave gratuita: 60 consultas/minuto e 10.000/dia.
 * Termos: usar o applicationLink sem alterações no botão de candidatura, mostrar link visível
 * para a vaga na Himalayas, não repassar as vagas a outros sites e retirar vagas expiradas.
 */

export const HIMALAYAS_SEARCH_URL = "https://himalayas.app/jobs/api/search";

interface HimalayasJob {
  title: string;
  excerpt?: string;
  companyName?: string;
  employmentType?: string;
  minSalary?: number | null;
  maxSalary?: number | null;
  salaryPeriod?: string | null;
  currency?: string | null;
  seniority?: string[];
  locationRestrictions?: string[];
  categories?: string[];
  parentCategories?: string[];
  description?: string;
  pubDate?: number;
  expiryDate?: number;
  applicationLink: string;
  guid: string;
}

export function parseHimalayas(json: unknown): RawPosting[] {
  const jobs = (json as { jobs?: HimalayasJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Himalayas: resposta sem a lista de vagas.", "invalid_response");
  return jobs
    .filter((j) => j && j.guid && j.applicationLink && j.title)
    .map((j) => {
      const restrictions = (j.locationRestrictions ?? []).filter(Boolean);
      return {
        externalId: j.guid,
        url: j.applicationLink,
        sourceUrl: j.guid,
        title: j.title,
        company: j.companyName ?? null,
        locationText: restrictions.length ? restrictions.join(", ") : "Worldwide",
        remoteRestriction: restrictions.length ? restrictions.join(", ") : "Worldwide",
        workMode: "REMOTE" as const,
        employmentFields: [j.employmentType],
        seniorityHints: j.seniority ?? [],
        salary:
          j.minSalary || j.maxSalary
            ? { min: j.minSalary ?? null, max: j.maxSalary ?? null, currency: j.currency ?? null, period: periodFrom(j.salaryPeriod) }
            : null,
        description: htmlToText(j.description) || j.excerpt || null,
        tags: [...(j.parentCategories ?? []), ...(j.categories ?? []).map((c) => c.replace(/-/g, " "))],
        postedAt: parseDate(j.pubDate),
        expiresAt: parseDate(j.expiryDate, { lastDay: true }),
      } satisfies RawPosting;
    });
}

export interface HimalayasQuery {
  keyword: string;
  page?: number;
}

export function himalayasUrl(q: HimalayasQuery): string {
  const params = new URLSearchParams({ q: q.keyword, sort: "recent", page: String(q.page ?? 1) });
  return `${HIMALAYAS_SEARCH_URL}?${params}`;
}

export async function searchHimalayas(q: HimalayasQuery, apiKey: string | null): Promise<RawPosting[]> {
  const headers: Record<string, string> = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
  return parseHimalayas(await fetchJson(himalayasUrl(q), "Himalayas", { headers, keyed: Boolean(apiKey) }));
}
