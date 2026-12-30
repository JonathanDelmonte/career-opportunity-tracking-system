/**
 * Leitura heurística de currículos (texto extraído de PDF/DOCX) → rascunhos de itens do perfil.
 *
 * Princípios:
 * - Nada é gravado automaticamente: o resultado vai para uma tela de revisão.
 * - Nada é inventado: só aparece o que está escrito no arquivo. Níveis de idioma deduzidos de palavras
 *   ("avançado") e datas só com ano são marcados como estimados/aproximados.
 * - Linhas que não puderam ser classificadas são devolvidas em `unclassified` (nada é descartado em silêncio).
 */
import { LANGUAGE_NAMES } from "@/lib/locale-names";
import { EMAIL_RE, findUrls, isContact, phoneIn, URL_RE } from "./contacts";
import { DATE_TOKEN, findPeriod, fold, isApproximate, isDuration, isFuture, parseDateToken, stripPeriod, toMonthValue, type ParsedPeriod } from "./dates";
import type { SectionKey } from "./headings";
import { splitSections, toLines, type Line, type LinkRef, type Section } from "./lines";
import { comparableUrl } from "./pdf-layout";
import { isFullName, readPerson } from "./person";
import {
  calmCase, cityOf, isActivity, isCityName, isJobTitle, isName, isOrganization, isPlace, isRole, isSelfEmployed, isSentence, labelOf, locationOf, placeOf,
  startsLow, tidyJobTitle, upperFirst, wordCount,
} from "./shape";

// ───────────────────────── Tipos de saída ─────────────────────────

export interface ExperienceDraft {
  type: "EMPLOYMENT" | "INTERNSHIP" | "APPRENTICESHIP" | "FREELANCE" | "VOLUNTEER" | "EXTRACURRICULAR" | "EXTENSION" | "RESEARCH" | "OTHER";
  workMode: "" | "ONSITE" | "HYBRID" | "REMOTE";
  title: string;
  organization: string;
  projectName: string;
  client: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  description: string;
  highlights: string[];
  technologies: string[];
  url: string;
  repositoryUrl: string;
  approximateDates: boolean;
  /** O que conferir neste item, além do que os outros campos já dizem. */
  doubts?: string[];
  source: string;
}

export interface EducationDraft {
  level: "FUNDAMENTAL" | "MEDIO" | "TECNICO" | "TECNOLOGO" | "GRADUACAO" | "POS_GRADUACAO" | "MESTRADO" | "DOUTORADO" | "CURSO_LIVRE" | "OUTRO";
  status: "IN_PROGRESS" | "COMPLETED" | "INTERRUPTED" | "PLANNED";
  institution: string;
  degree: string;
  course: string;
  currentPeriod: string;
  city: string;
  state: string;
  startDate: string;
  endDate: string;
  description: string;
  highlights: string[];
  approximateDates: boolean;
  /** O nível não está escrito: foi deduzido de a instituição ser uma faculdade. */
  guessedLevel: boolean;
  /** O arquivo não diz se terminou, nem quando. */
  guessedStatus: boolean;
  /** O que conferir neste item, além do que os outros campos já dizem. */
  doubts?: string[];
  source: string;
}

export interface ProjectDraft {
  kind: "PERSONAL" | "ACADEMIC" | "PROFESSIONAL" | "OPEN_SOURCE" | "VOLUNTEER" | "COMPETITION";
  name: string;
  role: string;
  url: string;
  repositoryUrl: string;
  isLive: boolean;
  technologies: string[];
  startDate: string;
  endDate: string;
  isOngoing: boolean;
  description: string;
  highlights: string[];
  approximateDates: boolean;
  /** O que conferir neste item, além do que os outros campos já dizem. */
  doubts?: string[];
  source: string;
}

export interface CertificationDraft {
  kind: "CERTIFICATION" | "COURSE" | "AWARD" | "COMPETITION";
  name: string;
  issuer: string;
  issueDate: string;
  workloadHours: number | null;
  credentialUrl: string;
  description: string;
  approximateDates: boolean;
  /** O que conferir neste item, além do que os outros campos já dizem. */
  doubts?: string[];
  source: string;
}

export interface SkillDraft {
  name: string;
  category: "TECHNICAL" | "TOOL" | "TECHNOLOGY" | "SOFT" | "DOMAIN" | "OTHER";
  status: "PRACTICED" | "LEARNING";
  group: string;
}

export interface LanguageDraft {
  language: string;
  level: "" | "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "NATIVE";
  /** explicit: CEFR/nativo escrito no arquivo · estimated: deduzido de palavra · missing: sem nível. */
  levelSource: "explicit" | "estimated" | "missing";
  source: string;
}

export interface PersonalDraft {
  fullName: string;
  contactEmail: string;
  phone: string;
  linkedinUrl: string;
  githubUrl: string;
  websiteUrl: string;
  city: string;
  state: string;
  headline: string;
  summary: string;
}

export interface ParsedResume {
  detectedLanguage: string | null;
  personal: PersonalDraft;
  experiences: ExperienceDraft[];
  education: EducationDraft[];
  projects: ProjectDraft[];
  certifications: CertificationDraft[];
  skills: SkillDraft[];
  languages: LanguageDraft[];
  unclassified: string[];
  sectionsFound: SectionKey[];
  warnings: string[];
  lineCount: number;
}

// ───────────────────────── Links ─────────────────────────

export type LinkKind = "repository" | "credential" | "site" | "email" | "linkedin" | "github";

const CREDENTIAL_HOSTS =
  /(?:credly\.com|cert\.efset\.org|coursera\.org\/(?:verify|account\/accomplishments)|udemy\.com\/certificate|ude\.my\/|credential\.net|accredible\.com|badgr\.|alura\.com\.br\/certificate|learn\.microsoft\.com\/[^/]+\/users\/|verify\.)/i;

function isRepoUrl(u: string): boolean {
  const m = u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").match(/^(?:github\.com|gitlab\.com|bitbucket\.org|codeberg\.org)\/(.+)$/i);
  return Boolean(m && m[1]!.split("/").filter(Boolean).length >= 2);
}

export function linkKind(l: LinkRef): LinkKind {
  const u = l.url.trim();
  if (/^mailto:/i.test(u)) return "email";
  const label = fold(l.label);
  if (/linkedin\.com\//i.test(u)) return "linkedin";
  if (/\b(reposit\w*|repo|depot|codigo|code|source|github|gitlab|bitbucket)\b/.test(label)) return "repository";
  if (/\b(credenc\w*|credenzial\w*|credential\w*|certificad\w*|certificat\w*|nachweis|verifica\w*|verify|validar|badge)\b/.test(label)) return "credential";
  if (isRepoUrl(u)) return "repository";
  if (/^(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com)\/[^/]+\/?$/i.test(u)) return "github";
  if (CREDENTIAL_HOSTS.test(u)) return "credential";
  return "site";
}

export function linksText(links: LinkRef[]): string[] {
  return links.map((l) => `${l.label || "Link"}: ${l.url}`);
}

// ───────────────────────── Idioma do documento ─────────────────────────

const STOPWORDS: Record<string, string[]> = {
  pt: ["de", "da", "do", "em", "para", "com", "e", "os", "as", "no", "na", "uma", "nao", "experiencia", "ensino"],
  en: ["the", "and", "of", "with", "for", "in", "to", "a", "an", "experience", "skills"],
  es: ["el", "la", "de", "y", "con", "para", "en", "los", "las", "una", "experiencia"],
  it: ["il", "di", "e", "con", "per", "della", "delle", "nel", "una", "esperienza"],
  fr: ["le", "la", "et", "de", "avec", "pour", "des", "les", "une", "du"],
  de: ["und", "der", "die", "das", "mit", "fur", "im", "ein", "eine", "erfahrung"],
};

export function detectLanguage(text: string): string | null {
  const words = fold(text).match(/\p{L}+/gu) ?? [];
  if (words.length < 20) return null;
  const scores = Object.entries(STOPWORDS).map(([lang, list]) => {
    const set = new Set(list);
    return [lang, words.filter((w) => set.has(w)).length] as const;
  });
  scores.sort((a, b) => b[1] - a[1]);
  const [best, second] = scores;
  if (!best || best[1] < 5) return null;
  if (second && best[1] < second[1] * 1.2) return null;
  return best[0];
}

// ───────────────────────── Entradas (experiências, formação, projetos) ─────────────────────────

interface Entry {
  header: string[];
  /** Veio com rótulo ("Cargo:", "Empresa:"): `header` é exatamente [título, organização]. */
  labeled?: boolean;
  /** A segunda linha do cabeçalho é a de metadados: "Organização · 2024 – presente · React, Node.js". */
  isMeta?: boolean;
  /** A pessoa separou a data com " · ". Embaixo de "Cargo — Projeto", vem a empresa; embaixo de "Cargo — Empresa", a cidade. */
  isDotted?: boolean;
  period: ParsedPeriod | null;
  /** O que acompanhava a data sem ser título: cidade, modalidade, situação do curso. */
  details: string[];
  description: string[];
  bullets: string[];
  technologies: string[];
  urls: string[];
  links: LinkRef[];
  raw: string[];
}

const newEntry = (): Entry => ({ header: [], period: null, details: [], description: [], bullets: [], technologies: [], urls: [], links: [], raw: [] });

/** O ponto do fim é de uma abreviatura, e não de uma frase: "Construtora Horizonte S.A.". */
const ABBREVIATED = /(?:\bs\.\s?a|\bs\.\s?r\.\s?l|\bs\.\s?p\.\s?a|\b(?:ltda|cia|inc|ltd|co|corp|jr|sr))\.$/i;

function isHeaderLike(line: Line): boolean {
  if (line.opens) return true;
  const isProse = /[.;!?]$/.test(line.text) && !ABBREVIATED.test(line.text);
  return !line.bullet && line.text.length <= 100 && !isProse && !startsLow(line.text) && !labelOf(line.text);
}

/** A linha sem a data. "Período:" é só o rótulo dela. */
function undated(line: Line, period: ParsedPeriod): string {
  const tag = labelOf(line.text);
  return stripPeriod(tag?.label === "period" ? tag.value : line.text, period);
}

/** Um curso pode não ter data nenhuma: "Universidade Exemplo · Cursando atualmente (2º período)". */
const UNDATED: ParsedPeriod = { start: null, end: null, current: false, expected: false, raw: "" };

function anchorPeriod(line: Line): ParsedPeriod | null {
  if (line.bullet) return null;
  const p = findPeriod(line.text);
  const parts = line.text.split(META_SPLIT);
  if (!p) return parts.length > 1 && line.text.length <= 240 && parts.slice(1).some((part) => part.length <= 60 && isEduPhrase(part)) ? UNDATED : null;
  // Numa linha de metadados, a data é uma das partes: o tamanho das outras não importa.
  if (parts.length > 1 && line.text.length <= 500 && parts.some(saysWhen)) return p;
  const isRange = Boolean(p.end || p.current);
  const rest = undated(line, p);
  // Uma data isolada só vale como âncora se a linha for curta (evita frases do corpo do texto).
  if (!isRange && !line.opens && rest.length > 60) return null;
  if (rest.length > 140) return null;
  return p;
}

/** Pode ser o título de uma entrada: não é data, frase nem item de lista. */
const isTitle = (line: Line): boolean => isHeaderLike(line) && !anchorPeriod(line) && (line.opens || !isSentence(line.text));

/** Junta linhas quebradas pelo PDF: continuação de frase e de marcador. */
function reflow(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const urlOnly = findUrls(l.text).join(" ").length >= l.text.trim().length - 3;
    if (prev && !l.bullet && !urlOnly && startsLow(l.text) && !/[.!?:]$/.test(prev.text)) {
      prev.text = `${prev.text} ${l.text}`;
      if (l.links?.length) prev.links = [...(prev.links ?? []), ...l.links];
      continue;
    }
    out.push({ ...l });
  }
  return out;
}

