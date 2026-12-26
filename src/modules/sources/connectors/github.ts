import { mapLimit } from "@/lib/map-limit";
import { fetchJson } from "../http";
import { parseLocation } from "../location";
import { htmlToText, normalizeText, oneLine, parseDate, tidyText } from "../text";
import { SourceError, type Coverage, type FeedReading, type RawPosting } from "../types";

/**
 * Comunidades brasileiras que publicam vagas como issues no GitHub, lidas pela API oficial
 * (https://docs.github.com/en/rest/issues/issues#list-repository-issues). Sem chave, o GitHub aceita 60
 * consultas por hora por endereço de internet; com GITHUB_TOKEN no servidor, 5.000. O Farol leva à issue
 * original e não guarda quem publicou.
 */

const API = "https://api.github.com/repos";

export const GITHUB_COMMUNITIES = [
  "backend-br/vagas",
  "frontendbr/vagas",
  "react-brasil/vagas",
  "datascience-br/vagas",
  "pydevbr/vagas",
  "dotnetdevbr/vagas",
  "phpdevbr/vagas",
  "androiddevbr/vagas",
  "qa-brasil/vagas",
] as const;

const PAGE = 100;
/** O texto guardado é cortado bem antes disso; o resto não precisa ser processado. */
const BODY_MAX = 20_000;

interface GithubIssue {
  number: number;
  title: string;
  html_url: string;
  body?: string | null;
  labels?: (string | { name?: string | null })[];
  created_at?: string;
  /** Presente só em pull requests, que a mesma consulta também devolve. */
  pull_request?: unknown;
}

/** Texto de um anúncio em Markdown: sem comentários do modelo, sem caixas não marcadas e com os links à vista. */
export function markdownToText(markdown: string | null | undefined): string {
  if (!markdown) return "";
  const text = markdown
    .slice(0, BODY_MAX)
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    // Lista de etiquetas que o modelo da comunidade manda apagar e muita gente deixa inteira.
    .replace(/\n#{1,6}[ \t]*labels?\b[\s\S]*$/i, "")
    .replace(/^[ \t]*[-*+][ \t]+\[ \].*(?:\n|$)/gm, "")
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, "")
    .replace(/\[([^\]\n]*)\]\(<?(?:mailto:)?([^)\s>]+)>?[^)\n]*\)/gi, (_, label: string, url: string) => (!label.trim() || label.trim() === url ? url : `${label} (${url})`))
    .replace(/<((?:https?:\/\/|mailto:)?[^\s<>]+(?:@|\/\/)[^\s<>]+|https?:\/\/[^\s<>]+)>/gi, "$1")
    .replace(/^[ \t]*[-*+][ \t]+(?:\[[xX]\][ \t]*)?/gm, "• ")
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, "")
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, "$2")
    .replace(/(?<![\w*])[*_](?=\S)([^*_\n]*\S)[*_](?![\w*])/g, "$1")
    .replace(/`{1,3}([^`\n]*)`{1,3}/g, "$1");
  return /<[a-z!/]/i.test(text) ? htmlToText(text.replace(/\n/g, "<br>")) : tidyText(text);
}

/** Palavras das etiquetas e dos colchetes do título, no vocabulário da classificação do Farol. */
const LEVELS: [RegExp, string][] = [
  [/\b(estagi\w*|intern)\b/, "intern"],
  [/\bjunior\b/, "junior"],
  [/\bpleno\b/, "mid level"],
  [/\b(senior|especialista)\b/, "senior"],
];
const CONTRACTS: [RegExp, string][] = [
  [/\bclt\b/, "clt"],
  [/\bpj\b/, "pj"],
  [/\bestagio\b/, "estagio"],
  [/\bfreela\w*\b/, "freelance"],
];
const MODES: [RegExp, "REMOTE" | "HYBRID" | "ONSITE"][] = [
  [/\b(remot\w+|home ?office)\b/, "REMOTE"],
  [/\bhibrid[oa]\b/, "HYBRID"],
  [/\b(presencial|alocad[oa])\b/, "ONSITE"],
];
/** Com duas opções marcadas ("CLT" e "PJ"), o anúncio não diz qual é. */
const single = <T>(rules: [RegExp, T][], text: string): T | null => {
  const found = rules.filter(([re]) => re.test(text));
  return found.length === 1 ? found[0]![1] : null;
};

/** A moderação da comunidade já marcou como fora do ar. */
const DEAD = /\b(stale|link quebrado|encerrad\w*|fechad\w*|preenchid\w*|expirad\w*|duplicad\w*|invalid\w*|spam)\b/;
/** Colchetes que não falam de lugar ("[CLT]", "[Pleno]", "[Java]"). */
const NOT_PLACE = /\b(clt|pj|freela\w*|estagi\w*|trainee|junior|pleno|senior|especialista|vagas?|back ?end|front ?end|full ?stack|mobile|java|kotlin|python|php|react|node|net|qa|dados|urgente|nova?)\b/g;

/** São comunidades brasileiras: o Brasil decide as siglas de estado, mas "Lisboa" continua em Portugal. */
const readPlace = (text: string | null) => parseLocation(text, "BR", { assumed: true });

/** Empresa no fim do título, nos dois formatos que os modelos das comunidades pedem: "@ Empresa" e "na Empresa". */
function splitCompany(title: string): { title: string; company: string | null } {
  const m = /^(.{3,}?)\s+(?:@\s*|(?:na|no|em|at)\s+@?(?=[A-Z0-9ÀÁÂÃÉÊÍÓÔÕÚÇ]))([^|()[\]]{2,60})$/.exec(title);
  const company = m?.[2]?.split(/\s[-–|]\s/)[0]?.trim();
  if (!m || !company) return { title, company: null };
  const place = readPlace(company);
  return place.countryCodes.length || place.regions.length || place.workMode ? { title, company: null } : { title: m[1]!.replace(/\s*[-–|,]\s*$/, ""), company };
}

export function parseGithubIssues(json: unknown, repo: string): RawPosting[] {
  if (!Array.isArray(json)) throw new SourceError(`GitHub (${repo}): resposta sem a lista de vagas.`, "invalid_response");
  return (json as GithubIssue[])
    .filter((i) => i && i.number && i.html_url && i.title && !i.pull_request)
    .flatMap((i) => {
      const labels = (i.labels ?? []).map((l) => normalizeText(typeof l === "string" ? l : l?.name));
      if (labels.some((l) => DEAD.test(l))) return [];
      const full = oneLine(i.title)!;
      const brackets = [...full.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!.trim());
      const { title, company } = splitCompany(full.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").replace(/^[\s\-–|:]+|[\s\-–|:]+$/g, ""));
      const place = brackets.filter((b) => normalizeText(b).replace(NOT_PLACE, "").trim()).join("; ") || null;
      const at = readPlace(place);
      const marks = normalizeText([...brackets, ...labels].join(" | "));
      const level = single(LEVELS, marks);
      const contract = single(CONTRACTS, marks);
      return [
        {
          externalId: `${repo}#${i.number}`,
          url: i.html_url,
          sourceUrl: i.html_url,
          title: title || full,
          company,
          locationText: place,
          // São comunidades de vagas no Brasil: sem outro lugar no anúncio, vale o Brasil.
          countryCodes: at.countryCodes.length || at.regions.length ? at.countryCodes : ["BR"],
          workMode: at.workMode ?? single(MODES, labels.join(" | ")),
          employmentFields: contract ? [contract] : [],
          seniorityHints: level ? [level] : [],
          description: markdownToText(i.body) || null,
          tags: [],
          postedAt: parseDate(i.created_at),
        } satisfies RawPosting,
      ];
    });
}

