/** Do texto corrido às linhas e seções do currículo: marcadores, links, colunas lado a lado e títulos. */
import { isContact } from "./contacts";
import { findPeriod, fold } from "./dates";
import { cleanText, dropIcons, splitMark } from "./glyphs";
import { headingInfo, type HeadingInfo, type SectionKey } from "./headings";
import { isOrganization, isRole, isUpper, labelOf } from "./shape";

export interface LinkRef {
  /** Texto do link no arquivo ("Repositório", "Site", "Ver credencial" ou o próprio título). */
  label: string;
  url: string;
  /** O que vinha antes do rótulo, no mesmo trecho: em "Curso de SQL Ver credencial", o nome do curso. */
  about?: string;
}

export interface Line {
  text: string;
  bullet: boolean;
  /** O desenho do marcador: numa mesma lista, desenhos diferentes são níveis diferentes. */
  mark?: string;
  /** Era ela que tinha o marcador, e não as tarefas: aqui começa um emprego ou curso. */
  opens?: boolean;
  /** Um dos " · " dela era o espaço até a coluna da direita, e não um separador escrito pela pessoa. */
  tab?: boolean;
  links?: LinkRef[];
}

export interface Section extends HeadingInfo {
  title: string;
  lines: Line[];
  /** Coube numa linha só, com o título: "Cursos: Informática básica, Excel". */
  isShort?: boolean;
}

// ───────────────────────── Links ─────────────────────────

