import { describeAshby, fetchAshby } from "./connectors/ashby";
import { describeGreenhouse, fetchGreenhouse } from "./connectors/greenhouse";
import { describeLever, fetchLever } from "./connectors/lever";
import { describePersonio, fetchPersonio } from "./connectors/personio";
import { describeRecruitee, fetchRecruitee } from "./connectors/recruitee";
import { describeSmartRecruiters, fetchSmartRecruiters } from "./connectors/smartrecruiters";
import { describeWorkable, fetchWorkable } from "./connectors/workable";
import { SOURCE_INFO } from "./registry";
import { BOARD_SOURCES, isBoardSource, SourceError, type BoardSource, type FeedMemory, type FeedReading, type RawPosting } from "./types";

/**
 * Quadros de vagas de empresas. Cada sistema de recrutamento é uma linha de SYSTEMS: como reconhecer o
 * endereço colado, conferir se o quadro existe e ler as vagas. Um sistema novo entra aqui, no registro
 * das fontes e no conector dele.
 * Referência canônica: "greenhouse:stripe", "lever:eu:empresa", "recruitee:empresa".
 */

export interface BoardRef {
  source: BoardSource;
  slug: string;
  /** Endereço alternativo do mesmo sistema ("eu" no Lever). */
  variant: string | null;
  key: string;
}

/** Empresa encontrada num endereço. */
type Found = { slug: string | undefined; variant?: string } | null;

interface BoardSystem {
  /** O sistema não diferencia maiúsculas: a mesma empresa vira uma referência só. */
  lowercase?: boolean;
  /** O nome da empresa é parte do endereço do servidor: só vale o que cabe num nome de site. */
  subdomain?: boolean;
  variants?: readonly string[];
  find: (host: string, segments: string[], url: URL) => Found;
  /** Endereço público do quadro, no formato que a pessoa cola no formulário. */
  page: (ref: BoardRef) => string;
  describe: (ref: BoardRef) => Promise<{ label: string }>;
  read: (ref: BoardRef, label: string | null, memory: FeedMemory) => Promise<FeedReading>;
}

/** Quadro que a API devolve inteiro. */
const whole = async (postings: Promise<RawPosting[]>): Promise<FeedReading> => ({ postings: await postings, covered: [{}] });

/** O trecho do caminho que vem depois de `name` ("/v1/companies/bosch/postings" → "bosch"). */
const after = (segments: string[], name: string): string | undefined => {
  const i = segments.indexOf(name);
  return i >= 0 ? segments[i + 1] : undefined;
};

/** Endereços dos próprios sistemas, que não são de nenhuma empresa. */
const OWN_SITES = new Set(["www", "api", "app", "apply", "auth", "blog", "careers", "developer", "developers", "docs", "get", "go", "help", "jobs", "login", "resources", "status", "support"]);
/** "empresa.recruitee.com" → "empresa". */
const companyHost = (host: string, suffix: string): string | undefined => {
  if (!host.endsWith(suffix)) return undefined;
  const name = host.slice(0, -suffix.length);
  return name && !name.includes(".") && !OWN_SITES.has(name) ? name : undefined;
};

