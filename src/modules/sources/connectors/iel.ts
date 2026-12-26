import { BRAZIL_STATES } from "@/lib/brazil";
import { flightObjects } from "@/lib/flight";
import { mapLimit } from "@/lib/map-limit";
import { robotsAllows } from "@/lib/robots";
import type { WorkMode } from "@/generated/prisma/enums";
import { fetchText, robotsOf } from "../http";
import { decodeEntities, normalizeText, oneLine, parseDate, tidyText } from "../text";
import { SourceError, type Coverage, type FeedReading, type RawPosting } from "../types";

/**
 * IEL Carreiras: estágios, vagas de aprendiz, bolsas e empregos publicados pelos núcleos estaduais do Instituto
 * Euvaldo Lodi. Não há API: a página de cada estado traz todas as vagas dele com os campos prontos, e é ela que o
 * Farol lê. O robots.txt libera essas páginas e aponta o mapa do site, que diz quais estados têm vagas.
 */

const LABEL = "IEL Carreiras";
const SITE = "https://carreiras.iel.org.br";
/** O aviso da página de um estado sem vagas: separa "nenhuma vaga" de "a página mudou de formato". */
const NO_JOBS = "Nenhuma vaga encontrada";
const PAGES_AT_ONCE = 2;
/** Folga entre as páginas. */
const PAUSE_MS = 200;
/** Os estados que não couberem neste tempo ficam para a leitura seguinte. */
const BUDGET_MS = 90_000;
const MAX_FAILURES = 4;

const STATES = new Map<string, string>(BRAZIL_STATES.map((s) => [s.code, s.name]));

// ───────────────────────────── Texto dos campos ─────────────────────────────

/** Sobras de entidades HTML sem o "&" ("bull; Apoiar a equipe"). */
const LOOSE_ENTITIES = /(^|[^&\w])(bull|middot|ndash|mdash|ldquo|rdquo|lsquo|rsquo|hellip|nbsp);/g;
/** Textos do formulário do IEL que quem publicou não preencheu. */
const UNFILLED = /^(editar aqui|(descrever|preencher)\b.*\b(atividades|conhecimentos|requisitos)\b.*)$/;

function textOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "undefined") return null;
  const lines = tidyText(decodeEntities(value.replace(LOOSE_ENTITIES, "$1&$2;"))).split("\n");
  return lines.filter((line) => line && !UNFILLED.test(normalizeText(line))).join("\n") || null;
}
const lineOf = (value: unknown): string | null => oneLine(textOf(value));
/** "Auxílio Transporte; Seguro de vida; " → os itens. */
const itemsOf = (value: unknown): string[] => (oneLine(textOf(value), Infinity) ?? "").split(";").map((item) => item.trim()).filter(Boolean);

/** Nome da empresa sem o CNPJ que alguns núcleos escrevem junto e sem a repetição ("SESI - SESI"). */
function companyOf(value: unknown): string | null {
  const name = lineOf(value)
    ?.replace(/\b\d{2}\.\d{3}\.\d{3}(\/\d{4}-\d{2})?|\b\d{11,14}\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s-]+|[\s-]+$/g, "");
  if (!name) return null;
  const half = /^(.+) - \1$/.exec(name);
  return half ? half[1]! : name;
}

/** Só a primeira letra maiúscula: os núcleos escrevem o mesmo curso de várias formas. */
function sentenceCase(text: string): string {
  const lower = /[a-zà-ÿ]/.test(text) ? text : text.toLowerCase();
  return lower.replace(/^./, (c) => c.toUpperCase()).replace(/\b(ead|eja|cst|mba|ti|rh)\b/gi, (acronym) => acronym.toUpperCase());
}

/** Uma vez cada, na forma em que apareceu primeiro, sem diferenciar maiúsculas e acentos. */
function distinct(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = normalizeText(name);
    return key && !seen.has(key) && seen.add(key);
  });
}

/** Cursos aceitos. */
const coursesOf = (value: unknown): string[] =>
  distinct(itemsOf(value).map((item) => sentenceCase(item.replace(/[\s.,-]+$/, "")).replace(/^t[ée]c\. (em )?/i, "Técnico em ").replace(/^tecnico\b/i, "Técnico")));

const DEGREE = /^(bacharel(ado)?|licenciatura( plena)?|gradua[çc][ãa]o( tecnol[óo]gica)?|(curso )?superior( de tecnologia| tecn[óo]logo)?|tecn[óo]log(o|ia)|cst)( em| de)? +/i;
const MODALITY = /[\s–(-]*(?<!\p{L})(na modalidade )?(ead|[aà] dist[âa]ncia|presencial|semi[ -]?presencial|sequencial|bacharelado|licenciatura)\)?$/iu;
/** Etiqueta de um curso: o assunto, sem o grau nem a modalidade ("Bacharelado em Direito - EAD" → "Direito"). */
function subjectOf(course: string): string {
  const subject = course.replace(MODALITY, "").replace(MODALITY, "").replace(DEGREE, "").trim();
  return sentenceCase(subject || course);
}

