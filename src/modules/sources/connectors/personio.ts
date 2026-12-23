import { fetchText } from "../http";
import { htmlToText, oneLine, parseDate, titleFromSlug } from "../text";
import { SourceError, type RawPosting } from "../types";

/**
 * Personio — XML público das vagas abertas de cada empresa, sem chave
 * (https://developer.personio.de/docs/retrieving-open-job-positions). O mesmo quadro responde em
 * .jobs.personio.de e .jobs.personio.com. O texto só vem no idioma em que a empresa o escreveu.
 */

const XML = { headers: { accept: "application/xml, text/xml" }, redirect: "error" } as const;

/** Conteúdo de cada `<tag>…</tag>` do primeiro nível de um trecho. Lê uma vez, do começo ao fim. */
function blocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const [open, close] = [`<${tag}>`, `</${tag}>`];
  for (let at = 0; ; ) {
    const start = xml.indexOf(open, at);
    const end = start < 0 ? -1 : xml.indexOf(close, start + open.length);
    if (end < 0) return out;
    out.push(xml.slice(start + open.length, end));
    at = end + close.length;
  }
}

/** Conteúdo bruto de um campo, sem a moldura do CDATA. */
const raw = (xml: string, tag: string): string | null => blocks(xml, tag)[0]?.trim().replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() || null;
/** Texto de um campo simples. */
const field = (xml: string, tag: string): string | null => oneLine(raw(xml, tag));

const EMPLOYMENT: Record<string, string> = { working_student: "werkstudent", "full-or-part-time": "full time part time" };
const words = (code: string | null): string => (code ? (EMPLOYMENT[code] ?? code.replace(/[_-]+/g, " ")) : "");

/** Página da vaga no próprio Personio, quando o endereço informado é mesmo de lá. */
function jobUrl(slug: string, id: string, applyUrl: string | null): string {
  if (applyUrl && /^https:\/\/[a-z0-9-]+\.jobs\.personio\.(de|com)\/job\/\d+$/.test(applyUrl)) return applyUrl;
  return `https://${slug}.jobs.personio.de/job/${encodeURIComponent(id)}`;
}

export function parsePersonio(xml: string, slug: string, boardLabel: string | null): RawPosting[] {
  if (!xml.includes("<workzag-jobs")) throw new SourceError("Personio: resposta sem a lista de vagas.", "invalid_response");
  return blocks(xml, "position").flatMap((position) => {
    const sections = blocks(blocks(position, "jobDescriptions")[0] ?? "", "jobDescription");
    const description = sections.map((s) => [field(s, "name"), htmlToText(raw(s, "value"))].filter(Boolean).join("\n")).filter(Boolean);
    const others = blocks(position, "additionalOffices").flatMap((o) => blocks(o, "office"));
    // Fora dos blocos que repetem os mesmos nomes de campo ("name" do texto, "office" dos outros locais).
    let head = position;
    for (const tag of ["jobDescriptions", "jobDescriptionCombined", "additionalOffices"])
      for (const block of blocks(position, tag)) head = head.replace(`<${tag}>${block}</${tag}>`, () => "");
    const [id, title] = [field(head, "id"), field(head, "name")];
    if (!id || !title) return [];
    const url = jobUrl(slug, id, field(head, "applyUrl"));
    const offices = [field(head, "office"), ...others.map((o) => oneLine(o))].filter((o): o is string => Boolean(o));
    return [
      {
        externalId: `${slug}:${id}`,
        url,
        sourceUrl: url,
        title,
        company: field(head, "subcompany") ?? boardLabel,
        locationText: [...new Set(offices)].join("; ") || null,
        employmentFields: [words(field(head, "employmentType")), words(field(head, "schedule"))],
        seniorityHints: [words(field(head, "seniority"))],
        description: description.join("\n\n") || htmlToText(raw(position, "jobDescriptionCombined")) || null,
        tags: [field(head, "department"), words(field(head, "occupationCategory")), ...(field(head, "keywords")?.split(",") ?? [])].map((t) => t?.trim() ?? "").filter((t) => t && t !== "other"),
        postedAt: parseDate(field(head, "createdAt")),
      } satisfies RawPosting,
    ];
  });
}

/** Lê o quadro num idioma; tenta o outro endereço quando o primeiro não conhece a empresa. */
async function readXml(slug: string, language: string): Promise<string> {
  const read = async (domain: string) => (await fetchText(`https://${slug}.jobs.personio.${domain}/xml${language}`, "Personio", XML)).text;
  try {
    return await read("de");
  } catch (err) {
    if (err instanceof SourceError && err.kind === "not_found") return read("com");
    throw err;
  }
}

export async function fetchPersonio(slug: string, boardLabel: string | null): Promise<RawPosting[]> {
  const jobs = parsePersonio(await readXml(slug, "?language=en"), slug, boardLabel);
  if (jobs.every((j) => j.description)) return jobs;
  // O que a empresa não escreveu em inglês vem no idioma padrão do quadro.
  const original = new Map(parsePersonio(await readXml(slug, ""), slug, boardLabel).map((j) => [j.externalId, j]));
  return jobs.map((j) => (j.description ? j : (original.get(j.externalId) ?? j)));
}

export async function describePersonio(slug: string): Promise<{ label: string; count: number }> {
  return { label: titleFromSlug(slug), count: parsePersonio(await readXml(slug, ""), slug, null).length };
}