/** "React, TypeScript e Figma" de uma linha "Tecnologias: …"; nulo se for uma frase. */
function labeledTech(value: string): string[] | null {
  const items = value
    .replace(/\.$/, "")
    .split(/\s*[,;|•·]\s*|\s+(?:e|and|y|und|et)\s+(?=[^,;|•·]+$)/)
    .map((x) => x.trim())
    .filter(Boolean);
  return items.length && items.every((x) => x.length <= 40 && x.split(/\s+/).length <= 4) ? items : null;
}

function finishBody(entry: Entry, body: Line[]) {
  reflow(body).forEach((l, i) => {
    const urls = findUrls(l.text);
    if (urls.length && urls.reduce((text, u) => text.replace(u, ""), l.text).replace(/[\s·|,]/g, "").length < 4) {
      entry.urls.push(...urls);
      return;
    }
    // "Período atual: 5º semestre" tem campo próprio na formação.
    if (TERM_LINE.test(fold(l.text))) return void entry.details.push(l.text);
    const tag = labelOf(l.text);
    const tech = tag?.label === "technologies" ? labeledTech(tag.value) : i === 0 ? techIn(l.text) : l.bullet ? null : techList(l.text);
    if (tech) entry.technologies.push(...tech);
    else if (tag?.label === "place" && isPlace(tag.value)) entry.details.push(tag.value);
    else {
      const text = tag?.label === "activities" ? upperFirst(tag.value) : l.text;
      if (text) (l.bullet ? entry.bullets : entry.description).push(text);
    }
  });
  // Lista cujos marcadores se perderam na extração: linhas soltas, cada uma com a sua maiúscula.
  if (!entry.bullets.length && entry.description.length > 1 && entry.description.every((t) => t.length <= 240 && /^[\p{Lu}\d"“]/u.test(t) && !t.endsWith(":")))
    entry.bullets = entry.description.splice(0);
}

/** Linha de metadados no estilo "Organização · Cliente: X · 2024 – presente · React, Node.js". */
const META_SPLIT = /\s+[·|]\s+/;
const CLIENT = /^(?:cliente(?: final)?|client|customer|kunde)\s*:\s*(.+)$/i;

/** Ao lado da data, mas sem ser título: cidade, modalidade ou situação do curso. */
const isDetail = (text: string): boolean => text.split(META_SPLIT).every((part) => isPlace(part) || isEduPhrase(part));

/** A parte que só diz quando foi: "mar. 2025 – presente", "início em 2023, previsão de conclusão em 2027". */
const saysWhen = (part: string): boolean => isDateOnly(part) || (part.length <= 90 && isEduPhrase(part) && findPeriod(part) !== null);

/** Uma lista de tecnologias, ou uma só das conhecidas. */
const techIn = (text: string): string[] | null => techList(text) ?? (isKnownTech(text) ? [text] : null);

/** Um programa que o Farol não conhece ("Totvs Protheus"), no lugar das tecnologias: um nome curto, e não um lugar nem um tipo de contrato. */
const isToolName = (text: string): boolean =>
  text.length <= 40 && wordCount(text) <= 4 && isName(text) && !isRole(text) && !isOrganization(text) && !isCityName(text) && !/^(?:clt|pj|mei|temporari[oa]|efetiv[oa]|(?:zona|regiao|bairro|centro|setor|unidade)\b.*)$/.test(fold(text));

/**
 * O que acompanha a data. Na linha de metadados, as tecnologias vêm depois dela: "Loja Aurora · 2022 – 2024 · React, Git".
 * As desconhecidas só contam se já se sabe a empresa: em "2022 – 2024 · Aurora, Contagem", é ela que vem depois, com a cidade.
 */
function besideDate(line: Line, p: ParsedPeriod, above: string, isProject: boolean): { rest: string; technologies: string[]; isMeta: boolean; isDotted: boolean } {
  const parts = line.text.split(META_SPLIT);
  const at = p.raw ? parts.findIndex((part) => part.includes(p.raw)) : -1;
  const isDotted = !line.tab && at >= 0 && parts.length > 1 && isDateOnly(parts[at]!);
  const isEmployer = (part: string) => !isRole(part) && !isPlace(part) && !isCityName(part) && !CLIENT.test(part);
  const isComplete = isProject || splitPair(above)[1] !== "" || parts.slice(0, Math.max(0, at)).some(isEmployer);
  const technologies: string[] = [];
  const kept = parts.filter((part, i) => {
    if (at < 0 || i <= at || isPlace(part)) return true;
    const tech = techIn(part) ?? (isDotted && isComplete && isToolName(part) ? [part] : null);
    if (!tech || !(isComplete || tech.some(isKnownTech))) return true;
    technologies.push(...tech);
    return false;
  });
  const rest = undated({ ...line, text: kept.join(" · ") }, p).replace(/(?:\s*·\s*){2,}/g, " · ");
  return { rest, technologies, isMeta: technologies.length > 0 || parts.some((part) => CLIENT.test(part)), isDotted };
}

/** O ano de "Arquiteta — Reforma 2024" faz parte do nome, se o período inteiro vem na linha de baixo. */
function isYearInName(l: Line, p: ParsedPeriod, next: Line | undefined): boolean {
  if (p.end || p.current || p.start?.month !== null || isDateOnly(l.text) || !next || next.bullet) return false;
  const below = findPeriod(next.text);
  return Boolean(below && (below.end || below.current) && next.text.split(META_SPLIT).some(isDateOnly));
}

/** A empresa embaixo de um título que já tem dois lados: "Cargo — Projeto", "Letras – Português/Inglês". */
function isEmployerLine([line, next]: Line[], title: string): boolean {
  const [, side] = splitPair(title);
  if (!line || !isHeaderLike(line) || !side || isOrganization(side) || isPlace(side)) return false;
  const [name = "", ...others] = line.text.split(META_SPLIT);
  if (others.some((o) => CLIENT.test(o)) || isOrganization(name) || isSelfEmployed(name) || INSTITUTION_RE.test(fold(name))) return true;
  if (!isName(name) || isCityName(name) || isActivity(name)) return false;
  if (others.length) return others.every((o) => isPlace(o) || isCityName(o));
  // Um nome sozinho, sem outros parecidos embaixo: aí seria uma lista.
  const endsPhrase = next !== undefined && /[.!?]$/.test(next.text) && !ABBREVIATED.test(next.text);
  const isAlone = !next || next.bullet || endsPhrase || techIn(next.text) !== null || isSentence(next.text) || findUrls(next.text).length > 0;
  return isAlone && wordCount(name) <= 5 && (title.includes(" — ") || DEGREE_RE.test(title));
}

/**
 * No PDF do LinkedIn, a empresa com vários cargos aparece uma vez só, com o tempo total embaixo:
 * "Loja Serra Verde", "2 anos 2 meses", e depois cada cargo. Aqui ela volta para cima de cada um.
 */
function repeatEmployer(lines: Line[]): Line[] {
  const out: Line[] = [];
  let employer: Line | undefined;
  lines.forEach((l, i) => {
    if (isDuration(l.text)) {
      employer = out.at(-1);
      return;
    }
    const above = lines[i - 1];
    const next = lines[i + 1];
    if (employer && above && next && !isDuration(above.text) && isTitle(l) && anchorPeriod(next)) {
      if (isTitle(above) && !isPlace(above.text)) employer = undefined;
      else out.push({ text: employer.text, bullet: false });
    }
    out.push(l);
  });
  return out;
}

/** Só a data, com ou sem rótulo: "03/2022 a 08/2024", "Período: 2022 – 2024". */
function isDateOnly(text: string): boolean {
  const value = labelOf(text)?.value ?? text;
  const period = findPeriod(value);
  return period !== null && stripPeriod(value, period).length < 2;
}

const unmark = (l: Line): Line => ({ ...l, bullet: false, mark: undefined });

/** "Agenda Escolar: aplicativo para provas" → o nome e o que ele é; nulo quando o resto não é uma descrição. */
function splitDescribed(text: string): [string, string] | null {
  const [, name = "", about = ""] = text.match(/^(.{2,60}?)(?:\s+[–—-]|:)\s+(.+)$/) ?? [];
  const isLink = findUrls(about).join(" ").length >= about.length - 3;
  return name && !isLink && !isSentence(name) && (/^\p{Ll}/u.test(about) || isSentence(about)) ? [name, about] : null;
}

/** Já traz os dois lados: "Cargo – Empresa", "Curso, Instituição". */
const isWhole = (text: string): boolean => Boolean(splitPair(text)[1] || splitSchool(text)[1] || splitRole(text));

/** Traz os dois lados, um cargo, uma empresa ou um nível de ensino. */
const isNamed = (text: string): boolean => Boolean(splitPair(text)[1]) || isRole(text) || isOrganization(text) || INSTITUTION_RE.test(fold(text)) || educationLevel(text) !== "OUTRO";

/**
 * Marcador na primeira linha da seção marca os próprios itens ("• Loja Aurora – Vendedora"), e não o que
 * há dentro deles. Devolve as linhas de cada um; nulo quando os marcadores estão no lugar de costume.
 */
function splitMarked(lines: Line[]): Line[][] | null {
  const [first] = lines;
  if (!first?.bullet) return null;
  const marked = lines.filter((l) => l.bullet && l.mark === first.mark);
  const label = labelOf(first.text)?.label;
  const isRange = (p: ParsedPeriod | null) => Boolean(p?.end || p?.current);
  const hasRange = isRange(findPeriod(first.text));
  const hasDate = marked.some((l) => findPeriod(l.text));
  const opens = (l: Line): boolean => {
    const tag = labelOf(l.text);
    if (tag) return tag.label === label;
    const period = findPeriod(l.text);
    const title = stripPeriod(l.text, period);
    const isDescribed = splitDescribed(title) !== null;
    if (title.length < 2 || (isSentence(title) && !isDescribed)) return false;
    return hasRange ? isRange(period) : period !== null || !hasDate || isNamed(title) || (isDescribed && splitDescribed(first.text) !== null);
  };
  // Até a data e os rótulos têm o mesmo marcador: ele não separa nada.
  if (marked.some((l) => isDateOnly(l.text) || (l !== first && labelOf(l.text) && labelOf(l.text)!.label !== label))) return [lines.map(unmark)];
  if (!opens(first)) return null;

  const groups: Line[][] = [];
  for (const l of lines) {
    if (!marked.includes(l) || !opens(l)) {
      groups.at(-1)!.push(l);
      continue;
    }
    // "Vendedora na Loja Aurora (2022 a 2024): atendimento e caixa."
    const [, head = "", rest = ""] = l.text.match(/^([^:]{5,120}):\s+(.{10,})$/) ?? [];
    const period = findPeriod(head);
    const isProse = period !== null && !labelOf(l.text) && stripPeriod(head, period).length >= 2;
    groups.push([{ ...unmark(l), text: (isProse ? head : l.text).replace(/\.$/, ""), opens: true }]);
    if (isProse) groups.at(-1)!.push({ text: upperFirst(rest), bullet: false });
  }
  return groups.map((group) => {
    // "◦ Vendedora" e "◦ 03/2022 a 08/2024" ainda são o cabeçalho: ele vai até a data.
    const date = group.some(anchorPeriod) ? -1 : group.findIndex((l) => isDateOnly(l.text));
    return group.map((l, i) => (l.bullet && (i <= date || labelOf(l.text)) ? unmark(l) : l));
  });
}

/** Acha as entradas de uma seção. Sem rótulos, cada data marca uma; sem datas, vale o desenho das linhas. */
export function splitEntries(source: Line[], isProject = false): { entries: Entry[]; preamble: string[] } {
  const groups = splitMarked(source);
  if (groups) {
    const parts = groups.map((g) => splitEntries(g, isProject));
    return { entries: parts.flatMap((p) => p.entries), preamble: parts.flatMap((p) => p.preamble) };
  }
  const labeled = splitLabeled(source);
  if (labeled) return { entries: labeled, preamble: [] };
  if (!source.some(anchorPeriod)) return splitWithoutDates(source);
  const lines = repeatEmployer(source);
  const anchors = lines.flatMap((l, i) => {
    const p = anchorPeriod(l);
    return p && !isYearInName(l, p, lines[i + 1]) ? [{ i, p }] : [];
  });
  const isAnchor = new Set(anchors.map(({ i }) => i));

  // Com marcadores, linha sem marcador é cabeçalho. Sem eles, os itens se confundem com títulos:
  // quem diz quantas linhas vêm antes da data é a primeira entrada, que não tem itens acima.
  const marked = lines.some((l) => l.bullet);
  let height = 2;
  let titleAbove = marked;
  type Draft = { start: number; anchor: number; header: string[]; period: ParsedPeriod; details: string[]; headerAfter: boolean; technologies: string[]; isMeta: boolean; isDotted: boolean };
  const drafts: Draft[] = [];
  let boundary = -1;
  anchors.forEach(({ i, p }, k) => {
    const above = (max: number): string[] => {
      const out: string[] = [];
      const canOpen = (j: number) => isTitle(lines[j]!) || (!isAnchor.has(j) && isYearInName(lines[j]!, findPeriod(lines[j]!.text) ?? UNDATED, lines[j + 1]));
      for (let j = i - 1; j > boundary && out.length < max && canOpen(j); j--) {
        if (out.length && !marked && height < 2 && (splitPair(out[0]!)[1] || !isName(lines[j]!.text))) break;
        // "Cargo — Empresa" já está completo: o que há em cima é da entrada anterior.
        if (out.length && isOrganization(splitPair(out[0]!)[1])) break;
        out.unshift(lines[j]!.text);
      }
      return out;
    };
    const prev = i - 1 > boundary ? lines[i - 1]!.text : "";
    const { rest, technologies, isMeta, isDotted } = besideDate(lines[i]!, p, prev, isProject);
    const alone = rest.length < 2 || isDetail(rest);
    let header: string[];
    if (alone) {
      header = above(2);
      if (k === 0 && header.length) height = header.length;
      if (k === 0) titleAbove = header.length > 0;
    } else {
      // Título numa linha; empresa ou metadados com o período na seguinte (ou a empresa antes do cargo).
      const names = rest
        .split(META_SPLIT)
        .filter((part, n) => !isPlace(part) && !(n > 0 && isCityName(part)) && !CLIENT.test(part) && !techList(part))
        .flatMap((part) => part.split(/\s+[—–-]\s+/));
      // "Freelancer", embaixo de "Fotógrafa — Nova identidade visual", está no lugar da empresa.
      const isJob = (n: string) => isRole(n) && !(isSelfEmployed(n) && (isRole(prev) || splitPair(prev)[1] !== ""));
      const missing = !names.some(isJob) || (names.length === 1 && (isMeta || !isRole(prev)));
      // Se a seção já começa com a data na linha do título, a empresa que aparece acima é a da entrada anterior.
      const title = missing && (isMeta || k === 0 || titleAbove || (anchors[0]!.i > 0 && (isOrganization(prev) || isRole(prev)))) ? above(1) : [];
      if (k === 0) titleAbove = title.length > 0;
      header = [...title, rest];
    }
    const own = alone ? header.length : header.length - 1;
    drafts.push({ start: i - own, anchor: i, header, period: p, details: alone && rest.length >= 2 ? rest.split(META_SPLIT) : [], headerAfter: header.length === 0, technologies, isMeta, isDotted });
    boundary = i;
  });

  const entries = drafts.map((d, k) => {
    const end = k + 1 < drafts.length ? drafts[k + 1]!.start : lines.length;
    const body = lines.slice(d.anchor + 1, end);
    const header = [...d.header];
    const details = [...d.details];
    const takePlace = () => {
      const [first] = body;
      // "Contagem", sozinha, só é a cidade se o cargo e a empresa já estão em cima.
      const isCity = first !== undefined && isCityName(first.text) && (header.length > 1 || isOrganization(splitPair(header[0] ?? "")[1]));
      if (first && !first.bullet && (isPlace(first.text) || isCity)) details.push(body.shift()!.text);
    };
    const completes = () => Boolean(body.length && isHeaderLike(body[0]!) && body[0]!.text.length <= 90 && !isWhole(header[0]!) && isName(body[0]!.text));
    let isMeta = d.isMeta;
    takePlace();
    // Data primeiro ("2020 – 2022" / "Cargo" / "Empresa"): o cabeçalho vem depois.
    if (d.headerAfter && body.length && isHeaderLike(body[0]!)) header.push(body.shift()!.text);
    if (header.length === 1 && completes()) {
      header.push(body.shift()!.text);
      takePlace();
    } else if (header.length === 1 && isEmployerLine(body, header[0]!)) {
      header.push(body.shift()!.text);
      isMeta = true;
    }
    const own = lines.slice(d.start, end);
    const entry: Entry = { ...newEntry(), header, isMeta, isDotted: d.isDotted, period: d.period, details, technologies: d.technologies, links: own.flatMap((l) => l.links ?? []), raw: own.map((l) => l.text) };
    finishBody(entry, body);
    return entry;
  });

  const preamble = lines.slice(0, drafts[0]!.start).map((l) => l.text);
  return { entries, preamble };
}

/** "Empresa: X", "Cargo: Y", "Período: Z", em linhas separadas ou na mesma. Nulo se a seção não usa rótulos. */
function splitLabeled(lines: Line[]): Entry[] | null {
  const rows = lines.flatMap((l) => {
    const parts = l.bullet ? [l.text] : l.text.split(/\s*(?:[|·;]|\s[–—-]\s)\s*(?=[\p{L} ]{3,40}:\s)/u);
    return parts.length > 1 && parts.every((p) => labelOf(p)) ? parts.map((text, i) => ({ ...l, text, links: i ? [] : l.links })) : [l];
  });
  const labelAt = (i: number) => (rows[i] && !rows[i]!.bullet ? (labelOf(rows[i]!.text)?.label ?? null) : null);
  if (!rows.some((_, i) => labelAt(i) === "title" || labelAt(i) === "organization")) return null;

  type Draft = { title: string; organization: string; body: Line[]; entry: Entry };
  const drafts: Draft[] = [];
  let cur: Draft | undefined;
  const open = () => {
    cur = { title: "", organization: "", body: [], entry: { ...newEntry(), labeled: true } };
    drafts.push(cur);
    return cur;
  };
  const named = (d: Draft, text: string) => (isRole(text) ? (d.title = text) : (d.organization = text));
  rows.forEach((l, i) => {
    const tag = l.bullet ? null : labelOf(l.text);
    const period = tag && tag.label !== "period" ? null : tag ? findPeriod(tag.value) : anchorPeriod(l);
    let d = cur;
    if (tag?.label === "title" || tag?.label === "organization") {
      if (!d || d[tag.label] || d.body.length) d = open();
      d[tag.label] = tag.value.replace(/\.$/, "");
    } else if (period) {
      const rest = tag ? "" : stripPeriod(l.text, period);
      const name = rest.length >= 2 && !isDetail(rest);
      if (!d || d.entry.period || (name && (d.body.length || d.organization))) d = open();
      d.entry.period = period;
      if (name) named(d, rest);
      else if (rest) d.entry.details.push(rest);
    } else if (!tag && isTitle(l) && (labelAt(i + 1) === "title" || labelAt(i + 1) === "period")) {
      // Empresa solta, com o "Cargo:" logo abaixo.
      if (!d || d.organization || d.body.length) d = open();
      named(d, l.text);
    } else if (tag?.label === "place" || tag?.label === "status") (d ??= open()).entry.details.push(tag.value);
    else (d ??= open()).body.push(l);
    d.entry.raw.push(l.text);
    d.entry.links.push(...(l.links ?? []));
  });
  return drafts.map(({ title, organization, body, entry }) => {
    entry.header = [title, organization];
    finishBody(entry, body);
    return entry;
  });
}

function splitWithoutDates(lines: Line[]): { entries: Entry[]; preamble: string[] } {
  const entries: Entry[] = [];
  let current: { entry: Entry; body: Line[] } | null = null;
  const flush = () => {
    if (current) {
      finishBody(current.entry, current.body);
      entries.push(current.entry);
    }
  };
  for (const l of lines) {
    const loneUrl = findUrls(l.text).length > 0 && l.text.split(/\s+/).length === 1;
    const title = isTitle(l) && !loneUrl && !(current && techList(l.text));
    const [above = "", second] = current?.entry.header ?? [];
    // "Vendedora – Loja Aurora" já está completo: "Caixa – Mercado Central", embaixo, é outro item.
    const isFull = second !== undefined || (isWhole(above) && isNamed(l.text) && !isPlace(l.text));
    if (title && (!current || current.body.length > 0 || isFull)) {
      flush();
      current = { entry: { ...newEntry(), header: [l.text] }, body: [] };
    } else if (title && current) current.entry.header.push(l.text);
    else {
      current ??= { entry: newEntry(), body: [] };
      current.body.push(l);
    }
    current.entry.raw.push(l.text);
    current.entry.links.push(...(l.links ?? []));
  }
  flush();
  return { entries, preamble: [] };
}

/** "React, Node.js, PostgreSQL" → lista de tecnologias; null quando a linha não parece uma lista técnica. */
export function techList(text: string): string[] | null {
  const t = text.trim().replace(/[.;]$/, "");
  if (!t || t.length > 220 || /:\s/.test(t)) return null;
  // Com vírgulas, elas são o separador e "Three.js / React Three Fiber" fica como a pessoa escreveu;
  // sem vírgulas, aceita listas separadas por barras ("React / Node.js / PostgreSQL").
  const items = t
    .split(/[,;]/.test(t) ? /\s*[,;]\s*/ : /\s+[/|]\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (items.length < 2) return null;
  if (items.some((i) => i.length > 40 || i.replace(/\s+\/\s+/g, "/").split(/\s+/).length > 3)) return null;
  const hint = /[.#+]|^\p{Lu}[\p{L}\d]*(?:\s\p{Lu}[\p{L}\d]*){0,2}$|^[A-Z0-9]{2,6}$/u;
  const techy = items.filter((i) => isKnownTech(i) || hint.test(i)).length;
  return techy / items.length >= 0.6 ? [...new Set(items)] : null;
}

interface Meta {
  org: string;
  client: string;
  location: string;
  tech: string[];
}

function parseMeta(text: string): Meta {
  const m: Meta = { org: "", client: "", location: "", tech: [] };
  for (const raw of text.replace(/(?:\s*[·|]\s*){2,}/g, " · ").split(META_SPLIT)) {
    const part = raw.replace(/^[\s·|]+|[\s·|]+$/g, "").trim();
    if (!part) continue;
    const client = part.match(CLIENT);
    if (client) {
      m.client = client[1]!.trim();
      continue;
    }
    if (isPlace(part)) {
      m.location ||= placeOf(part) ?? "";
      continue;
    }
    const tech = techList(part);
    if (tech) {
      m.tech.push(...tech);
      continue;
    }
    // Depois da empresa vem o lugar: "Loja Aurora · Contagem".
    if (!m.org) m.org = part;
    else m.location ||= part;
  }
  return m;
}

export function pickLinks(links: LinkRef[], urls: string[]): { site: string; repo: string; credential: string } {
  const of = (k: LinkKind) => links.find((l) => linkKind(l) === k)?.url ?? "";
  const repo = of("repository") || urls.find(isRepoUrl) || "";
  const site = of("site") || urls.find((u) => u !== repo && !isRepoUrl(u) && !/linkedin\.com|github\.com/i.test(u)) || "";
  return { site, repo, credential: of("credential") };
}

const SPLIT_RE = /\s+(?:—|–|-|\||·|@|at|en|chez|bei|presso)\s+/i;

function splitPair(text: string): [string, string] {
  const parts = text.split(SPLIT_RE).map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 2) return [parts[0]!, parts.slice(1).join(" — ")];
  return [text.trim(), ""];
}

function has(text: string, re: RegExp): boolean {
  return re.test(fold(text));
}

// ───────────────────────── Mapeadores ─────────────────────────

/** Tipo de experiência indicado no título da seção ("EXPERIÊNCIA — PROJETO DE EXTENSÃO"). */
function typeFromQualifier(q: string): ExperienceDraft["type"] | null {
  const f = fold(q);
  if (!f) return null;
  if (/\bextensao\b/.test(f)) return "EXTENSION";
  if (/\b(voluntari\w*|volunteer\w*)\b/.test(f)) return "VOLUNTEER";
  if (/\b(estagi\w*|internships?|practicas|tirocin\w*)\b/.test(f)) return "INTERNSHIP";
  if (/\b(aprendiz\w*|apprentice\w*)\b/.test(f)) return "APPRENTICESHIP";
  if (/\b(pesquisa|iniciacao cientifica|research)\b/.test(f)) return "RESEARCH";
  if (/\b(freela\w*|freelanc\w*|autonom\w*)\b/.test(f)) return "FREELANCE";
  if (/\b(extracurricular\w*|atividades?)\b/.test(f)) return "EXTRACURRICULAR";
  return null;
}

/** "Cargo, Empresa", "Empresa, cargo" e "Cargo na Empresa": só separa quando os dois lados deixam claro o que são. */
function splitRole(text: string): [string, string] | null {
  const m = text.match(/^(.{3,60}?)(?:,\s+|\s+n[ao]s?\s+)(.{2,80})$/i);
  if (m && isRole(m[1]!) && isName(m[2]!) && !isRole(m[2]!)) return [m[1]!, m[2]!];
  const [company = "", role = "", ...more] = text.split(/,\s+/);
  return !more.length && isOrganization(company) && isRole(role) ? [role, company] : null;
}

function experienceFrom(e: Entry, section: SectionKey, qualifier = ""): ExperienceDraft {
  let title = "";
  let organization = "";
  let projectName = "";
  let client = "";
  let location = "";
  let technologies = e.technologies;
  const places = [...e.details];
  const header = [...e.header];
  // "Loja Aurora" em cima e "Vendedora · 2022 – 2024 · Excel" embaixo: aqui o cargo é que está nos metadados.
  const isBelow = isRole(header[1] ?? "") && !isRole(header[0] ?? "") && !(isSelfEmployed(header[1]!.split(META_SPLIT)[0]!) && splitPair(header[0]!)[1]);
  const isMeta = e.isMeta || (e.isDotted && (header[0] ?? "").includes(" — "));
  const metaIdx = header.findIndex((h, i) => i > 0 && (META_SPLIT.test(h) || (isMeta && !isBelow)));
  if (e.labeled) [title, organization] = [header[0] ?? "", header[1] ?? ""];
  else if (metaIdx > 0) {
    // "Cargo — Projeto" + "Organização · Cliente: X · período · tecnologias"
    const meta = parseMeta(header[metaIdx]!);
    places.push(...header.splice(metaIdx, 1)[0]!.split(META_SPLIT));
    client = meta.client;
    technologies = [...meta.tech, ...technologies];
    const [t, rest] = splitPair(header[0] ?? "");
    title = t;
    location = meta.location;
    // "Cargo — Empresa" em cima e só o lugar embaixo: "Contagem · 2022 – 2024".
    const isWhere = !client && !location && (isCityName(meta.org) || (isOrganization(rest) && !isOrganization(meta.org) && !isRole(meta.org)));
    if (rest && meta.org && isWhere) [organization, location] = [rest, meta.org];
    else if (meta.org) [organization, projectName] = [meta.org, rest];
    else organization = rest || header[1] || "";
  } else {
    // Duas linhas são título e empresa; uma só traz os dois. A cidade pode vir no fim de qualquer uma.
    const parts = (header.length > 1 ? header : [header[0] ?? ""]).map((line) => line.split(/\s+(?:—|–|-|\||·)\s+/));
    for (const p of parts) while (p.length > 1 && isPlace(p[p.length - 1]!)) places.push(p.pop()!);
    const names = parts.length > 1 ? parts.map((p) => p.join(" — ")) : parts[0]!.length > 1 ? parts[0]! : (splitRole(parts[0]![0]!) ?? splitPair(parts[0]![0]!));
    // "Empresa — Cargo" também é comum: quem tem cara de cargo é o título. "Autônoma", no fim, está no lugar da empresa.
    const at = Math.max(0, names.findIndex((n, i) => isRole(n) && !(i > 0 && isSelfEmployed(n))));
    title = names[at] ?? "";
    organization = names.filter((n, i) => i !== at && n).join(" — ");
  }
  const description = [...e.description];
  location ||= places.map((p) => placeOf(p) ?? (isCityName(p) ? p : null)).find(Boolean) ?? "";
  // A modalidade só conta no cabeçalho: no corpo, "remoto" pode ser o assunto do trabalho.
  const all = [title, organization, ...places].join(" ");
  const fromQualifier = typeFromQualifier(qualifier);
  let type: ExperienceDraft["type"] =
    fromQualifier ?? (section === "volunteering" ? "VOLUNTEER" : section === "activities" ? "EXTRACURRICULAR" : "EMPLOYMENT");
  const tf = `${title} ${organization}`;
  // O título da seção já diz que é voluntariado: "Monitora", ali, não muda isso.
  if (!fromQualifier && section !== "volunteering") {
    if (has(tf, /\b(estagi\w*|intern(ship)?|practicas|tirocin\w*|stagiaire|praktik\w*|trainee)\b/)) type = "INTERNSHIP";
    else if (has(tf, /\b(jovem aprendiz|aprendiz\w*|apprentice\w*|apprendist\w*|apprenti\w*|azubi|auszubildende\w*)\b/)) type = "APPRENTICESHIP";
    else if (section !== "activities" && has(tf, /\b(freela\w*|freelanc\w*|autonom\w*|por conta propria|self-employed)\b/)) type = "FREELANCE";
    else if (has(tf, /\b(voluntari\w*|volunteer\w*|volontari\w*|benevol\w*|ehrenamt\w*)\b/)) type = "VOLUNTEER";
    else if (has(tf, /\b(pesquisa\w*|iniciacao cientifica|research\w*|investigacion|ricerca|recherche|forschung)\b/)) type = "RESEARCH";
    else if (has(tf, /\b(monitor\w*|extracurricular\w*)\b/)) type = "EXTRACURRICULAR";
  }
  const workMode: ExperienceDraft["workMode"] = has(all, /\b(remoto|remote|home office|teletrabalho|da remoto|teletravail|fernarbeit)\b/)
    ? "REMOTE"
    : has(all, /\b(hibrido|hybrid|ibrido|hybride)\b/)
      ? "HYBRID"
      : has(all, /\b(presencial|on-site|onsite|in sede|sur site|vor ort)\b/)
        ? "ONSITE"
        : "";
  const p = e.period;
  const { site, repo } = pickLinks(e.links, e.urls);
  return {
    type,
    workMode,
    title,
    organization,
    projectName,
    client,
    location,
    startDate: toMonthValue(p?.start ?? null),
    endDate: p?.current ? "" : toMonthValue(p?.end ?? null),
    isCurrent: Boolean(p?.current),
    description: description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    technologies: uniqueNames(technologies),
    url: site,
    repositoryUrl: repo,
    approximateDates: isApproximate(p),
    source: [...e.raw, ...linksText(e.links)].join("\n"),
  };
}

export function uniqueNames(list: string[]): string[] {
  const seen = new Set<string>();
  return list.filter((x) => !seen.has(fold(x)) && seen.add(fold(x))).slice(0, 30);
}

/** Atividade numa linha: "Evento 2024 (observação) — descrição (ORG)". O traço de "(2023 – 2024)" não separa nada. */
function activityFrom(l: Line): ExperienceDraft | null {
  const text = l.text.trim();
  const m = text.match(/^((?:[^(]|\([^()]*\)|\((?![^()]*\))){3,140}?)\s+[—–]\s+(.+)$/);
  let title = m ? m[1]!.trim() : text;
  let description = m ? m[2]!.trim() : "";
  if (!m && text.length > 140) {
    const cut = text.match(/^(.{3,100}?)(?::\s|\.\s)(.+)$/);
    if (!cut) return null;
    title = cut[1]!.trim();
    description = cut[2]!.trim();
  }
  const period = findPeriod(title) ?? (description ? findPeriod(description) : null);
  const current = Boolean(period?.current) || has(title, /\b(em andamento|atualmente|em curso|ongoing|in progress|currently)\b/);
  const start = period?.start ?? null;
  const end = current ? null : (period?.end ?? (start && !isFuture(start) ? start : null));
  // "(fev. 2024 – dez. 2024)" é só a data; "(três meses, em andamento)" conta algo mais e fica no título.
  const [name, note] = splitParenthetical(title);
  if (name && isDateOnly(note.slice(1, -1))) title = name;
  const acronym = description.match(/\(([A-Z][A-Z0-9&.-]{1,15}(?:\s*[/,]\s*[A-Z][A-Z0-9&.-]{1,15}){0,3})\)/);
  const organization = acronym?.[1] ?? splitParenthetical(title)[0].replace(/\b(19|20)\d{2}\b/g, "").trim();
  const links = l.links ?? [];
  const { site, repo } = pickLinks(links, findUrls(text));
  return {
    type: "EXTRACURRICULAR",
    workMode: "",
    title,
    organization,
    projectName: "",
    client: "",
    location: "",
    startDate: toMonthValue(start),
    endDate: toMonthValue(end),
    isCurrent: current,
    description,
    highlights: [],
    technologies: [],
    url: site,
    repositoryUrl: repo,
    approximateDates: Boolean(start && start.month === null),
    source: [text, ...linksText(links)].join("\n"),
  };
}

function splitParenthetical(text: string): [string, string] {
  const m = text.match(/^(.*?)\s*(\([^()]*\))\s*$/);
  return m ? [m[1]!.trim(), m[2]!] : [text.trim(), ""];
}

const INSTITUTION_RE =
  /\b(universidade|faculdade|centro universitario|colegio|escola|instituto|etec|fatec|senai|senac|sesi|cefet|uf[a-z]{1,4}|usp|unicamp|unesp|unifesp|unb|uerj|univesp|puc|fgv|ibmec|insper|espm|estacio|mackenzie|anhanguera|uninter|unip|unopar|uninove|unicesumar|uniasselvi|cruzeiro do sul|if(?:sp|mg|rj|ba|ce|pe|rs|sc|pr|go|es|pb|rn|al|ma|pi|mt|ms|ac|ro|am|ap)|university|college|school|academy|universidad|colegio|escuela|universita|politecnico|liceo|istituto|universite|ecole|lycee|hochschule|universitat|gymnasium|fachhochschule|schule)\b/;

export function educationLevel(text: string): EducationDraft["level"] {
  const t = fold(text);
  if (/\b(medio tecnico|tecnico integrado|integrado ao (?:ensino )?(?:medio|tecnico))\b/.test(t)) return "TECNICO";
  if (/\b(ensino medio|(?:2[ºo°]?|segundo) grau|high school|secondary school|bachillerato|liceo|lycee|baccalaureat|abitur|gymnasium|scuola superiore)\b/.test(t)) return "MEDIO";
  if (/\b(ensino fundamental|(?:1[ºo°]?|primeiro) grau|middle school|primary school|educacion primaria|scuola media|college \(fr\)|grundschule)\b/.test(t)) return "FUNDAMENTAL";
  if (/\b(doutorado|doutora?|doctorate|phd|ph\.d|doctorado|dottorato|doctorat|promotion)\b/.test(t)) return "DOUTORADO";
  if (/\b(mestrado|mestre|master|msc|m\.sc|mba|maestria|laurea magistrale)\b/.test(t)) return /\bmba\b/.test(t) ? "POS_GRADUACAO" : "MESTRADO";
  if (/\b(pos[- ]?gradua(?:cao|d[oa])|especializacao|postgraduate|post-graduate|especializacion|specializzazione)\b/.test(t)) return "POS_GRADUACAO";
  if (/\b(tecnologo|tecnologia em)\b/.test(t)) return "TECNOLOGO";
  if (/\b(tecnic[oa]|technical|tecnico superior|technicien|techniker)\b/.test(t)) return "TECNICO";
  if (/\b(bacharel(?:ado)?|licenciatura|licenciad[oa]|graduacao|graduad[oa]|(?:ensino )?superior (?:completo|incompleto|em)|ensino superior|bachelor|bsc|b\.sc|ba|grado|laurea|licence|bachelier)\b/.test(t)) return "GRADUACAO";
  if (/\b(curso livre|bootcamp|curso de|course)\b/.test(t)) return "CURSO_LIVRE";
  return "OUTRO";
}

const EDU_STATUS_SUFFIX =
  /\s*(?:[—–|·,-]\s*|\(\s*)(em curso|cursando(?: atualmente)?|em andamento|in progress|ongoing|en curso|in corso|en cours|laufend|conclu[íi]d[oa]|conclus[ãa]o|completo|completed|graduated|trancad[oa]|interrompid[oa]|previs[ãa]o(?: de (?:conclus[ãa]o|t[ée]rmino))?|in[íi]cio|t[ée]rmino)(?:\s+(?:em|in|en))?\s*:?\s*\)?\s*$/i;
const DEGREE_RE =
  /^(bacharel(?:ado)?|licenciatura|licenciad[oa]|gradua[çc][ãa]o|graduad[oa]|p[óo]s[- ]?graduad[oa]|tecn[óo]logo|ensino m[ée]dio t[ée]cnico|curso t[ée]cnico|t[ée]cnico|especializa[çc][ãa]o|mestrado(?: profissional| acad[êe]mico)?|doutorado|mba|p[óo]s[- ]gradua[çc][ãa]o|bachelor(?:['’]s)?(?: degree)?(?: of (?:science|arts|engineering))?(?: - [A-Z.]{2,6})?|master(?:['’]s)?(?: degree)?(?: of (?:science|arts|engineering|business administration))?(?: - [A-Z.]{2,6})?|b\.?sc\.?|m\.?sc\.?|ph\.?d\.?|laurea(?: magistrale| triennale)?)(?:\s+(?:em|in|de|en|of|di)\s+|\s*,\s+)(.{3,})$/i;
/** As frases da formação que trazem a data, procuradas no texto sem acentos: "início em fev. 2023", "concluído em 2022". */
const dated = (words: string): RegExp => new RegExp(`\\b(?:${words})\\s*(?:em|para|in|en|nel|:|-)?\\s*(${DATE_TOKEN})`);
const START_PHRASE = dated("inicio|ingresso|comeco|started|start|desde|since|inizio|debut|beginn");
const EXPECTED_PHRASE = dated(
  "previsao(?: de (?:conclusao|termino|formatura))?|(?:conclusao|formatura|finalizacion|conclusione) prevista|termino previsto|previsto|" +
    "expected(?: graduation| completion)?|graduation expected|fin prevue|voraussichtlicher abschluss",
);
const DONE_PHRASE = dated("concluid[oa]|conclusao|formad[oa]|termino|graduated|completed|finished|finalizad[oa]|conseguit[oa]|obtenue?|abgeschlossen");
const IN_PROGRESS_RE = /\b(cursando|em curso|em andamento|in progress|currently enrolled|currently|en curso|in corso|attualmente iscritt[oa]|en cours|laufend|derzeit eingeschrieben)\b/;

function isEduPhrase(part: string): boolean {
  const f = fold(part);
  return IN_PROGRESS_RE.test(f) || START_PHRASE.test(f) || EXPECTED_PHRASE.test(f) || DONE_PHRASE.test(f) || /^(conclu\w*|completo|completed)$/.test(f);
}

/** "Instituição, Cidade/UF" → nome + local. */
function splitPlace(p: string): { name: string; city: string; state: string } {
  for (let idx = p.indexOf(", "); idx > 0; idx = p.indexOf(", ", idx + 2)) {
    const loc = cityOf(p.slice(idx + 2));
    if (loc) return { name: p.slice(0, idx).trim(), ...loc };
  }
  const dash = p.split(/\s+[—–-]\s+/);
  if (dash.length > 1) {
    const loc = locationOf(dash[dash.length - 1]!);
    if (loc) return { name: dash.slice(0, -1).join(" — ").trim(), ...loc };
  }
  return { name: p.trim(), city: "", state: "" };
}

/** "Curso — Instituição", "Curso, Instituição" ou "Curso. Instituição". */
function splitSchool(text: string): [string, string] {
  const pair = splitPair(text);
  if (pair[1]) return pair;
  const sentences = text.match(/^(.{4,}?)\.\s+(.{3,})$/);
  if (sentences && (INSTITUTION_RE.test(fold(sentences[2]!)) || /^\p{Lu}{3,}\b/u.test(sentences[2]!))) return [sentences[1]!, sentences[2]!];
  const parts = text.split(/,\s+/);
  const at = parts.findIndex((p) => INSTITUTION_RE.test(fold(p)));
  if (at < 0 || parts.length < 2) return pair;
  // O que vem depois da instituição é dela (campus, cidade); o curso é o resto.
  return at === 0 ? [parts.slice(1).join(", "), parts[0]!] : [parts.slice(0, at).join(", "), parts.slice(at).join(", ")];
}

/** O "curso" é só o nível de ensino: "Ensino médio completo". */
const LEVEL_ONLY = /^(?:ensino (?:medio|fundamental|superior)|superior|[12][ºo°]? grau|(?:primeiro|segundo) grau|high school)(?: (?:completo|incompleto|regular|cursando))?$/;

/** "Período atual: 5º semestre": a linha inteira é um dado que tem campo próprio. */
const TERM_LINE = /^(?:periodo|semestre|ano|serie)(?: atual)?\s*:\s*\d{1,2}\s*[ºo°ª]?\s*(?:ano|semestre|periodo|serie)?$/;

function educationFrom(e: Entry): EducationDraft {
  const header = [...e.header];
  const description = [...e.description];
  // Metadados logo abaixo do título ("Instituição, Cidade/UF · Cursando atualmente · início em 2024").
  if (header.length === 1 && description.length && META_SPLIT.test(description[0]!) && description[0]!.length <= 240) header.push(description.shift()!);
  const all = [...header, ...e.details, ...e.description, ...e.bullets].join(" · ");
  let statusHint: EducationDraft["status"] | null = null;
  // "Universidade X — Cursando": a situação do curso não faz parte do nome de nada.
  const dropStatus = (text: string): string =>
    text.replace(EDU_STATUS_SUFFIX, (_m, st: string) => {
      const f = fold(st);
      if (/conclu|complet|graduat/.test(f)) statusHint ??= "COMPLETED";
      else if (/tranc|interromp/.test(f)) statusHint = "INTERRUPTED";
      else if (!/inicio|termino/.test(f)) statusHint = "IN_PROGRESS";
      return "";
    });
  header.forEach((h, i) => {
    if (i === 0 || !META_SPLIT.test(h)) header[i] = dropStatus(dropStatus(h)).trim();
  });

  let institution = "";
  let course = "";
  let city = "";
  let state = "";
  const metaIdx = header.findIndex((h, i) => i > 0 && META_SPLIT.test(h));
  if (e.labeled) {
    course = header[0] ?? "";
    ({ name: institution, city, state } = splitPlace(header[1] ?? ""));
  } else if (metaIdx > 0) {
    for (const part of header[metaIdx]!.split(META_SPLIT)) {
      const piece = part.trim();
      if (!piece || isEduPhrase(piece)) continue;
      const place = cityOf(piece);
      if (place && !city) ({ city, state } = place);
      else if (!place && !institution) ({ name: institution, city, state } = splitPlace(piece));
    }
    header.splice(metaIdx, 1);
    course = header[0] ?? "";
  } else {
    const [a, b] = header.length >= 2 ? [header[0]!, header[1]!] : splitSchool(header[0] ?? "");
    if (b) {
      if (INSTITUTION_RE.test(fold(a)) && !INSTITUTION_RE.test(fold(b))) [institution, course] = [a, b];
      else [course, institution] = [a, b];
    } else if (INSTITUTION_RE.test(fold(a))) institution = a;
    else course = a;
    ({ name: institution, city, state } = institution ? splitPlace(institution) : { name: "", city: "", state: "" });
  }
  const place = e.details.map(locationOf).find(Boolean);
  if (!city && place) ({ city, state } = place);

  const written = fold(e.raw.join(" · "));
  const named = educationLevel(`${course} ${institution} ${all}`);
  const guessedLevel = named === "OUTRO" && Boolean(course) && /\b(universidade|faculdade|centro universitario|university|universidad|universita|universite)\b/.test(fold(institution));
  const level = guessedLevel ? "GRADUACAO" : named;
  let degree = "";
  const dm = course.match(DEGREE_RE);
  if (dm) {
    degree = dm[1]!;
    // "Bacharelado em Direito, Direito": o LinkedIn escreve o título e, depois, a área.
    course = dm[2]!.trim().replace(/^(.{3,}?),\s+\1$/i, "$1");
  }

  const p = e.period;
  let start = p?.start ?? null;
  let end = p?.current ? null : (p?.end ?? null);
  let expected = Boolean(p?.expected);
  // A data já saiu dos títulos: as frases com ela ("início em 2023") são procuradas no texto original.
  const sm = written.match(START_PHRASE);
  if (sm && !start) start = parseDateToken(sm[1]!);
  // Uma data só costuma ser a da conclusão, a não ser que o texto diga que é a do começo.
  if (start && !end && !p?.current && !sm && (statusHint !== "IN_PROGRESS" || expected || isFuture(start))) [start, end] = [null, start];
  const em = written.match(EXPECTED_PHRASE);
  if (em) {
    const d = parseDateToken(em[1]!);
    if (d && !end) {
      end = d;
      expected = true;
    }
  } else {
    const dn = written.match(DONE_PHRASE);
    if (dn && !end) end = parseDateToken(dn[1]!);
  }
  let status: EducationDraft["status"] = "COMPLETED";
  if (has(all, /\b(trancad\w*|interrompid\w*|incomplet\w*|unfinished|interrupted|abandonad\w*)\b/)) status = "INTERRUPTED";
  else if (statusHint === "IN_PROGRESS" || p?.current || expected || isFuture(end) || IN_PROGRESS_RE.test(fold(all))) status = "IN_PROGRESS";
  const guessedStatus = status === "COMPLETED" && !start && !end && statusHint !== "COMPLETED" && !has(all, /\b(conclu\w*|complet[oa]|completed|graduated|formad[oa]|graduad[oa])\b/);
  const periodMatch = all.match(/(\d{1,2})\s*[ºo°ª]?\s*(ano|semestre|periodo|período|year|semester|anno|annee|année|semester)/i);
  const approx = Boolean((start && start.month === null) || (end && end.month === null));
  return {
    level,
    status,
    institution,
    degree,
    course: LEVEL_ONLY.test(fold(course)) ? "" : course,
    currentPeriod: periodMatch ? periodMatch[0] : "",
    city,
    state,
    startDate: toMonthValue(start),
    endDate: toMonthValue(end),
    description: description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: approx,
    guessedLevel,
    guessedStatus,
    source: [...e.raw, ...linksText(e.links)].join("\n"),
  };
}

const LIVE_RE = /\s*\((?:em produ[çc][ãa]o|no ar|online|publicado|live|in production|deployed|en producci[óo]n|in produzione|en production)\)\s*/i;

function projectFrom(e: Entry): ProjectDraft {
  const header = [...e.header];
  const description = [...e.description];
  let technologies = e.technologies;
  const techIdx = header.findIndex((h, i) => i > 0 && techIn(h));
  if (techIdx > 0) technologies = [...techIn(header.splice(techIdx, 1)[0]!)!, ...technologies];
  let name = header[0] ?? "";
  const second = header[1] ?? "";
  let role = "";
  if (second && (isRole(second) || e.isMeta) && second.length <= 120) role = second;
  else if (second && !findUrls(second).length) description.unshift(second);
  if (!second) {
    const [a, b] = splitPair(name);
    if (b && isRole(b) && b.split(/\s+/).length <= 6) {
      name = a;
      role = b;
    }
  }
  const described = second || role ? null : splitDescribed(name);
  if (described) {
    name = described[0];
    description.unshift(upperFirst(described[1]));
  }
  const isLive = header.some((h) => LIVE_RE.test(h));
  name = name.replace(LIVE_RE, " ").replace(URL_RE, "").replace(/\s{2,}/g, " ").replace(/[\s:|·–—-]+$/, "").trim() || name;
  const urls = [...e.urls, ...findUrls(header.join(" "))];
  const { site, repo } = pickLinks(e.links, urls);
  const all = [name, second, ...description, ...e.bullets].join(" ");
  let kind: ProjectDraft["kind"] = "PERSONAL";
  if (has(all, /\b(cliente real|para (?:o |um )?cliente|entregue (?:ao|para o?) cliente|client work|for a client|freela\w*|freelanc\w*|contratad\w*)\b/)) kind = "PROFESSIONAL";
  if (has(all, /\b(tcc|academico|academic|universidade|faculdade|university|escola|school|trabalho de conclusao)\b/)) kind = "ACADEMIC";
  if (has(all, /\b(open source|open-source|codigo aberto)\b/)) kind = "OPEN_SOURCE";
  if (has(all, /\b(hackathon|competicao|olimpiada|competition|torneio|maratona)\b/)) kind = "COMPETITION";
  if (has(all, /\b(voluntari\w*|volunteer\w*)\b/)) kind = "VOLUNTEER";
  const p = e.period;
  return {
    kind,
    name,
    role,
    url: site,
    repositoryUrl: repo,
    isLive,
    technologies: uniqueNames(technologies),
    startDate: toMonthValue(p?.start ?? null),
    endDate: p?.current ? "" : toMonthValue(p?.end ?? null),
    isOngoing: Boolean(p?.current),
    description: description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: isApproximate(p),
    source: [...e.raw, ...linksText(e.links)].join("\n"),
  };
}

const HOURS_RE = /\(?\b(\d{1,4})\s*(?:h\b|hrs?\b|horas\b|hours\b|ore\b|heures\b|stunden\b|std\.?)\)?/i;

const KNOWN_ISSUERS = [
  "Amazon Web Services", "AWS Educate", "AWS Skill Builder", "AWS", "Google Cloud", "Google", "Microsoft Learn", "Microsoft", "Cisco Networking Academy",
  "Cisco", "Oracle Next Education", "Oracle", "IBM", "Meta", "Coursera", "Udemy", "Alura", "Rocketseat", "DIO", "Fundação Bradesco", "SENAI", "SENAC",
  "SEBRAE", "Santander", "Cambridge", "ETS", "TOEFL", "IELTS", "EF SET", "Duolingo", "FIAP", "Harvard", "Stanford", "freeCodeCamp", "HackerRank",
  "Kaggle", "Linux Foundation", "CompTIA", "PMI", "Scrum.org", "Salesforce", "Adobe", "HubSpot", "Escola Virtual Gov", "ENAP", "FGV", "Insper",
  "Data Science Academy", "Cubos Academy", "Trybe", "Origamid", "Fundação Estudar",
].map((name) => ({ name, key: ` ${fold(name)} ` }));

/** Emissor deduzido do nome ("EF SET English Certificate" → "EF SET"), só quando o arquivo não o separa. */
function issuerFromName(name: string): string {
  const f = ` ${fold(name)} `;
  const hit = [...KNOWN_ISSUERS].sort((a, b) => b.key.length - a.key.length).find((i) => f.includes(i.key));
  if (hit) return hit.name;
  const lead = name.match(/^((?:[A-Z][A-Z0-9&.]{1,9}\s+){0,2}[A-Z][A-Z0-9&.]{1,9})\s+\p{Lu}\p{Ll}/u);
  return lead ? lead[1]! : "";
}

/** Trecho que conta o que foi feito ou o resultado (nível, nota, colocação), e não o emissor. */
function looksLikeDetail(s: string): boolean {
  const f = fold(s);
  return (
    /\b[abc][12]\b/.test(f) ||
    /\d+\s*\/\s*\d+|\d+\s*%/.test(f) ||
    /\b(nota|score|pontua\w*|proficien\w*|aprovad\w*|nivel|level|grade|medalha|medal|lugar|place|colocad\w*|finalista|finalist)\b/.test(f) ||
    /^\p{Ll}/u.test(s.trim()) ||
    isSentence(s)
  );
}

/** "Universidade Exemplo, 3º lugar entre 40 equipes": quem emitiu e, depois, o resultado. */
function splitIssuer(text: string): string[] {
  const [, issuer = "", detail = ""] = text.match(/^([^,]{2,60}),\s+(.+)$/) ?? [];
  return issuer && isName(issuer) && !looksLikeDetail(issuer) && looksLikeDetail(detail) ? [issuer, detail] : [text];
}

function certificationFrom(text: string, section: SectionKey, links: LinkRef[] = []): CertificationDraft {
  const hours = text.match(HOURS_RE);
  const period = findPeriod(text);
  let rest = stripPeriod(text, period);
  if (hours) rest = rest.replace(hours[0], " ");
  const urls = findUrls(rest);
  for (const u of urls) rest = rest.replace(u, " ");
  rest = rest.replace(/\(\s*\)/g, " ").replace(/\s{2,}/g, " ").replace(/[\s,;:.–—|-]+$/g, "").trim();
  const parts = rest
    .split(/\s+(?:—|–|-|\||·|pela|pelo|by|from|por|emitido por|issued by|de la|von|par)\s+/i)
    .map((x) => x.replace(/^[,;:·|\s]+|[,;:·|\s]+$/g, "").trim())
    .filter(Boolean);
  const name = (parts[0] ?? rest).replace(/[,;:]$/, "").trim();
  const others = parts.slice(1).flatMap(splitIssuer);
  let issuer = others.filter((x) => !looksLikeDetail(x)).join(" — ");
  const description = others
    .filter(looksLikeDetail)
    .join(" — ")
    .replace(/[.\s]+$/, "");
  if (!issuer) issuer = issuerFromName(name);
  const kind: CertificationDraft["kind"] =
    section === "awards" ? (has(text, /\b(hackathon|olimpiada|competition|competicao|torneio|maratona|campeonato)\b/) ? "COMPETITION" : "AWARD") : section === "courses" ? "COURSE" : "CERTIFICATION";
  const date = period?.end ?? period?.start ?? null;
  const credential = links.find((l) => linkKind(l) === "credential")?.url ?? (links.length === 1 ? links[0]!.url : "");
  return {
    kind,
    name,
    issuer,
    issueDate: toMonthValue(date),
    workloadHours: hours ? Number(hours[1]) : null,
    credentialUrl: credential || urls[0] || "",
    description,
    approximateDates: Boolean(date && date.month === null),
    source: [text, ...linksText(links)].join("\n"),
  };
}

interface CourseLines {
  head: Line;
  period: ParsedPeriod | null;
  below: Line[];
}

/** Só as horas ou o endereço do certificado: "40 h · escola.example.com/c/1". */
function isCourseExtra(text: string): boolean {
  const rest = findUrls(text).reduce((t, u) => t.replace(u, " "), text).replace(HOURS_RE, " ");
  return rest !== text && !/[\p{L}\p{N}]/u.test(rest);
}

/** 2: uma escola ou um emissor conhecido. 1: outra organização, ou um curso com nome parecido ("Confeitaria Artesanal"). */
function issuerRank(text: string): number {
  if (isCourseExtra(text)) return 0;
  const name = fold(text).trim();
  if (KNOWN_ISSUERS.some((i) => i.key.trim() === name) || INSTITUTION_RE.test(name) || /^(?:fundacao|atelie|hospital|academia|organizacao (?:das nacoes|mundial|internacional|pan))\b/.test(name)) return 2;
  return isOrganization(text) ? 1 : 0;
}

const isIssuer = (text: string): boolean => issuerRank(text) > 0;

/** "React Avançado⇥ago. 2023" com "Alura" na linha de baixo: junta os dois, quando a lista toda é assim. */
function joinIssuers(lines: Line[]): Line[] {
  const isBlock = lines.some((l, i) => isCourseExtra(l.text) || (i > 0 && isIssuer(l.text)));
  const groups = isBlock ? courseBlocks(lines) : datedCourses(lines);
  return (
    groups?.map(({ head, period, below }) => ({
      text: [stripPeriod(head.text, period), ...below.map((l) => l.text), period?.raw].filter(Boolean).join(" — "),
      bullet: false,
      links: [head, ...below].flatMap((l) => l.links ?? []),
    })) ?? lines
  );
}

/** Cada data começa um curso, com o emissor embaixo. */
function datedCourses(lines: Line[]): CourseLines[] | null {
  const groups: CourseLines[] = [];
  for (const l of lines) {
    const period = l.bullet ? null : findPeriod(l.text);
    const last = groups.at(-1);
    if (period) groups.push({ head: l, period, below: [] });
    else if (last && !l.bullet && l.text.length <= 80) last.below.push(l);
    else return null;
  }
  // Um ou outro pode não ter emissor, se os que têm são conhecidos.
  const issuers = groups.flatMap(({ below }) => below.slice(0, 1));
  const isPaired =
    issuers.length > 0 && groups.every(({ below }) => below.length <= 2) && issuers.every((l) => isName(l.text)) && (issuers.length === groups.length || issuers.every((l) => isIssuer(l.text)));
  if (!isPaired || (groups.length === 1 && !isOrganization(groups[0]!.below[0]!.text) && !issuerFromName(groups[0]!.below[0]!.text))) return null;
  return groups;
}

/** Pelo nome já se vê que é um curso: o que se aprende a fazer, o nível, ou o emissor junto ("Atendimento ao Cliente", "Espanhol Básico"). */
const isCourseName = (text: string): boolean =>
  isActivity(text) || /^curso (?:de|em)\b|\b(?:basic[oa]|intermediari[oa]|avancad[oa]|complet[oa]|certified)\b/.test(fold(text)) || (issuerFromName(text) !== "" && wordCount(text) > 2);

/** Com as horas, o endereço ou um emissor conhecido em linha própria, cada curso é um bloco: nome, emissor (se houver) e o resto. */
function courseBlocks(lines: Line[]): CourseLines[] | null {
  if (lines.some((l) => l.bullet)) return null;
  const groups: CourseLines[] = [];
  lines.forEach((l, i) => {
    const last = groups.at(-1);
    const period = findPeriod(l.text);
    const isExtra = isCourseExtra(l.text);
    // O emissor vem logo embaixo do nome; se o seguinte é que é um emissor, ou se este tem nome de curso, é outro que começa.
    const [rank, below] = [issuerRank(l.text), issuerRank(lines[i + 1]?.text ?? "")];
    const isCourse = rank < below || (rank === 0 && isCourseName(l.text));
    const isSecond = last?.below.length === 0 && !period && l.text.length <= 80 && isName(l.text) && !isCourse;
    if (last && (isExtra || isSecond || (last.below.length > 0 && !period && looksLikeDetail(l.text)))) last.below.push(l);
    else groups.push({ head: l, period, below: [] });
  });
  return groups;
}

/** Curso, e não competência: diz que é, quando foi, quanto durou ou onde. */
const COURSE_CLUE = /\d|\b(?:cursos?|treinamento|capacitacao|certifica\w*|workshop|oficina|palestra|seminario|congresso|formacao|senai|senac|sebrae)\b|\s[–—-]\s/;

/** "Informática básica, Excel avançado": um item por curso. Com data, horas ou emissor, é um curso só. */
function splitCourses(l: Line): Line[] {
  const names = l.text.replace(/\.$/, "").split(/\s*[,;]\s*|\s+e\s+(?=[^,;]+$)/).filter(Boolean);
  const isList = /[,;]/.test(l.text) && names.every((n) => n.length >= 3 && !/\d/.test(n) && !isOrganization(n) && !KNOWN_ISSUERS.some((i) => i.key.trim() === fold(n)));
  return isList ? names.map((n) => ({ ...l, text: upperFirst(n) })) : [l];
}

/** "Emissor: curso A; curso B; curso C." vira um item por curso. */
function certificationsFrom(text: string, section: SectionKey, links: LinkRef[]): CertificationDraft[] {
  const group = text.match(/^([^:;]{2,50}):\s+(.+)$/);
  if (group) {
    const items = group[2]!
      .replace(/\.\s*$/, "")
      .split(/\s*;\s*|\s+·\s+|\s+\|\s+/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (items.length >= 2) {
      const issuer = group[1]!.trim();
      return items.map((it, i) => {
        // O link vem com o nome do curso, ou são tantos quanto os cursos, na mesma ordem.
        const own = links.filter((l) => l.about && fold(it).startsWith(fold(l.about)));
        const c = certificationFrom(it, section, own.length ? own : links.length === items.length && links[i] ? [links[i]] : []);
        return { ...c, issuer: c.issuer && c.issuer !== issuerFromName(c.name) ? c.issuer : issuer, source: text };
      });
    }
  }
  return [certificationFrom(text, section, links)];
}

// ───────────────────────── Competências e idiomas ─────────────────────────

const KNOWN_TECH =
  /^(javascript|typescript|python|java|c|c\+\+|c#|go|rust|php|ruby|kotlin|swift|dart|r|sql|html|css|html e css|html\/css|react|react native|next\.?js|node\.?js|angular|vue(\.js)?|django|flask|spring|laravel|flutter|docker|kubernetes|aws|azure|gcp|linux|mongodb|postgresql|mysql|firebase|tailwind|bootstrap|sass|graphql|rest|api rest|scratch|arduino|unity|blender)$/;
const KNOWN_TOOLS =
  /^(excel|word|powerpoint|outlook|access|pacote office|office|microsoft office|libreoffice|google workspace|google sheets|google docs|planilhas|git|github|gitlab|figma|photoshop|illustrator|indesign|corel ?draw|pacote adobe|adobe creative cloud|canva|jira|trello|notion|asana|miro|slack|microsoft teams|power bi|tableau|vs code|visual studio code|autocad|revit|sketchup|solidworks|qgis|arcgis|spss|matlab|ms project|sap|totvs|protheus|totvs protheus|salesforce|hubspot|rd station|google analytics|google ads|meta ads|shopify|zendesk|wordpress|premiere|after effects|davinci resolve|capcut|lightroom)$/;
const KNOWN_SOFT =
  /^(comunicacao|trabalho em equipe|lideranca|proatividade|organizacao|criatividade|resiliencia|empatia|responsabilidade|pontualidade|adaptabilidade|resolucao de problemas|pensamento critico|gestao do tempo|teamwork|communication|leadership|problem solving|critical thinking|time management|adaptability|creativity|trabajo en equipo|comunicacion|liderazgo|lavoro di squadra|comunicazione|travail en equipe|teamfahigkeit|kommunikationsfahigkeit)$/;

const isKnownTech = (text: string): boolean => KNOWN_TECH.test(fold(text).trim()) || KNOWN_TOOLS.test(fold(text).trim());

function skillCategory(name: string, group: string): SkillDraft["category"] {
  const n = fold(name).trim();
  const g = fold(group);
  if (KNOWN_SOFT.test(n) || /soft|comportament|interpessoa|pessoa|socio|personal|soziale|trasversal|transvers/.test(g)) return "SOFT";
  if (KNOWN_TOOLS.test(n) || /ferrament|tools|herramient|strument|outils|werkzeug|software/.test(g)) return "TOOL";
  if (KNOWN_TECH.test(n) || /tecnolog|technolog|linguage|programa|framework|lenguaje|linguaggi|langage|programmier/.test(g)) return "TECHNOLOGY";
  return "TECHNICAL";
}

const LEARNING_GROUP = /aprendendo|em desenvolvimento|estudando|em estudo|learning|currently learning|aprendiendo|en aprendizaje|in apprendimento|en apprentissage|cours d.apprentissage|lerne|in ausbildung|im aufbau/;

/** A nota no fim do nome: "Photoshop 80%", "Excel (4/5)". */
const RATING = /\s*[-–—:(]?\s*(?:\d{1,3}\s*%|\d{1,2}\s*\/\s*(?:5|10))\s*\)?$/;

function parseSkills(lines: Line[]): SkillDraft[] {
  const out: SkillDraft[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    let group = "";
    let rest = l.text;
    const colon = l.text.indexOf(":");
    if (colon > 0 && colon <= 40) {
      group = l.text.slice(0, colon).trim();
      rest = l.text.slice(colon + 1);
    }
    const learning = LEARNING_GROUP.test(fold(group)) || /\((?:aprendendo|em estudo|learning|basico em estudo)\)/i.test(rest);
    for (const piece of rest.split(/[,;|•·]|\s{2,}|\s\/\s/)) {
      const name = piece.replace(/\((?:aprendendo|em estudo|learning)\)/i, "").replace(RATING, "").replace(/^[\s-–—]+|[\s.]+$/g, "").trim();
      if (name.length < 1 || name.length > 60) continue;
      if (name.split(/\s+/).length > 6) continue;
      const key = fold(name);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, category: skillCategory(name, group), status: learning ? "LEARNING" : "PRACTICED", group });
    }
  }
  return out.slice(0, 80);
}

const LANGUAGE_LOOKUP: [string, string][] = (() => {
  const map = new Map<string, string>();
  for (const rows of Object.values(LANGUAGE_NAMES)) {
    for (const [code, name] of rows) {
      const c = code === "pt-BR" ? "pt" : code;
      map.set(fold(name), c);
      // "Português (Brasil)" → "portugues"
      map.set(fold(name).replace(/\s*\(.*\)$/, ""), c);
    }
  }
  const extra: Record<string, string> = {
    ingles: "en", english: "en", espanhol: "es", spanish: "es", castelhano: "es", italiano: "it", italian: "it",
    frances: "fr", french: "fr", alemao: "de", german: "de", portugues: "pt", portuguese: "pt", japones: "ja",
    mandarim: "zh", mandarin: "zh", chines: "zh", chinese: "zh", coreano: "ko", arabe: "ar", russo: "ru",
    "lingua brasileira de sinais": "libras", libras: "libras", holandes: "nl", sueco: "sv",
  };
  for (const [k, v] of Object.entries(extra)) map.set(k, v);
  return [...map.entries()].sort((a, b) => b[0].length - a[0].length);
})();

const LEVEL_WORDS: [RegExp, LanguageDraft["level"]][] = [
  // Os níveis do LinkedIn. "Fluente ou nativo" não diz qual dos dois.
  [/\b(native or bilingual|fluente ou nativ[oa])\b/, "C2"],
  [/\bfull professional\b/, "C1"],
  [/\bprofessional working\b/, "B2"],
  [/\blimited working\b/, "B1"],
  [/\b(nativ[oa]|lingua materna|materna|native|mother tongue|lengua materna|madrelingua|lingua madre|langue maternelle|muttersprach\w*)\b/, "NATIVE"],
  [/\b(bilingue|bilingual|proficiente|proficient)\b/, "C2"],
  [/\b(intermediario avancado|upper intermediate|upper-intermediate|intermedio alto|intermedio avanzato)\b/, "B2"],
  [/\b(fluente|fluent|fluido|fluida|courant|fliessend|fließend|avancad[oa]|advanced|avanzad[oa]|avanzat[oa]|avance|fortgeschritten\w*|verhandlungssicher|excelente|excellent|ottimo)\b/, "C1"],
  [/\b(intermediari[oa]|intermediate|intermedi[oa]|intermediaire|mittelstufe|gute kenntnisse|conversacao|conversational|bom|good|buono)\b/, "B1"],
  [/\b(iniciante|beginner|principiante|debutant|anfanger)\b/, "A1"],
  [/\b(basico|basica|basic|elementar|elementary|base|elementare|notions|grundkenntnisse|grundlagen)\b/, "A2"],
];

/** O nível escrito no trecho: "B2", "avançado", "nativo". */
function levelIn(chunk: string, language: string): Pick<LanguageDraft, "level" | "levelSource"> {
  const cefr = chunk.match(/\b([ABC][12])\b/);
  if (cefr) return { level: cefr[1] as LanguageDraft["level"], levelSource: "explicit" };
  const f = fold(chunk);
  const level = LEVEL_WORDS.find(([re]) => re.test(f))?.[1];
  if (!level) return { level: "", levelSource: "missing" };
  // Em português, "fluente ou nativo" quer dizer nativo; nos outros idiomas, não se sabe.
  return { level: level === "C2" && language === "pt" ? "NATIVE" : level, levelSource: level === "NATIVE" ? "explicit" : "estimated" };
}

/** `rest` são as linhas em que não há idioma nem nível. */
function parseLanguages(lines: Line[]): { languages: LanguageDraft[]; rest: string[] } {
  const languages: LanguageDraft[] = [];
  const rest: string[] = [];
  for (const l of lines) {
    let isRead = false;
    for (const chunk of l.text.split(/\s*[;|•·,]\s*|\s{2,}|\s+(?:e|and|y|et|und)\s+/)) {
      const f = fold(chunk).trim();
      if (!f) continue;
      const code = LANGUAGE_LOOKUP.find(([name]) => f.startsWith(name) || new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(f))?.[1];
      const last = languages.at(-1);
      // O nível pode vir depois: "Inglês" e, embaixo, "Intermediário".
      const late = !code && last?.levelSource === "missing" ? levelIn(chunk, last.language) : null;
      if (code && !languages.some((d) => d.language === code)) languages.push({ language: code, ...levelIn(chunk, code), source: chunk.trim() });
      else if (last && late?.level) Object.assign(last, late, { source: `${last.source} ${chunk.trim()}` });
      isRead ||= Boolean(code || late?.level);
    }
    if (!isRead) rest.push(l.text);
  }
  return { languages, rest };
}

const LANG_LABEL_RE = /^(?:idiomas?|l[íi]nguas?|languages?|idiomi|lingue|langues|sprachen|sprachkenntnisse)\s*:\s*/i;
const LEVEL_HINT = /\b([abc][12]|nativ\w*|fluente|fluent|avancad\w*|advanced|intermediari\w*|intermediate|basic\w*|beginner|iniciante|proficien\w*)\b/;

/** Linha de idiomas dentro de outra seção ("Idiomas: Português (nativo), Inglês (C2)."). */
function languageLine(l: Line, also: SectionKey[]): string | null {
  const m = l.text.match(LANG_LABEL_RE);
  if (m) return l.text.slice(m[0].length);
  if (!also.includes("languages")) return null;
  const f = fold(l.text).trim();
  const starts = LANGUAGE_LOOKUP.some(([name]) => f === name || new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[\\s(:–—-]|$)`).test(f));
  return starts && LEVEL_HINT.test(f) ? l.text : null;
}

// ───────────────────────── Orquestração ─────────────────────────

/**
 * Currículo do Word com barra lateral: o texto começa por ela ("Contato", "Idiomas"…), e o nome só aparece
 * no fim de uma dessas seções, logo antes do título seguinte. Só vale com o cargo ou a cidade embaixo.
 */
function takeBuriedName(sections: Section[]): Line[] {
  const aside = sections.slice(0, -1).filter((s) => !["experience", "volunteering", "education", "projects"].includes(s.key) && !/referenc/.test(s.title));
  for (const { lines } of aside) {
    const at = lines.findIndex((l, i) => {
      const below = lines.slice(i + 1);
      return !l.bullet && isFullName(l.text) && below.length >= 1 && below.length <= 3 && below.every((b) => isRole(b.text) || isPlace(b.text) || isContact(b.text));
    });
    if (at >= 0) return lines.splice(at);
  }
  return [];
}

export function parseResumeText(raw: string): ParsedResume {
  const text = raw.slice(0, 60_000);
  const lines = toLines(text).slice(0, 2_000);
  const warnings: string[] = [];

  // 1. Seções
  const { top: header, sections } = splitSections(lines);
  const sectionsFound = [...new Set(sections.flatMap((s) => [s.key, ...s.also]))];
  if (!sections.length) warnings.push("Não achamos títulos como Experiência ou Formação neste arquivo. É por eles que o Farol separa as informações.");

  // 2. Cabeçalho e contatos
  const unclassified: string[] = [];
  const personal: PersonalDraft = {
    fullName: "", contactEmail: "", phone: "", linkedinUrl: "", githubUrl: "", websiteUrl: "", city: "", state: "", headline: "", summary: "",
  };
  const fullText = lines.map((l) => l.text).join("\n");
  personal.contactEmail = fullText.match(EMAIL_RE)?.[0]?.toLowerCase() ?? "";
  for (const l of lines) {
    if (personal.phone) break;
    if (findPeriod(l.text)?.end) continue;
    personal.phone = phoneIn(l.text) ?? "";
  }
  if (!header.length) header.push(...takeBuriedName(sections));
  const details = sections.filter((s) => s.key === "personal").flatMap((s) => s.lines);
  const about = [...header, ...details];
  // Endereço cortado no fim da linha: o link do arquivo tem ele inteiro.
  const whole = (u: string) => (about.flatMap((l) => l.links ?? []).find((l) => comparableUrl(l.url).startsWith(comparableUrl(u)))?.url ?? u).replace(/[?#].*$/, "");
  for (const u of findUrls(fullText)) {
    if (/linkedin\.com/i.test(u) && !personal.linkedinUrl) personal.linkedinUrl = whole(u);
    else if (/github\.com/i.test(u) && !personal.githubUrl) personal.githubUrl = whole(u);
  }
  personal.websiteUrl = findUrls(about.map((l) => l.text).join(" ")).find((u) => !/linkedin\.com|github\.com/i.test(u)) ?? "";
  // Links com rótulo ("LinkedIn", "Portfólio") em vez do endereço escrito.
  for (const link of about.flatMap((l) => l.links ?? [])) {
    const k = linkKind(link);
    if (k === "linkedin" && !personal.linkedinUrl) personal.linkedinUrl = link.url;
    else if (k === "github" && !personal.githubUrl) personal.githubUrl = link.url;
    else if (k === "email" && !personal.contactEmail) personal.contactEmail = link.url.replace(/^mailto:/i, "").split("?")[0]!.toLowerCase();
    else if ((k === "site" || k === "repository") && !personal.websiteUrl) personal.websiteUrl = link.url;
  }

  const { rest, ...person } = readPerson(header.map((l) => l.text), details.map((l) => l.text), sections.length > 0);
  Object.assign(personal, person, { headline: calmCase(person.headline, lines.map((l) => l.text)) });
  unclassified.push(...rest);

  // 3. Conteúdo das seções
  const result: ParsedResume = {
    detectedLanguage: detectLanguage(fullText),
    personal,
    experiences: [],
    education: [],
    projects: [],
    certifications: [],
    skills: [],
    languages: [],
    unclassified,
    sectionsFound,
    warnings,
    lineCount: lines.length,
  };

  for (const s of sections) {
    switch (s.key) {
      case "summary": {
        const flowed = reflow(s.lines);
        // "Objetivo" só com o cargo é o título profissional, e não um resumo.
        if (flowed.length === 1 && !result.personal.headline && isJobTitle(flowed[0]!.text)) {
          result.personal.headline = tidyJobTitle(flowed[0]!.text);
          break;
        }
        const paragraph = flowed.map((l) => (l.bullet ? `• ${l.text}` : l.text)).join("\n");
        result.personal.summary = [result.personal.summary, paragraph].filter(Boolean).join("\n").slice(0, 2500);
        break;
      }
      case "activities": {
        // Atividades em uma linha cada ("• Evento 2024 — descrição"): um item por linha.
        const flowed = reflow(s.lines);
        if (flowed.length && flowed.filter((l) => l.bullet).length >= flowed.length / 2) {
          for (const l of flowed) {
            const a = activityFrom(l);
            if (a) result.experiences.push(a);
            else unclassified.push(l.text);
          }
          break;
        }
        const { entries, preamble } = splitEntries(s.lines);
        unclassified.push(...preamble);
        for (const e of entries) {
          if (!e.header.length && !e.period) unclassified.push(...e.raw);
          else result.experiences.push(experienceFrom(e, s.key, s.qualifier));
        }
        break;
      }
      case "experience":
      case "volunteering": {
        const { entries, preamble } = splitEntries(s.lines);
        unclassified.push(...preamble);
        for (const e of entries) {
          if (!e.header.length && !e.period) {
            unclassified.push(...e.raw);
            continue;
          }
          result.experiences.push(experienceFrom(e, s.key, s.qualifier));
        }
        break;
      }
      case "education": {
        const { entries, preamble } = splitEntries(s.lines);
        unclassified.push(...preamble);
        for (const e of entries) {
          if (!e.header.length) {
            unclassified.push(...e.raw);
            continue;
          }
          result.education.push(educationFrom(e));
        }
        break;
      }
      case "projects": {
        // "Painel de Leitura – site para registrar livros": com um projeto por linha, é como se fossem marcadores.
        const isList = s.lines.every((l) => splitDescribed(l.text));
        const { entries, preamble } = splitEntries(isList ? s.lines.map((l) => ({ ...l, bullet: true, mark: "•" })) : s.lines, true);
        unclassified.push(...preamble);
        for (const e of entries) {
          if (!e.header.length) {
            unclassified.push(...e.raw);
            continue;
          }
          result.projects.push(projectFrom(e));
        }
        break;
      }
      case "certifications":
      case "courses":
      case "awards": {
        // Com "Idiomas: …" numa linha, as outras são cursos: "Libras Básico" é um deles.
        const hasLabel = s.lines.some((l) => LANG_LABEL_RE.test(l.text));
        const rows = reflow(s.lines).filter((l) => {
          const text = languageLine(l, hasLabel ? [] : s.also);
          const langs = text === null ? [] : parseLanguages([{ text, bullet: false }]).languages;
          result.languages.push(...langs);
          // "Pacote Office", em "Qualificações", é algo que a pessoa sabe, e não um curso.
          const skills = langs.length || !/\bqualificac/.test(s.title) || COURSE_CLUE.test(fold(l.text)) || l.text.length > 60 ? [] : parseSkills([l]);
          result.skills.push(...skills);
          return !langs.length && !skills.length;
        });
        for (const l of s.isShort ? rows.flatMap(splitCourses) : joinIssuers(rows)) {
          for (const c of certificationsFrom(l.text, s.key, l.links ?? [])) {
            if (c.name.length >= 3) result.certifications.push(c);
            else unclassified.push(l.text);
          }
        }
        break;
      }
      case "skills": {
        const skillLines: Line[] = [];
        for (const l of s.lines) {
          // "Idiomas: Inglês (C1)" dentro de competências vai para idiomas.
          const m = l.text.match(LANG_LABEL_RE);
          const langs = m ? parseLanguages([{ text: l.text.slice(m[0].length), bullet: false }]).languages : [];
          if (langs.length) result.languages.push(...langs);
          else skillLines.push(l);
        }
        result.skills.push(...parseSkills(skillLines));
        break;
      }
      case "languages": {
        const { languages, rest: others } = parseLanguages(s.lines);
        result.languages.push(...languages);
        unclassified.push(...others);
        break;
      }
      case "personal": // já lido com o cabeçalho
        break;
      case "ignored":
        unclassified.push(...s.lines.map((l) => l.text));
        break;
    }
  }

  // Idiomas repetidos (ex.: seção própria e linha "Idiomas:" em certificações)
  const seenLangs = new Set<string>();
  result.languages = result.languages.filter((l) => {
    if (seenLangs.has(l.language)) return false;
    seenLangs.add(l.language);
    return true;
  });

  // Deduplica competências entre grupos
  const seenSkills = new Set<string>();
  result.skills = result.skills.filter((sk) => {
    const k = fold(sk.name);
    if (seenSkills.has(k)) return false;
    seenSkills.add(k);
    return true;
  });

  if (lines.length > 0 && lines.length < 6) warnings.push("Este arquivo tem pouco texto. Partes que são imagem o Farol ainda não consegue ler.");
  return result;
}