// ───────────────────────────── Uma vaga ─────────────────────────────

type Vacancy = Record<string, unknown>;

/** Tipo da vaga nas palavras que a classificação do Farol entende. */
const KINDS: [RegExp, string][] = [
  [/\baprendiz\b/, "aprendiz"],
  [/\bbolsista\b/, "bolsa"],
  [/\btrainee\b/, "trainee"],
  [/\bceletista\b/, "clt"],
  [/\befetiv[ao]\b/, "efetivo"],
];
/** O que sobra é estágio, inclusive "Vagas destinadas à aprendizagem de cursos". */
const kindOf = (v: Vacancy): string => ((type) => KINDS.find(([re]) => re.test(type))?.[1] ?? "estagio")(normalizeText(lineOf(v.vagaTipo)));

const WORK_MODES: Record<string, WorkMode> = { presencial: "ONSITE", hibrido: "HYBRID", remoto: "REMOTE" };

/** Por hora, uma bolsa não chega a isto: o valor é mensal e o período foi escolhido errado. */
const HOURLY_MAX = 300;
/** Quem não informa o valor às vezes escreve R$ 1,00. */
const PLACEHOLDER_MAX = 1;
const reais = (value: number) => `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2 })}`;

/** "R$ 1200.00  Até R$  1700.00", "R$ 15.00  Por hora". */
function salaryOf(value: unknown): RawPosting["salary"] {
  const text = lineOf(value);
  const [min, max] = [...(text ?? "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0])).filter((n) => n > PLACEHOLDER_MAX);
  if (min === undefined) return null;
  const hourly = /por hora/i.test(text!) && min <= HOURLY_MAX;
  return {
    min,
    max: max !== undefined && max > min ? max : null,
    currency: "BRL",
    period: hourly ? "HOUR" : "MONTH",
    text: `${reais(min)}${max !== undefined && max > min ? ` – ${reais(max)}` : ""}/${hourly ? "hora" : "mês"}`,
  };
}

/** "do 3º ao 7º período", "a partir do 4º período". */
function periodsOf(from: unknown, to: unknown): string | null {
  const [first, last] = [from, to].map((v) => /^\d{1,2}$/.exec(lineOf(v) ?? "")?.[0]);
  if (first && last) return first === last ? `no ${first}º período` : `do ${first}º ao ${last}º período`;
  return first ? `a partir do ${first}º período` : last ? `até o ${last}º período` : null;
}

function descriptionOf(v: Vacancy, courses: string[]): string {
  const block = (title: string, text: string | null) => text && `${title}\n${text}`;
  const line = (title: string, text: string | null) => text && `${title}: ${text}`;
  const [from, to] = [lineOf(v.vagaEscolaridadeDe), lineOf(v.vagaEscolaridadeAte)];
  const schooling = [from && to && to !== from ? `${from} a ${to}` : (from ?? to), periodsOf(v.vagaSemestreDe, v.vagaSemestreAte)].filter(Boolean).join(", ");
  const openings = Number(v.vagaQuantidade);
  const facts = [
    line("Horário", lineOf(v.vagaHorarios)),
    line("Benefícios", itemsOf(v.vagaBeneficios).join("; ")),
    line("Escolaridade", schooling),
    line("Cursos aceitos", courses.join(", ")),
    openings > 1 ? `${openings} vagas.` : null,
    lineOf(v.vagaNecessidadeEspecial) === "Sim" ? "Exclusiva para pessoas com deficiência." : null,
    lineOf(v.vagaSigilo) === "Sim" ? "O IEL não informa o nome da empresa no anúncio." : null,
  ];
  return [block("Atividades", textOf(v.vagaObservacao)), block("Requisitos", textOf(v.vagaRequisitos)), facts.filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
}

/** Endereço da vaga: no portal nacional ou no do núcleo que tem o seu (Paraná). */
function urlOf(value: unknown): string | null {
  const url = lineOf(value);
  try {
    return url && /(^|\.)(iel\.org\.br|ielpr\.com\.br)$/.test(new URL(url).hostname) ? url : null;
  } catch {
    return null;
  }
}

function toPosting(v: Vacancy, state: string): RawPosting | null {
  const [id, title, url] = [lineOf(String(v.vagaIdentificador ?? "")), lineOf(v.vagaTitulo), urlOf(v.vagaUrl)];
  if (!id || !title || !url) return null;
  const [city, uf] = [lineOf(v.vagaCidade), lineOf(v.vagaEstadoSigla)];
  const courses = coursesOf(v.vagaCursos);
  const published = lineOf(v.vagaInclusao);
  return {
    externalId: `${state}/${id}`,
    url,
    title,
    company: companyOf(v.vagaEmpresaNome),
    // Sem a cidade, o anúncio só diz qual núcleo o publicou, que pode ser de outro estado.
    locationText: city ? [city, uf].filter(Boolean).join(", ") : `Brasil (IEL ${STATES.get(state)})`,
    countryCodes: ["BR"],
    workMode: WORK_MODES[normalizeText(lineOf(v.vagaModeloTrabalho))] ?? null,
    employmentFields: [kindOf(v)],
    salary: salaryOf(v.vagaSalario),
    schooling: [lineOf(v.vagaEscolaridadeDe), lineOf(v.vagaEscolaridadeAte)],
    description: descriptionOf(v, courses),
    tags: distinct(courses.map(subjectOf)),
    // A página escreve a data sem o fuso, na hora de Brasília.
    postedAt: published && /^\d{4}-\d\d-\d\dT[\d:]+$/.test(published) ? parseDate(`${published}-03:00`) : null,
  };
}

/** As vagas da página de um estado. */
export function parseIelState(html: string, state: string): RawPosting[] {
  const byId = new Map<string, RawPosting>();
  for (const vacancy of flightObjects(html, "vagaIdentificador")) {
    const posting = toPosting(vacancy, state);
    if (posting) byId.set(posting.externalId, posting);
  }
  if (!byId.size && !html.includes(NO_JOBS)) throw new SourceError(`${LABEL}: a página de ${STATES.get(state)} mudou de formato.`, "invalid_response");
  return [...byId.values()];
}

// ───────────────────────────── Leitura ─────────────────────────────

/** Estados com vagas, pelos endereços do mapa do site. */
export function ielStates(sitemap: string): string[] {
  return [...new Set([...sitemap.matchAll(/carreiras\.iel\.org\.br\/([A-Z]{2})\/vaga\//g)].map((m) => m[1]!))].filter((uf) => STATES.has(uf)).sort();
}

const pause = () => new Promise((resolve) => setTimeout(resolve, PAUSE_MS));

export async function fetchIel({ budgetMs = BUDGET_MS }: { budgetMs?: number } = {}): Promise<FeedReading> {
  const stopAt = Date.now() + budgetMs;
  const robots = await robotsOf(SITE, LABEL);
  if (!["/sitemap.xml", "/ES"].every((path) => robotsAllows(robots, path, "Farol"))) throw new SourceError(`${LABEL}: o site pede que robôs não leiam as páginas de vagas.`, "blocked");
  const sitemap = await fetchText(`${SITE}/sitemap.xml`, LABEL, { headers: { accept: "application/xml, text/xml" } });
  const states = ielStates(sitemap.text);
  if (!states.length) throw new SourceError(`${LABEL}: o mapa do site veio sem nenhuma vaga.`, "invalid_response");

  const postings: RawPosting[] = [];
  const failures: { state: string; error: SourceError }[] = [];
  await mapLimit(states, PAGES_AT_ONCE, async (state) => {
    const last = failures.at(-1)?.error;
    // Limite atingido, falhas demais ou tempo esgotado: o resto fica para a próxima leitura.
    if (last && (last.kind === "rate_limited" || failures.length >= MAX_FAILURES)) return void failures.push({ state, error: last });
    if (Date.now() >= stopAt) return void failures.push({ state, error: new SourceError("o site demorou demais.", "timeout") });
    try {
      const { text } = await fetchText(`${SITE}/${state}`, LABEL, { headers: { accept: "text/html" } });
      postings.push(...parseIelState(text, state));
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      failures.push({ state, error: err });
    }
    await pause();
  });
  if (failures.length === states.length) throw failures[0]!.error;

  const failed = new Set(failures.map((f) => f.state));
  // O estado que saiu do mapa não tem mais vagas: as dele também são encerradas.
  const covered: Coverage[] = [...STATES.keys()].filter((state) => !failed.has(state)).map((state) => ({ prefix: `${state}/` }));
  return {
    postings,
    covered,
    note: `Estados com vagas no portal agora: ${states.join(", ")}.`,
    failed: failed.size ? `Sem resposta de ${[...failed].sort().join(", ")}: ${failures[0]!.error.message}` : undefined,
  };
}