const SYSTEMS: Record<BoardSource, BoardSystem> = {
  greenhouse: {
    lowercase: true,
    find: (host, segments, url) => {
      if (!/(^|\.)greenhouse\.io$/.test(host)) return null;
      // boards.greenhouse.io/embed/job_board?for=empresa · boards-api.greenhouse.io/v1/boards/empresa/jobs
      const embedded = url.searchParams.get("for");
      if (embedded) return { slug: embedded };
      if (host.startsWith("boards-api")) return { slug: after(segments, "boards") };
      return { slug: segments[0] === "embed" ? undefined : segments[0] };
    },
    page: (r) => `job-boards.greenhouse.io/${r.slug}`,
    describe: (r) => describeGreenhouse(r.slug),
    read: (r, label) => whole(fetchGreenhouse(r.slug, label)),
  },
  lever: {
    variants: ["eu"],
    find: (host, segments) => {
      const m = /^(jobs|api)\.(eu\.)?lever\.co$/.exec(host);
      return m ? { slug: m[1] === "api" ? after(segments, "postings") : segments[0], variant: m[2] ? "eu" : undefined } : null;
    },
    page: (r) => `${r.variant ? "jobs.eu.lever.co" : "jobs.lever.co"}/${r.slug}`,
    describe: (r) => describeLever(r.slug, r.variant === "eu"),
    read: (r, label) => whole(fetchLever(r.slug, r.variant === "eu", label)),
  },
  ashby: {
    find: (host, segments) => (host === "jobs.ashbyhq.com" ? { slug: segments[0] } : host === "api.ashbyhq.com" ? { slug: after(segments, "job-board") } : null),
    page: (r) => `jobs.ashbyhq.com/${r.slug}`,
    describe: (r) => describeAshby(r.slug),
    read: (r, label) => whole(fetchAshby(r.slug, label)),
  },
  smartrecruiters: {
    lowercase: true,
    find: (host, segments) => {
      if (!/^(careers|jobs|api|www)\.smartrecruiters\.com$/.test(host)) return null;
      const named = after(segments, "company") ?? after(segments, "companies");
      // O site do próprio sistema tem outras páginas: ali só vale o endereço de uma vaga ("/Empresa/7440001…").
      return { slug: named ?? (host === "api.smartrecruiters.com" || (host.startsWith("www.") && !/^\d/.test(segments[1] ?? "")) ? undefined : segments[0]) };
    },
    page: (r) => `careers.smartrecruiters.com/${r.slug}`,
    describe: (r) => describeSmartRecruiters(r.slug),
    read: (r, label, memory) => fetchSmartRecruiters(r.slug, label, memory),
  },
  workable: {
    lowercase: true,
    subdomain: true,
    find: (host, segments) => {
      if (!/(^|\.)workable\.com$/.test(host)) return null;
      const account = after(segments, "accounts");
      if (account) return { slug: account };
      // "apply.workable.com/j/CÓDIGO" é o endereço curto de uma vaga e não diz de que empresa ela é.
      if (host === "apply.workable.com") return { slug: segments[0] === "j" || segments[0] === "api" ? undefined : segments[0] };
      return { slug: companyHost(host, ".workable.com") };
    },
    page: (r) => `apply.workable.com/${r.slug}`,
    describe: (r) => describeWorkable(r.slug),
    read: (r, label) => whole(fetchWorkable(r.slug, label)),
  },
  recruitee: {
    lowercase: true,
    subdomain: true,
    find: (host) => (/(^|\.)recruitee\.com$/.test(host) ? { slug: companyHost(host, ".recruitee.com") } : null),
    page: (r) => `${r.slug}.recruitee.com`,
    describe: (r) => describeRecruitee(r.slug),
    read: (r, label) => whole(fetchRecruitee(r.slug, label)),
  },
  personio: {
    lowercase: true,
    subdomain: true,
    find: (host) => (/(^|\.)personio\.(de|com)$/.test(host) ? { slug: companyHost(host, ".jobs.personio.de") ?? companyHost(host, ".jobs.personio.com") } : null),
    page: (r) => `${r.slug}.jobs.personio.de`,
    describe: (r) => describePersonio(r.slug),
    read: (r, label) => whole(fetchPersonio(r.slug, label)),
  },
};

const PATH_SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const HOST_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function make(source: BoardSource, slug: string | undefined, variant?: string): BoardRef | null {
  if (!slug) return null;
  const system = SYSTEMS[source];
  const clean = system.lowercase ? slug.toLowerCase() : slug;
  if (!(system.subdomain ? HOST_SLUG : PATH_SLUG).test(clean)) return null;
  if (variant && !system.variants?.includes(variant)) return null;
  return { source, slug: clean, variant: variant ?? null, key: variant ? `${source}:${variant}:${clean}` : `${source}:${clean}` };
}

/** Lê uma referência canônica ("greenhouse:stripe") de volta. */
export function parseBoardKey(key: string): BoardRef | null {
  const parts = key.split(":");
  const source = parts[0]!;
  if (!isBoardSource(source)) return null;
  if (parts.length === 2) return make(source, parts[1]);
  return parts.length === 3 ? make(source, parts[2], parts[1]) : null;
}

/**
 * Reconhece o endereço de um quadro de vagas colado pela pessoa (job-boards.greenhouse.io/stripe,
 * jobs.lever.co/palantir, empresa.recruitee.com…) ou a referência canônica.
 */
export function parseBoardInput(input: string): BoardRef | null {
  const raw = input.trim();
  if (!raw) return null;
  const colon = raw.indexOf(":");
  const canonical = colon > 0 ? parseBoardKey(raw.slice(0, colon).toLowerCase() + raw.slice(colon)) : null;
  if (canonical) return canonical;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  for (const source of BOARD_SOURCES) {
    const found = SYSTEMS[source].find(host, segments, url);
    if (found) return make(source, found.slug, found.variant);
  }
  return null;
}

/** Confere na API oficial se o quadro existe; devolve o nome para exibição. */
export async function verifyBoard(ref: BoardRef): Promise<{ label: string }> {
  try {
    return await SYSTEMS[ref.source].describe(ref);
  } catch (err) {
    if (err instanceof SourceError && (err.kind === "not_found" || err.kind === "invalid_response"))
      throw new SourceError(`Não encontramos vagas de “${ref.slug}” no ${SOURCE_INFO[ref.source].label}. Confira o endereço do quadro.`, "not_found");
    throw err;
  }
}

/** Lê as vagas abertas do quadro. */
export function readBoard(ref: BoardRef, label: string | null, memory: FeedMemory): Promise<FeedReading> {
  return SYSTEMS[ref.source].read(ref, label, memory);
}

export function boardUrl(key: string): string {
  const ref = parseBoardKey(key);
  return ref ? SYSTEMS[ref.source].page(ref) : key;
}
