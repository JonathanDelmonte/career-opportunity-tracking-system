import { fetchJson } from "../http";
import { htmlToText, parseDate } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Remotive — API pública de vagas remotas (https://remotive.com/api-documentation).
 * Termos: no máximo 4 consultas por dia; citar a Remotive e levar ao link da vaga na Remotive;
 * não repassar as vagas a outros sites. O Farol lê o feed completo a cada 6 horas.
 */

export const REMOTIVE_URL = "https://remotive.com/api/remote-jobs";

interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name?: string;
  category?: string;
  tags?: string[];
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  salary?: string;
  description?: string;
}

const JOB_TYPE: Record<string, string> = {
  full_time: "full time",
  part_time: "part time",
  contract: "contract",
  freelance: "freelance",
  internship: "internship",
};

export function parseRemotive(json: unknown): RawPosting[] {
  const jobs = (json as { jobs?: RemotiveJob[] })?.jobs;
  if (!Array.isArray(jobs)) throw new SourceError("Remotive: resposta sem a lista de vagas.", "invalid_response");
  return jobs
    .filter((j) => j && j.id && j.url && j.title)
    .map((j) => ({
      externalId: String(j.id),
      url: j.url,
      sourceUrl: j.url,
      title: j.title,
      company: j.company_name ?? null,
      locationText: j.candidate_required_location ?? null,
      remoteRestriction: j.candidate_required_location || "Worldwide",
      workMode: "REMOTE" as const,
      employmentFields: [JOB_TYPE[j.job_type ?? ""] ?? j.job_type ?? null],
      salary: j.salary ? { text: j.salary } : null,
      description: htmlToText(j.description),
      tags: [...(j.category ? [j.category] : []), ...(j.tags ?? [])],
      postedAt: parseDate(j.publication_date, { assumeUtc: true }),
    }));
}

export async function fetchRemotive(): Promise<RawPosting[]> {
  return parseRemotive(await fetchJson(REMOTIVE_URL, "Remotive"));
}
