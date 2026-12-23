import { levelHints } from "../classify";
import { fetchJson } from "../http";
import { htmlToText, parseDate, titleFromSlug } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Workable — lista pública de vagas de cada empresa, sem chave (https://workable.readme.io/reference/jobs-1).
 * O endereço documentado redireciona para o serviço que alimenta o quadro de vagas dos sites das empresas.
 */

const BASE = "https://www.workable.com/api/accounts";

interface WorkableJob {
  title: string;
  shortcode: string;
  url: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string;
  function?: string;
  industry?: string;
  experience?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  locations?: { country?: string; countryCode?: string; city?: string; region?: string | null; hidden?: boolean }[];
  description?: string;
}

interface WorkableAccount {
  name?: string;
  jobs?: WorkableJob[];
}

function accountOf(json: unknown): { name: string | null; jobs: WorkableJob[] } {
  const account = json as WorkableAccount | null;
  if (!Array.isArray(account?.jobs)) throw new SourceError("Workable: resposta sem a lista de vagas.", "invalid_response");
  return { name: account.name?.trim() || null, jobs: account.jobs };
}

export function parseWorkable(json: unknown, boardLabel: string | null): RawPosting[] {
  const { name, jobs } = accountOf(json);
  return jobs
    .filter((j) => j && j.shortcode && j.url && j.title)
    .map((j) => {
      // A empresa pode esconder o local de uma vaga; o que ela escondeu não entra.
      const places = (j.locations ?? []).filter((l) => l && !l.hidden);
      const text = places.length ? places.map((l) => [l.city, l.region, l.country].filter(Boolean).join(", ")) : j.locations?.length ? [] : [[j.city, j.state, j.country].filter(Boolean).join(", ")];
      return {
        externalId: j.shortcode,
        url: j.url,
        sourceUrl: j.url,
        title: j.title,
        company: name ?? boardLabel,
        locationText: [...new Set(text.filter(Boolean))].join("; ") || null,
        countryCodes: places.flatMap((l) => (l.countryCode ? [l.countryCode.toUpperCase()] : [])),
        workMode: j.telecommuting ? ("REMOTE" as const) : null,
        employmentFields: [j.employment_type],
        seniorityHints: levelHints(j.experience),
        description: htmlToText(j.description),
        tags: [j.department, j.function, j.industry].filter((t): t is string => Boolean(t)),
        postedAt: parseDate(j.published_on) ?? parseDate(j.created_at),
      } satisfies RawPosting;
    });
}

export async function fetchWorkable(slug: string, boardLabel: string | null): Promise<RawPosting[]> {
  return parseWorkable(await fetchJson(`${BASE}/${encodeURIComponent(slug)}?details=true`, "Workable"), boardLabel);
}

export async function describeWorkable(slug: string): Promise<{ label: string; count: number }> {
  const { name, jobs } = accountOf(await fetchJson(`${BASE}/${encodeURIComponent(slug)}`, "Workable"));
  return { label: name ?? titleFromSlug(slug), count: jobs.length };
}