export async function fetchGithub(token: string | null): Promise<FeedReading> {
  let auth = token;
  const issuesOf = (repo: string) =>
    fetchJson<GithubIssue[]>(`${API}/${repo}/issues?state=open&sort=created&direction=desc&per_page=${PAGE}`, "GitHub", {
      headers: { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    });
  /** Um token vencido ou errado não derruba a fonte: a leitura pública funciona sem ele, com o limite menor. */
  const read = async (repo: string) => {
    const used = auth;
    try {
      return await issuesOf(repo);
    } catch (err) {
      if (!used || !(err instanceof SourceError) || err.status !== 401) throw err;
      auth = null;
      return issuesOf(repo);
    }
  };
  const postings: RawPosting[] = [];
  const covered: Coverage[] = [];
  const failures: { repo: string; error: SourceError }[] = [];
  await mapLimit(GITHUB_COMMUNITIES, 3, async (repo) => {
    // Limite atingido: as próximas consultas também seriam recusadas.
    if (failures.some((f) => f.error.kind === "rate_limited")) return void failures.push({ repo, error: failures[0]!.error });
    try {
      const issues = await read(repo);
      postings.push(...parseGithubIssues(issues, repo));
      // Página cheia: há issues mais antigas que não vieram, e delas nada se pode concluir.
      const since = issues.length < PAGE ? null : (parseDate(issues.at(-1)?.created_at) ?? new Date());
      covered.push({ prefix: `${repo}#`, since });
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      failures.push({ repo, error: err });
    }
  });
  if (failures.length === GITHUB_COMMUNITIES.length) throw failures[0]!.error;
  return {
    postings,
    covered,
    note: token && !auth ? "O GitHub não aceita mais o GITHUB_TOKEN deste servidor. As comunidades são lidas sem ele, com um limite menor." : undefined,
    failed: failures.length ? `Sem resposta de ${failures.map((f) => f.repo).join(", ")}: ${failures[0]!.error.message}` : undefined,
  };
}
