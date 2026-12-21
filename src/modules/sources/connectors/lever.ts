import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Lever Postings API — pública, sem chave (https://github.com/lever/postings-api).
 * Quadros hospedados na UE usam api.eu.lever.co. Lista todas as vagas publicadas.
 */

export function leverHost(eu: boolean) {
  return eu ? "https://api.eu.lever.co/v0/postings" : "https://api.lever.co/v0/postings";
}

interface LeverPosting {
  id: string;
  text: string;
  categories?: { commitment?: string; location?: string; team?: string; department?: string; allLocations?: string[] };
  country?: string | null;
  workplaceType?: string | null;
  createdAt?: number;
  hostedUrl: string;
  applyUrl?: string;
  descriptionPlain?: string;
  description?: string;
  lists?: { text?: string; content?: string }[];
  additionalPlain?: string;
  salaryRange?: { currency?: string; interval?: string; min?: number; max?: number } | null;
}

const WORKPLACE: Record<string, "REMOTE" | "HYBRID" | "ONSITE"> = { remote: "REMOTE", hybrid: "HYBRID", "on-site": "ONSITE", onsite: "ONSITE" };

export function parseLever(json: unknown, boardLabel: string | null): RawPosting[] {
  if (!Array.isArray(json)) throw new SourceError("Lever: resposta sem a lista de vagas.", "invalid_response");
  return (json as LeverPosting[])
    .filter((p) => p && p.id && p.hostedUrl && p.text)
    .map((p) => {
      const lists = (p.lists ?? []).map((l) => `${l.text ?? ""}\n${htmlToText(l.content)}`).join("\n\n");
      const description = [p.descriptionPlain ?? htmlToText(p.description), lists, p.additionalPlain ?? ""].filter(Boolean).join("\n\n");
      const range = p.salaryRange;
      const interval = range?.interval?.toLowerCase() ?? "";
      return {
        externalId: p.id,
        url: p.hostedUrl,
        sourceUrl: p.hostedUrl,
        title: p.text,
        company: boardLabel,
        locationText: p.categories?.allLocations?.join("; ") || p.categories?.location || null,
        countryCodes: p.country && /^[A-Z]{2}$/.test(p.country) ? [p.country] : [],
        workMode: WORKPLACE[(p.workplaceType ?? "").toLowerCase()] ?? null,
        employmentFields: [p.categories?.commitment],
        description,
        tags: [p.categories?.team, p.categories?.department].filter((t): t is string => Boolean(t)),
        postedAt: parseDate(p.createdAt),
        salary:
          range && (range.min || range.max)
            ? {
                min: range.min ?? null,
                max: range.max ?? null,
                currency: range.currency ?? null,
                period: interval.includes("hour") ? "HOUR" : interval.includes("month") ? "MONTH" : interval.includes("year") ? "YEAR" : null,
              }
            : null,
      } satisfies RawPosting;
    });
}

export async function fetchLever(slug: string, eu: boolean, boardLabel: string | null): Promise<RawPosting[]> {
  return parseLever(await fetchJson(`${leverHost(eu)}/${encodeURIComponent(slug)}?mode=json`, "Lever"), boardLabel);
}

/** Confere se o quadro existe (a API devolve 404 para quadros desconhecidos). */
export async function describeLever(slug: string, eu: boolean): Promise<{ label: string; count: number }> {
  const list = await fetchJson<unknown[]>(`${leverHost(eu)}/${encodeURIComponent(slug)}?mode=json&limit=1`, "Lever");
  if (!Array.isArray(list)) throw new SourceError("Lever: resposta inesperada.", "invalid_response");
  return { label: slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), count: list.length };
}
