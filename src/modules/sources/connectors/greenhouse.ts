import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Greenhouse Job Board API — pública, sem chave, feita para publicar as vagas de cada empresa
 * (https://developers.greenhouse.io/job-board.html). Lista todas as vagas abertas do quadro.
 */

const BASE = "https://boards-api.greenhouse.io/v1/boards";

interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string } | null;
  updated_at?: string;
  first_published?: string | null;
  company_name?: string | null;
  content?: string | null;
  departments?: { name?: string }[];
  offices?: { name?: string }[];
  metadata?: { name?: string; value?: unknown }[] | null;
}

function metadataText(metadata: GreenhouseJob["metadata"]): string[] {
  if (!Array.isArray(metadata)) return [];
  return metadata
    .filter((m) => m && typeof m.name === "string" && /employment|type|contract|commitment|schedule/i.test(m.name))
    .map((m) => (Array.isArray(m.value) ? m.value.join(" ") : String(m.value ?? "")));
}

export function parseGreenhouse(json: unknown, boardLabel: string | null): RawPosting[] {
  const jobs = (json as { jobs?: GreenhouseJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Greenhouse: resposta sem a lista de vagas.", "invalid_response");
  return jobs
    .filter((j) => j && j.id && j.absolute_url && j.title)
    .map((j) => ({
      externalId: String(j.id),
      url: j.absolute_url,
      sourceUrl: j.absolute_url,
      title: j.title,
      company: j.company_name || boardLabel,
      locationText: j.location?.name ?? null,
      employmentFields: metadataText(j.metadata),
      description: htmlToText(j.content),
      tags: [...(j.departments ?? []), ...(j.offices ?? [])].map((d) => d?.name ?? "").filter((n) => n && !/^\d+\s/.test(n)),
      postedAt: parseDate(j.first_published) ?? parseDate(j.updated_at),
    }));
}

export async function fetchGreenhouse(token: string, boardLabel: string | null): Promise<RawPosting[]> {
  return parseGreenhouse(await fetchJson(`${BASE}/${encodeURIComponent(token)}/jobs?content=true`, "Greenhouse"), boardLabel);
}

/** Confere se o quadro existe e devolve o nome da empresa. */
export async function describeGreenhouse(token: string): Promise<{ label: string }> {
  const info = await fetchJson<{ name?: string }>(`${BASE}/${encodeURIComponent(token)}`, "Greenhouse");
  return { label: info?.name?.trim() || token };
}