// Links vindos da extração: "Repositório <https://…>" (PDF: anotações; DOCX: hyperlinks).
const LINK_MARK_RE = /<((?:https?:\/\/|mailto:)[^\s<>"]{3,500})>/gi;
const LINK_WORDS =
  /^(?:site|website|web site|sitio web|sitio|sito|pagina|link|links|demo|live|live demo|deploy|online|ver online|ver site|acessar|app|repositorio|repo|repository|depot|codigo|codigo fonte|code|source|source code|github|gitlab|bitbucket|ver credencial|credencial|credential|view credential|show credential|vedi credenziale|voir le certificat|nachweis ansehen|ver certificado|certificado|certificate|verificar|verify|validar|portfolio|linkedin|lattes|behance|dribbble|e mail|email)$/;
/** Os rótulos de várias palavras são só rótulos, mesmo colados no nome: "Curso de SQL Ver credencial". */
const LINK_PHRASE = /^(.*\S)\s+((?:ver|view|show)\s+(?:credencial|credential|certificado|certificate)|vedi credenziale|voir le certificat|nachweis ansehen)$/i;
const LABEL_DELIM = /[·|\t•]|\.\s|\s[—–-]\s|:\s|;\s|,\s/g;

function tidySeparators(s: string): string {
  return s
    .replace(/[ ]{2,}/g, " ")
    .replace(/(?:\s*[·|]\s*){2,}/g, " · ")
    .replace(/\t\s*[·|]\s*/g, "\t")
    .replace(/\s*[·|]\s*\t/g, "\t")
    .replace(/^[\s·|]+|[\s·|]+$/g, "")
    .trim();
}

/** Um link que quebra de linha no PDF vem em pedaços, com o endereço em cada um: "Ver <url> credencial <url>". */
const SPLIT_LINK = /(\S+) <((?:https?:\/\/|mailto:)[^\s<>"]{3,500})>(?= ([^<>·|\t•.:;,–—]{1,80}) <\2>)/gi;
const isLabel = (text: string): boolean => LINK_WORDS.test(fold(text).replace(/[-_]/g, " ").replace(/\s+/g, " "));

/** Junta os pedaços. "Painel <url> Site <url>" são dois links: o nome e um rótulo. */
const joinSplitLinks = (text: string): string =>
  text.replace(SPLIT_LINK, (piece, word: string, _url, rest: string) => (isLabel(rest) && !/^(?:ver|view|show|vedi|le|nachweis)$/i.test(word) ? piece : word));

/** "Ver credencial. " → o texto e a pontuação do fim. */
function splitEnd(text: string): [string, string] {
  const [end = ""] = text.match(/(?<=\p{L})[.;,]?\s*$/u) ?? [];
  return [text.slice(0, text.length - end.length), end];
}

/** Separa os links do texto. Rótulos genéricos ("Site", "Repositório") saem do texto; títulos com link ficam. */
export function takeLinks(source: string): { text: string; links: LinkRef[] } {
  if (!source.includes("<")) return { text: source, links: [] };
  const text = joinSplitLinks(source);
  const links: LinkRef[] = [];
  let out = "";
  let last = 0;
  for (const m of text.matchAll(LINK_MARK_RE)) {
    // O ponto final pode estar entre o rótulo e o endereço.
    const [before, end] = splitEnd(text.slice(last, m.index));
    let cut = 0;
    for (const d of before.matchAll(LABEL_DELIM)) cut = d.index! + d[0].length;
    const whole = before.slice(cut).trim();
    const generic = isLabel(whole);
    const [, about, phrase] = generic ? [] : (whole.match(LINK_PHRASE) ?? []);
    links.push({ label: (phrase ?? whole).slice(0, 120), url: m[1]!, ...(about && { about }) });
    out += generic ? before.slice(0, cut) : about ? before.slice(0, cut) + about : before;
    out += end;
    last = m.index! + m[0].length;
  }
  out += text.slice(last);
  return { text: tidySeparators(out), links };
}

// ───────────────────────── Linhas ─────────────────────────

interface Row {
  mark: string;
  text: string;
}

/**
 * Duas colunas na mesma linha: "EXPERIÊNCIA⇥Vendedora" é um título com o conteúdo ao lado; numa tabela
 * de "Empresa⇥Mercado Bom Preço", a primeira coluna é o rótulo.
 */
function unfoldTabs(rows: Row[]): Row[] {
  const pairs = rows.map(({ text }) => text.match(/^([^\t]{3,60}?)\s*:?\s*\t\s*(.+)$/));
  const labelIn = (m: RegExpMatchArray | null) => (m ? labelOf(`${m[1]}:`)?.label : undefined);
  const isTable = pairs.some((m) => ["title", "organization", "period"].includes(labelIn(m) ?? ""));
  let section: SectionKey | null = null;
  return rows.flatMap((row, i) => {
    const pair = pairs[i] ?? null;
    const key = headingInfo({ text: pair ? pair[1]! : row.text })?.key ?? null;
    const isLabel = pair !== null && ((isTable && labelIn(pair) !== undefined) || (key !== null && key === section));
    if (key && !isLabel) section = key;
    if (!pair || (!key && !isLabel)) return [row];
    return isLabel ? [{ ...row, text: `${pair[1]}: ${pair[2]}` }] : [{ ...row, text: pair[1]! }, { mark: "", text: pair[2]! }];
  });
}

/** "Página 1 de 2", no alto ou no pé da folha. */
const PAGE_NUMBER = /^p(?:[áa]g(?:ina|\.)?|age)\s*\d{1,3}(?:\s*(?:de|of|\/)\s*\d{1,3})?$/i;

/** Linha maior que isto não é de currículo: é quebrada, para um arquivo malicioso não travar as buscas no texto. */
const LONG_ROW = /.{1,1500}(?:\s|$)|.{1500}/gu;

export function toLines(raw: string): Line[] {
  const out: Line[] = [];
  const rows = cleanText(raw)
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n\t]+/g, " ")
    .split("\n")
    .flatMap((l) => l.match(LONG_ROW) ?? [])
    .map((l): Row => {
      const [mark, text] = splitMark(l.trim());
      return { mark, text: dropIcons(text, mark).trim() };
    })
    // Sem nenhuma letra ou número, é só enfeite.
    .filter(({ text }) => /[\p{L}\p{N}]/u.test(text) && !PAGE_NUMBER.test(text));
  for (const { mark, text: row } of unfoldTabs(rows)) {
    const { text, links } = takeLinks(row);
    // Coluna alinhada à direita (tabulação) vira separador " · ".
    const flat = text.replace(/\s*\t+\s*/g, " · ").replace(/\s{2,}/g, " ").trim();
    if (!flat) {
      // Linha só com links ("Site · Repositório" isolados): pertencem à linha anterior.
      const prev = out[out.length - 1];
      if (prev && links.length) prev.links = [...(prev.links ?? []), ...links];
      continue;
    }
    out.push({ text: flat, bullet: mark !== "", ...(mark && { mark }), ...(text.includes("\t") && { tab: true }), links });
  }
  return out;
}

// ───────────────────────── Seções ─────────────────────────

/**
 * Títulos com marcador ("➢ EXPERIÊNCIA") perdem o marcador. Como "• Idiomas" também pode ser só um item de
 * lista, contam os que são iguais ao primeiro (mesmo desenho, maiúsculas), e só se eles são a maioria dos
 * títulos ou as únicas linhas com marcador em maiúsculas.
 */
function unmarkHeadings(lines: Line[]): Line[] {
  const titles = new Set(lines.filter((l) => headingInfo({ text: l.text })));
  const first = [...titles].find((l) => l.bullet);
  if (!first) return lines;
  const isLoud = isUpper(first.text);
  const marked = new Set([...titles].filter((l) => l.mark === first.mark && (!isLoud || isUpper(l.text))));
  const isMost = marked.size >= 2 && marked.size > [...titles].filter((l) => !l.bullet).length;
  const isOnlyLoud = isLoud && !lines.some((l) => l.bullet && !titles.has(l) && isUpper(l.text));
  return isMost || isOnlyLoud ? lines.map((l) => (marked.has(l) ? { ...l, bullet: false } : l)) : lines;
}

const isExperience = (key: SectionKey | undefined) => key === "experience" || key === "volunteering";

const ONE_LINERS = new Set<SectionKey>(["experience", "education", "courses", "certifications", "skills", "languages"]);

/** Dentro destas seções, "Ferramentas: …" e "Idiomas: …" são só o rótulo de uma linha. */
const LABELS_INSIDE: Partial<Record<SectionKey, SectionKey>> = {
  experience: "skills",
  volunteering: "skills",
  projects: "skills",
  activities: "skills",
  skills: "languages",
  courses: "languages",
  certifications: "languages",
  awards: "languages",
};

/** "Escolaridade: Ensino médio completo": uma seção inteira numa linha. `titled` são as que têm título próprio. */
function oneLiner(l: Line, around: SectionKey | undefined, titled: Set<SectionKey>): Section | null {
  const m = l.text.match(/^(\p{L}[\p{L} ]{3,40}?)\s*:\s+(\S.*)$/u);
  const info = m && headingInfo({ text: `${m[1]}:` });
  if (!m || !info || !ONE_LINERS.has(info.key) || titled.has(info.key) || (around && LABELS_INSIDE[around] === info.key)) return null;
  const text = m[2]!;
  // "Experiência: 5 anos em vendas" é um resumo, e não um emprego.
  if (info.key === "experience" && !findPeriod(text) && !isRole(text) && !isOrganization(text)) return null;
  return { ...info, title: fold(m[1]!), lines: [{ ...l, text }], isShort: true };
}

/** Separa as linhas por título. O que vem antes do primeiro é o topo do currículo. */
export function splitSections(all: Line[]): { top: Line[]; sections: Section[] } {
  const lines = unmarkHeadings(all);
  const titled = new Set(lines.flatMap((l) => headingInfo(l)?.key ?? []));
  const top: Line[] = [];
  const sections: Section[] = [];
  let current: Section | undefined;
  /** A última que coube numa linha. No topo, o que vem embaixo, sem rótulo nem contato, ainda é dela. */
  let short: Section | null = null;
  for (const l of lines) {
    const info = headingInfo(l);
    // "Atividades:" dentro de uma experiência é o rótulo da lista, e não outra seção.
    const isInner = info?.key === "activities" && isExperience(current?.key) && /:\s*$/.test(l.text) && !isUpper(l.text);
    if (info && !isInner) {
      current = { ...info, title: fold(l.text), lines: [] };
      short = null;
      sections.push(current);
      continue;
    }
    const found = oneLiner(l, current?.key, titled);
    if (found) {
      short = found;
      sections.push(found);
    } else if (short && (!current || current.key === "personal") && !/^[\p{L} ]{3,40}:/u.test(l.text) && !isContact(l.text)) short.lines.push(l);
    else {
      short = null;
      (current?.lines ?? top).push(l);
    }
  }
  return { top, sections };
}
