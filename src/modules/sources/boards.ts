import { describeAshby } from "./connectors/ashby";
import { describeGreenhouse } from "./connectors/greenhouse";
import { describeLever } from "./connectors/lever";
import { SourceError, type BoardSource } from "./types";

/**
 * Quadros de vagas de empresas (Greenhouse, Lever, Ashby).
 * Referência canônica: "greenhouse:stripe", "lever:palantir", "lever:eu:empresa", "ashby:ramp".
 */

export interface BoardRef {
  source: BoardSource;
  slug: string;
  eu: boolean;
  key: string;
}

const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

function make(source: BoardSource, slug: string, eu = false): BoardRef | null {
  if (!SLUG.test(slug)) return null;
  const clean = source === "greenhouse" ? slug.toLowerCase() : slug;
  return { source, slug: clean, eu, key: eu ? `${source}:eu:${clean}` : `${source}:${clean}` };
}

/** Lê uma referência canônica ("greenhouse:stripe") de volta. */
export function parseBoardKey(key: string): BoardRef | null {
  const parts = key.split(":");
  if (parts.length === 2 && (parts[0] === "greenhouse" || parts[0] === "lever" || parts[0] === "ashby")) return make(parts[0], parts[1]!);
  if (parts.length === 3 && parts[0] === "lever" && parts[1] === "eu") return make("lever", parts[2]!, true);
  return null;
}

/**
 * Reconhece o endereço de um quadro de vagas colado pela pessoa:
 * boards.greenhouse.io/stripe, job-boards.greenhouse.io/stripe, jobs.lever.co/palantir,
 * jobs.eu.lever.co/empresa, jobs.ashbyhq.com/ramp — ou a referência canônica.
 */
export function parseBoardInput(input: string): BoardRef | null {
  const raw = input.trim();
  if (!raw) return null;
  const canonical = parseBoardKey(raw.toLowerCase().startsWith("lever") || raw.toLowerCase().startsWith("ashby") ? raw : raw.toLowerCase());
  if (canonical) return canonical;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);

  if (host.endsWith("greenhouse.io")) {
    const forParam = url.searchParams.get("for");
    if (forParam) return make("greenhouse", forParam);
    // boards-api.greenhouse.io/v1/boards/{token}/jobs
    const boardsIdx = segments.indexOf("boards");
    if (host.startsWith("boards-api") && boardsIdx >= 0 && segments[boardsIdx + 1]) return make("greenhouse", segments[boardsIdx + 1]!);
    if (segments[0] && segments[0] !== "embed") return make("greenhouse", segments[0]);
    return null;
  }
  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    return segments[0] ? make("lever", segments[0], host === "jobs.eu.lever.co") : null;
  }
  if (host === "api.lever.co" || host === "api.eu.lever.co") {
    const idx = segments.indexOf("postings");
    return idx >= 0 && segments[idx + 1] ? make("lever", segments[idx + 1]!, host === "api.eu.lever.co") : null;
  }
  if (host === "jobs.ashbyhq.com") return segments[0] ? make("ashby", segments[0]) : null;
  if (host === "api.ashbyhq.com") {
    const idx = segments.indexOf("job-board");
    return idx >= 0 && segments[idx + 1] ? make("ashby", segments[idx + 1]!) : null;
  }
  return null;
}

/** Confere na API oficial se o quadro existe; devolve o nome para exibição. */
export async function verifyBoard(ref: BoardRef): Promise<{ label: string }> {
  try {
    if (ref.source === "greenhouse") return await describeGreenhouse(ref.slug);
    if (ref.source === "lever") return await describeLever(ref.slug, ref.eu);
    return await describeAshby(ref.slug);
  } catch (err) {
    if (err instanceof SourceError && (err.kind === "not_found" || err.kind === "invalid_response"))
      throw new SourceError(`Não encontramos um quadro de vagas "${ref.slug}" no ${ref.source === "greenhouse" ? "Greenhouse" : ref.source === "lever" ? "Lever" : "Ashby"}.`, "not_found");
    throw err;
  }
}

/** Endereço público do quadro (o mesmo formato que a pessoa cola no formulário). */
export function boardUrl(key: string): string {
  const ref = parseBoardKey(key);
  if (!ref) return key;
  if (ref.source === "greenhouse") return `job-boards.greenhouse.io/${ref.slug}`;
  if (ref.source === "lever") return `${ref.eu ? "jobs.eu.lever.co" : "jobs.lever.co"}/${ref.slug}`;
  return `jobs.ashbyhq.com/${ref.slug}`;
}
