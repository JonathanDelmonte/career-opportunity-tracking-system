import { fetchJson } from "../http";
import { periodFrom } from "../salary";
import { htmlToText, parseDate, titleFromSlug } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Recruitee Careers Site API — pública, sem chave (https://docs.recruitee.com/reference/offers).
 * Lista as vagas publicadas no site de carreiras da empresa. O e-mail interno e as perguntas do
 * formulário, que também vêm na resposta, não são guardados.
 */

interface RecruiteeOffer {
  id: number;
  title: string;
  careers_url: string;
  description?: string;
  requirements?: string;
  company_name?: string;
  department?: string | null;
  category_code?: string | null;
  tags?: string[];
  remote?: boolean;
  hybrid?: boolean;
  on_site?: boolean;
  location?: string;
  country_code?: string;
  locations?: { city?: string; state?: string; country?: string; country_code?: string }[];
  employment_type_code?: string | null;
  experience_code?: string | null;
  salary?: { min?: string | null; max?: string | null; currency?: string | null; period?: string | null } | null;
  published_at?: string;
  close_at?: string | null;
}

const words = (code: string | null | undefined): string => (code ?? "").replace(/_/g, " ");
const amount = (value: string | null | undefined): number | null => (Number(value) > 0 ? Number(value) : null);

export function parseRecruitee(json: unknown, slug: string, boardLabel: string | null): RawPosting[] {
  const offers = (json as { offers?: RecruiteeOffer[] } | null)?.offers;
  if (!Array.isArray(offers)) throw new SourceError("Recruitee: resposta sem a lista de vagas.", "invalid_response");
  return offers
    .filter((o) => o && o.id && o.careers_url && o.title)
    .map((o) => {
      const places = (o.locations ?? []).map((l) => [l.city, l.state !== l.city ? l.state : null, l.country].filter(Boolean).join(", ")).filter(Boolean);
      const [min, max] = [amount(o.salary?.min), amount(o.salary?.max)];
      return {
        externalId: `${slug}:${o.id}`,
        url: o.careers_url,
        sourceUrl: o.careers_url,
        title: o.title,
        company: o.company_name ?? boardLabel,
        locationText: [...new Set(places)].join("; ") || o.location || null,
        countryCodes: [o.country_code, ...(o.locations ?? []).map((l) => l.country_code)].flatMap((c) => (c ? [c.toUpperCase()] : [])),
        workMode: o.remote ? ("REMOTE" as const) : o.hybrid ? ("HYBRID" as const) : o.on_site ? ("ONSITE" as const) : null,
        employmentFields: [words(o.employment_type_code)],
        seniorityHints: [words(o.experience_code)],
        salary: min || max ? { min, max, currency: o.salary?.currency ?? null, period: periodFrom(o.salary?.period) } : null,
        description: [htmlToText(o.description), htmlToText(o.requirements)].filter(Boolean).join("\n\n"),
        tags: [o.department ?? "", words(o.category_code), ...(o.tags ?? [])].filter(Boolean),
        postedAt: parseDate(o.published_at),
        expiresAt: parseDate(o.close_at, { lastDay: true }),
      } satisfies RawPosting;
    });
}

/** O nome da empresa faz parte do endereço do servidor: um redirecionamento para fora do Recruitee não é seguido. */
const readOffers = (slug: string) => fetchJson(`https://${slug}.recruitee.com/api/offers/`, "Recruitee", { redirect: "error" });

export async function fetchRecruitee(slug: string, boardLabel: string | null): Promise<RawPosting[]> {
  return parseRecruitee(await readOffers(slug), slug, boardLabel);
}

export async function describeRecruitee(slug: string): Promise<{ label: string; count: number }> {
  const jobs = parseRecruitee(await readOffers(slug), slug, null);
  return { label: jobs.find((j) => j.company)?.company ?? titleFromSlug(slug), count: jobs.length };
}
