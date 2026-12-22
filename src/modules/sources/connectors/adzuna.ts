import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Adzuna — API de busca de vagas com chave gratuita (app_id + app_key; https://developer.adzuna.com).
 * Termos: identificar a Adzuna em cada vaga exibida, com link, e levar a pessoa pelo redirect_url.
 * Os limites de uso aparecem no painel da conta; o Farol usa um teto diário conservador e ajustável.
 */

export const ADZUNA_BASE = "https://api.adzuna.com/v1/api/jobs";

/** Países atendidos pela API (código usado na URL → ISO e moeda). */
export const ADZUNA_COUNTRIES: Record<string, { iso: string; currency: string }> = {
  gb: { iso: "GB", currency: "GBP" },
  us: { iso: "US", currency: "USD" },
  at: { iso: "AT", currency: "EUR" },
  au: { iso: "AU", currency: "AUD" },
  be: { iso: "BE", currency: "EUR" },
  br: { iso: "BR", currency: "BRL" },
  ca: { iso: "CA", currency: "CAD" },
  ch: { iso: "CH", currency: "CHF" },
  de: { iso: "DE", currency: "EUR" },
  es: { iso: "ES", currency: "EUR" },
  fr: { iso: "FR", currency: "EUR" },
  in: { iso: "IN", currency: "INR" },
  it: { iso: "IT", currency: "EUR" },
  mx: { iso: "MX", currency: "MXN" },
  nl: { iso: "NL", currency: "EUR" },
  nz: { iso: "NZ", currency: "NZD" },
  pl: { iso: "PL", currency: "PLN" },
  sg: { iso: "SG", currency: "SGD" },
  za: { iso: "ZA", currency: "ZAR" },
};

/** Código Adzuna para um país ISO, se a API atender o país. */
export function adzunaCountry(iso: string): string | null {
  const entry = Object.entries(ADZUNA_COUNTRIES).find(([, v]) => v.iso === iso.toUpperCase());
  return entry?.[0] ?? null;
}

export interface AdzunaCredentials {
  appId: string;
  appKey: string;
}

export interface AdzunaQuery {
  country: string;
  keyword: string;
  where?: string | null;
  maxDaysOld?: number | null;
  page?: number;
}

interface AdzunaJob {
  id: string | number;
  title?: string;
  description?: string;
  redirect_url?: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
  salary_min?: number;
  salary_max?: number;
  salary_is_predicted?: string | number;
  contract_type?: string;
  contract_time?: string;
  category?: { label?: string };
}

export function parseAdzuna(json: unknown, country: string): RawPosting[] {
  const results = (json as { results?: AdzunaJob[] })?.results;
  if (!Array.isArray(results)) throw new SourceError("Adzuna: resposta sem a lista de vagas.", "invalid_response");
  const info = ADZUNA_COUNTRIES[country];
  return results
    .filter((j) => j && j.id && j.redirect_url && j.title)
    .map((j) => {
      // Salário estimado pela própria Adzuna não é dado do anúncio: não é exibido como salário.
      const predicted = String(j.salary_is_predicted ?? "0") === "1";
      const area = j.location?.area ?? [];
      return {
        externalId: `${country}:${j.id}`,
        url: j.redirect_url!,
        sourceUrl: j.redirect_url!,
        title: htmlToText(j.title),
        company: j.company?.display_name ?? null,
        locationText: j.location?.display_name ?? (area.length ? area.slice().reverse().join(", ") : null),
        countryCodes: info ? [info.iso] : [],
        employmentFields: [j.contract_type, j.contract_time],
        salary:
          !predicted && (j.salary_min || j.salary_max)
            ? { min: j.salary_min ?? null, max: j.salary_max ?? null, currency: info?.currency ?? null, period: "YEAR" as const }
            : null,
        description: htmlToText(j.description),
        tags: j.category?.label ? [j.category.label] : [],
        postedAt: parseDate(j.created),
      } satisfies RawPosting;
    });
}

export function adzunaUrl(q: AdzunaQuery, creds: AdzunaCredentials): string {
  const params = new URLSearchParams({
    app_id: creds.appId,
    app_key: creds.appKey,
    what: q.keyword,
    results_per_page: "50",
    sort_by: "date",
    "content-type": "application/json",
  });
  if (q.where) params.set("where", q.where);
  if (q.maxDaysOld) params.set("max_days_old", String(q.maxDaysOld));
  return `${ADZUNA_BASE}/${q.country}/search/${q.page ?? 1}?${params}`;
}

export async function searchAdzuna(q: AdzunaQuery, creds: AdzunaCredentials): Promise<RawPosting[]> {
  if (!ADZUNA_COUNTRIES[q.country]) throw new SourceError(`Adzuna não atende o país "${q.country}".`, "invalid_response");
  return parseAdzuna(await fetchJson(adzunaUrl(q, creds), "Adzuna", { keyed: true }), q.country);
}
