import { parseLocalInput } from "@/lib/timezone";
import { fetchJson } from "../http";
import { countryFromName } from "../location";
import { tidyText } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * JobTech JobSearch — API do serviço público de empregos da Suécia (Arbetsförmedlingen), sem chave
 * (https://jobsearch.api.jobtechdev.se). Os anúncios têm licença CC0. A consulta pede só os campos usados
 * aqui: contatos do anúncio, telefone e e-mail do empregador nem chegam ao Farol.
 */

export const JOBTECH_URL = "https://jobsearch.api.jobtechdev.se/search";
const ZONE = "Europe/Stockholm";

const FIELDS =
  "total{value},hits{id,headline,webpage_url,removed,publication_date,application_deadline,description{text},employer{name},workplace_address{municipality,city,region,country},workplace_model{label},working_hours_type{label},employment_type{label},duration{label},occupation{label},occupation_field{label}}";

interface Labeled {
  label?: string | null;
}

interface JobTechAd {
  id: string;
  headline: string;
  webpage_url: string;
  removed?: boolean;
  publication_date?: string;
  application_deadline?: string;
  description?: { text?: string | null };
  employer?: { name?: string | null };
  workplace_address?: { municipality?: string | null; city?: string | null; region?: string | null; country?: string | null };
  workplace_model?: Labeled | null;
  working_hours_type?: Labeled | null;
  employment_type?: Labeled | null;
  duration?: Labeled | null;
  occupation?: Labeled | null;
  occupation_field?: Labeled | null;
}

const WORKPLACE: [RegExp, "REMOTE" | "HYBRID" | "ONSITE"][] = [
  [/^distans/i, "REMOTE"],
  [/^hybrid/i, "HYBRID"],
  [/på plats/i, "ONSITE"],
];

/** Vínculos da lista oficial, em palavras que a classificação do Farol conhece. */
const EMPLOYMENT: [RegExp, string][] = [
  [/^heltid/i, "full time"],
  [/^deltid/i, "part time"],
  [/^tillsvidare|^tills vidare/i, "permanent"],
  [/^tidsbegränsad/i, "fixed term"],
  [/sommarjobb|feriejobb|^säsong/i, "temporary"],
];

const translated = <T>(rules: [RegExp, T][], label: string | null | undefined): T | null => (label ? (rules.find(([re]) => re.test(label))?.[1] ?? null) : null);

export function parseJobTech(json: unknown): RawPosting[] {
  const hits = (json as { hits?: JobTechAd[] } | null)?.hits;
  if (!Array.isArray(hits)) throw new SourceError("JobTech: resposta sem a lista de vagas.", "invalid_response");
  return hits
    .filter((h) => h && h.id && h.webpage_url && h.headline && !h.removed)
    .map((h) => {
      const at = h.workplace_address ?? {};
      const country = countryFromName(at.country) ?? (at.country ? null : "SE");
      return {
        externalId: h.id,
        url: h.webpage_url,
        sourceUrl: h.webpage_url,
        title: h.headline,
        company: h.employer?.name ?? null,
        locationText: [at.municipality ?? at.city, at.region, at.country ?? "Sverige"].filter(Boolean).join(", "),
        countryCodes: country ? [country] : [],
        workMode: translated(WORKPLACE, h.workplace_model?.label),
        employmentFields: [h.working_hours_type?.label, h.employment_type?.label, h.duration?.label].map((label) => translated(EMPLOYMENT, label)),
        description: tidyText(h.description?.text ?? "") || null,
        tags: [h.occupation?.label, h.occupation_field?.label].filter((t): t is string => Boolean(t)),
        // Datas sem fuso, no horário da Suécia.
        postedAt: parseLocalInput(h.publication_date, ZONE),
        expiresAt: parseLocalInput(h.application_deadline, ZONE),
      } satisfies RawPosting;
    });
}

export async function searchJobTech(q: { keyword: string; maxDaysOld?: number | null }): Promise<RawPosting[]> {
  const params = new URLSearchParams({ q: q.keyword, limit: "50", sort: "pubdate-desc" });
  // A fonte aceita a idade máxima em minutos.
  if (q.maxDaysOld) params.set("published-after", String(q.maxDaysOld * 24 * 60));
  return parseJobTech(await fetchJson(`${JOBTECH_URL}?${params}`, "JobTech", { headers: { "x-fields": FIELDS, "x-feature-freetext-bool-method": "and" } }));
}
