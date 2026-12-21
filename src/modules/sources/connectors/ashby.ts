import { fetchJson } from "../http";
import { periodFrom } from "../salary";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Ashby Job Postings API — pública, sem chave
 * (https://developers.ashbyhq.com/docs/public-job-posting-api). Lista as vagas publicadas do quadro.
 */

const BASE = "https://api.ashbyhq.com/posting-api/job-board";

interface AshbyJob {
  id: string;
  title: string;
  department?: string;
  team?: string;
  employmentType?: string;
  location?: string;
  secondaryLocations?: { location?: string }[];
  publishedAt?: string;
  isListed?: boolean;
  isRemote?: boolean;
  workplaceType?: string | null;
  address?: { postalAddress?: { addressCountry?: string; addressLocality?: string; addressRegion?: string } } | null;
  jobUrl: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  compensation?: {
    compensationTierSummary?: string | null;
    summaryComponents?: { compensationType?: string; interval?: string; currencyCode?: string; minValue?: number | null; maxValue?: number | null }[];
  } | null;
}

const WORKPLACE: Record<string, "REMOTE" | "HYBRID" | "ONSITE"> = { remote: "REMOTE", hybrid: "HYBRID", onsite: "ONSITE" };

const EMPLOYMENT: Record<string, string> = {
  FullTime: "full time",
  PartTime: "part time",
  Intern: "internship",
  Contract: "contract",
  Temporary: "temporary",
};

export function parseAshby(json: unknown, boardLabel: string | null): RawPosting[] {
  const jobs = (json as { jobs?: AshbyJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Ashby: resposta sem a lista de vagas.", "invalid_response");
  return jobs
    .filter((j) => j && j.id && j.jobUrl && j.title && j.isListed !== false)
    .map((j) => {
      const salary = j.compensation?.summaryComponents?.find((c) => c.compensationType === "Salary" && (c.minValue || c.maxValue));
      const locations = [j.location, ...(j.secondaryLocations ?? []).map((s) => s.location)].filter(Boolean).join("; ");
      const country = j.address?.postalAddress?.addressCountry;
      const workMode = WORKPLACE[(j.workplaceType ?? "").toLowerCase()] ?? (j.isRemote ? "REMOTE" : null);
      return {
        externalId: j.id,
        url: j.jobUrl,
        sourceUrl: j.jobUrl,
        title: j.title,
        company: boardLabel,
        locationText: [locations, country && !locations.includes(country) ? country : null].filter(Boolean).join(", ") || null,
        workMode,
        employmentFields: [EMPLOYMENT[j.employmentType ?? ""] ?? j.employmentType],
        description: j.descriptionPlain ?? htmlToText(j.descriptionHtml),
        tags: [j.department, j.team].filter((t): t is string => Boolean(t)),
        postedAt: parseDate(j.publishedAt),
        salary: salary
          ? {
              min: salary.minValue ?? null,
              max: salary.maxValue ?? null,
              currency: salary.currencyCode ?? null,
              period: periodFrom(salary.interval),
              text: j.compensation?.compensationTierSummary ?? null,
            }
          : j.compensation?.compensationTierSummary
            ? { text: j.compensation.compensationTierSummary }
            : null,
      } satisfies RawPosting;
    });
}

export async function fetchAshby(name: string, boardLabel: string | null): Promise<RawPosting[]> {
  return parseAshby(await fetchJson(`${BASE}/${encodeURIComponent(name)}?includeCompensation=true`, "Ashby"), boardLabel);
}

export async function describeAshby(name: string): Promise<{ label: string; count: number }> {
  const body = await fetchJson<{ jobs?: unknown[] }>(`${BASE}/${encodeURIComponent(name)}`, "Ashby");
  if (!Array.isArray(body?.jobs)) throw new SourceError("Ashby: quadro de vagas não encontrado.", "not_found");
  return { label: name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), count: body.jobs.length };
}
