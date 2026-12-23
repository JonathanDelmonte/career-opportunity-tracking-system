import { mapLimit } from "@/lib/map-limit";
import { levelHints } from "../classify";
import { fetchJson } from "../http";
import { htmlToText, oneLine, parseDate } from "../text";
import { SourceError, type FeedMemory, type FeedReading, type RawPosting } from "../types";

/**
 * SmartRecruiters Posting API — pública, sem chave (https://developers.smartrecruiters.com/docs/posting-api).
 * A lista vem da vaga mais recente para a mais antiga e não traz o texto: o Farol abre cada vaga nova uma
 * vez e só confere se as já guardadas continuam na lista. A API aceita 10 consultas por segundo e 8 ao
 * mesmo tempo; o Farol faz até 4 ao mesmo tempo.
 */

const BASE = "https://api.smartrecruiters.com/v1/companies";
const PAGE = 100;
/** Vagas mais recentes acompanhadas por empresa. */
export const SMARTRECRUITERS_MAX = 1_000;
/** Vagas abertas por leitura para pegar o texto. As que sobrarem ficam para as próximas. */
export const SMARTRECRUITERS_DETAILS = 80;
const CONCURRENCY = 4;

interface Labeled {
  label?: string | null;
}

interface Posting {
  id: string;
  name: string;
  company?: { identifier?: string; name?: string };
  releasedDate?: string;
  location?: { city?: string; region?: string; country?: string; remote?: boolean; hybrid?: boolean; fullLocation?: string };
  industry?: Labeled;
  department?: Labeled;
  function?: Labeled;
  typeOfEmployment?: Labeled;
  experienceLevel?: Labeled;
}

interface PostingDetail extends Posting {
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}

interface PostingPage {
  totalFound: number;
  content: Posting[];
}

const urlOf = (slug: string) => `${BASE}/${encodeURIComponent(slug)}/postings`;

export function parseSmartRecruitersPage(json: unknown): PostingPage {
  const page = json as Partial<PostingPage> | null;
  if (!Array.isArray(page?.content) || typeof page.totalFound !== "number") throw new SourceError("SmartRecruiters: resposta sem a lista de vagas.", "invalid_response");
  return { totalFound: page.totalFound, content: page.content.filter((p) => p && p.id && p.name) };
}

/** O que a pessoa vai fazer vem antes da apresentação da empresa, que é o trecho cortado quando o texto é longo. */
const SECTIONS = ["jobDescription", "qualifications", "additionalInformation", "companyDescription"];

export function smartRecruitersText(detail: unknown): string | null {
  const sections = (detail as PostingDetail | null)?.jobAd?.sections ?? {};
  const text = SECTIONS.map((key) => {
    const body = htmlToText(sections[key]?.text);
    return body ? [oneLine(sections[key]?.title), body].filter(Boolean).join("\n") : "";
  });
  return text.filter(Boolean).join("\n\n") || null;
}

export function smartRecruitersPosting(p: Posting, slug: string, label: string | null, description: string | null): RawPosting {
  const { location: at } = p;
  const url = `https://jobs.smartrecruiters.com/${encodeURIComponent(p.company?.identifier ?? slug)}/${encodeURIComponent(p.id)}`;
  return {
    externalId: p.id,
    url,
    sourceUrl: url,
    title: p.name,
    company: p.company?.name ?? label,
    locationText: at?.fullLocation || [at?.city, at?.region].filter(Boolean).join(", ") || null,
    countryCodes: at?.country ? [at.country.toUpperCase()] : [],
    // Sem nenhuma das duas marcas, a empresa pode só não ter preenchido: a modalidade fica em aberto.
    workMode: at?.hybrid ? "HYBRID" : at?.remote ? "REMOTE" : null,
    employmentFields: [p.typeOfEmployment?.label],
    seniorityHints: levelHints(p.experienceLevel?.label),
    description,
    tags: [p.department?.label, p.function?.label, p.industry?.label].filter((t): t is string => Boolean(t)),
    postedAt: parseDate(p.releasedDate),
  };
}

const readPage = async (slug: string, offset: number, limit = PAGE) => parseSmartRecruitersPage(await fetchJson(`${urlOf(slug)}?limit=${limit}&offset=${offset}`, "SmartRecruiters"));

export async function fetchSmartRecruiters(slug: string, label: string | null, memory: FeedMemory): Promise<FeedReading> {
  const first = await readPage(slug, 0);
  const offsets: number[] = [];
  for (let offset = PAGE; offset < Math.min(first.totalFound, SMARTRECRUITERS_MAX); offset += PAGE) offsets.push(offset);
  const rest = await mapLimit(offsets, CONCURRENCY, (offset) => readPage(slug, offset));
  const list = [...new Map([first, ...rest].flatMap((p) => p.content).map((p) => [p.id, p])).values()];

  const known = await memory();
  const seen: string[] = [];
  const pending: { posting: Posting; described: boolean }[] = [];
  for (const posting of list) {
    const before = known.get(posting.id);
    const same = before?.title === oneLine(posting.name, 240) && before?.postedAt?.getTime() === parseDate(posting.releasedDate)?.getTime();
    if (before?.described && same) seen.push(posting.id);
    else pending.push({ posting, described: before?.described ?? false });
  }

  // As mais recentes primeiro (é a ordem da lista). Uma vaga que falhar fica sem texto até a próxima leitura.
  let stopped = false;
  const texts = await mapLimit(pending.slice(0, SMARTRECRUITERS_DETAILS), CONCURRENCY, async ({ posting }) => {
    if (stopped) return null;
    try {
      return smartRecruitersText(await fetchJson(`${urlOf(slug)}/${encodeURIComponent(posting.id)}`, "SmartRecruiters", { retry: false }));
    } catch (err) {
      if (err instanceof SourceError && err.kind === "rate_limited") stopped = true;
      return null;
    }
  });
  const postings: RawPosting[] = [];
  pending.forEach(({ posting, described }, i) => {
    const text = texts[i] ?? null;
    // O texto guardado vale mais do que nenhum: a mudança entra quando a vaga puder ser aberta.
    if (!text && described) seen.push(posting.id);
    else postings.push(smartRecruitersPosting(posting, slug, label, text));
  });

  const whole = first.totalFound <= SMARTRECRUITERS_MAX;
  const oldest = whole ? null : parseDate(list.at(-1)?.releasedDate);
  return {
    postings,
    seen,
    covered: whole || oldest ? [{ since: oldest }] : [],
    note: whole ? undefined : `O Farol acompanha as ${SMARTRECRUITERS_MAX.toLocaleString("pt-BR")} vagas mais recentes das ${first.totalFound.toLocaleString("pt-BR")} deste quadro.`,
  };
}

/** A API responde com uma lista vazia quando a empresa não existe: sem vaga aberta, não há o que acompanhar. */
export async function describeSmartRecruiters(slug: string): Promise<{ label: string; count: number }> {
  const { totalFound, content } = await readPage(slug, 0, 1);
  if (!totalFound || !content[0]) throw new SourceError("SmartRecruiters: nenhuma vaga aberta nesse endereço.", "not_found");
  return { label: content[0].company?.name?.trim() || slug, count: totalFound };
}
