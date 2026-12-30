import { levelHints } from "../classify";
import { fetchJson } from "../http";
import { periodFrom } from "../salary";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Jobicy — API pública de vagas remotas dos últimos dias, sem chave (https://jobicy.com/jobs-rss-feed).
 * Termos: dar crédito ao Jobicy com link direto e levar o botão de candidatura ao endereço da vaga que a
 * API informa; consultar no máximo de hora em hora e evitar o minuto 00.
 */

export const JOBICY_URL = "https://jobicy.com/api/jobs";

interface JobicyJob {
  id: number;
  url: string;
  jobTitle: string;
  companyName?: string;
  jobIndustry?: string[];
  jobType?: string[];
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
  expiryDate?: string;
  salaryMin?: number | string | null;
  salaryMax?: number | string | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
}

/** "Director" fica de fora: o site usa esse nível também em vagas técnicas sem liderança. Quem é diretor de fato diz no título. */
const levels = (value: string | undefined): string[] => levelHints(...(value ?? "").replace(/midweight/i, "mid level").split(",").filter((l) => !/director/i.test(l)));

const amount = (value: number | string | null | undefined): number | null => (Number(value) > 0 ? Number(value) : null);

export function parseJobicy(json: unknown): RawPosting[] {
  const jobs = (json as { jobs?: JobicyJob[] } | null)?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Jobicy: resposta sem a lista de vagas.", "invalid_response");
  return jobs
    .filter((j) => j && j.id && j.url && j.jobTitle)
    .map((j) => {
      const geo = j.jobGeo?.replace(/\s+/g, " ").trim() || null;
      const [min, max] = [amount(j.salaryMin), amount(j.salaryMax)];
      return {
        externalId: String(j.id),
        url: j.url,
        sourceUrl: j.url,
        title: j.jobTitle,
        company: j.companyName ?? null,
        locationText: geo,
        remoteRestriction: geo,
        workMode: "REMOTE" as const,
        employmentFields: j.jobType ?? [],
        seniorityHints: levels(j.jobLevel),
        salary: min || max ? { min, max, currency: j.salaryCurrency ?? null, period: periodFrom(j.salaryPeriod) } : null,
        description: htmlToText(j.jobDescription) || htmlToText(j.jobExcerpt) || null,
        tags: j.jobIndustry ?? [],
        postedAt: parseDate(j.pubDate),
        expiresAt: parseDate(j.expiryDate, { lastDay: true }),
      } satisfies RawPosting;
    });
}

export async function searchJobicy(keyword: string): Promise<RawPosting[]> {
  return parseJobicy(await fetchJson(`${JOBICY_URL}?${new URLSearchParams({ count: "100", tag: keyword })}`, "Jobicy"));
}
