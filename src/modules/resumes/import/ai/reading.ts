/**
 * Do que a IA apontou ao rascunho dos itens. Os textos longos são copiados do arquivo pelo número da
 * linha; os campos curtos (cargo, empresa, tecnologias, datas) só valem se estiverem escritos nele. O
 * que a IA deixou de fora volta para a revisão, para nada se perder em silêncio.
 */
import { LANGUAGE_CODES } from "@/lib/languages";
import { datesIn, fold, isFuture, saysPresent, toMonthValue, type PartialDate } from "../dates";
import { headingInfo } from "../headings";
import type { Line, LinkRef } from "../lines";
import {
  educationLevel,
  linksText,
  pickLinks,
  uniqueNames,
  type CertificationDraft,
  type EducationDraft,
  type ExperienceDraft,
  type LanguageDraft,
  type ParsedResume,
  type ProjectDraft,
  type SkillDraft,
} from "../parse";
import { findUrls } from "../contacts";
import { cityOf, upperFirst } from "../shape";
import type { MaskedResume } from "./mask";
import type { ResumeReading } from "./request";

// ───────────────────────── Está escrito no arquivo? ─────────────────────────

const flat = (s: string) =>
  fold(s)
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();

/** O texto de um trecho do arquivo, preparado para procurar nele. */
class Written {
  private readonly text: string;
  private readonly words: Set<string>;
  private readonly glued: string;
  constructor(raw: string) {
    this.text = ` ${flat(raw)} `;
    this.words = new Set(this.text.split(" "));
    this.glued = this.text.replaceAll(" ", "");
  }
  /** A expressão aparece, inteira ou com as mesmas palavras em outra ordem ("Direito (Bacharelado)"). */
  has(value: string): boolean {
    const v = flat(value);
    if (!v) return false;
    if (this.text.includes(` ${v} `) || v.split(" ").every((w) => this.words.has(w))) return true;
    // Palavra cortada pela quebra de linha: "desenvol-" e, embaixo, "vimento".
    const glued = v.replaceAll(" ", "");
    return glued.length >= 8 && this.glued.includes(glued);
  }
}

// ───────────────────────── Linhas ─────────────────────────

interface Range {
  from: number;
  to: number;
}

/** "16" ou "16-18", contando a partir de 1. O que passar do fim do arquivo é cortado. */
function rangeOf(ref: string, count: number): Range | null {
  const m = ref.match(/^\s*(\d{1,4})\s*(?:[-–]\s*(\d{1,4})\s*)?$/);
  if (!m) return null;
  const from = Number(m[1]) - 1;
  const to = m[2] ? Math.min(Number(m[2]), count) - 1 : from;
  return from >= 0 && to >= from && to < count ? { from, to } : null;
}

const indexes = ({ from, to }: Range) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Junta as linhas de uma frase quebrada. "mobile-" + "first" continua com o hífen, sem espaço no meio. */
const joinLines = (texts: string[]) => texts.reduce((all, t) => (/\p{L}-$/u.test(all) && /^\p{Ll}/u.test(t) ? all + t : `${all} ${t}`));

interface Passage {
  at: number;
  text: string;
}

// ───────────────────────── Datas ─────────────────────────

/** "03/22": o ano com dois dígitos, que o leitor de datas não aceita sozinho. */
const shortDates = (text: string): PartialDate[] =>
  [...text.matchAll(/(?<![\d/])(0?[1-9]|1[0-2])\s*\/\s*(\d{2})(?![\d/])/g)].map((m) => ({ month: Number(m[1]), year: Number(m[2]) + (Number(m[2]) > 60 ? 1900 : 2000) }));

const DATES_DOUBT = "Confira as datas: no arquivo elas não estão junto deste item.";
const CURRENT_DOUBT = "Confira se continua até hoje: o arquivo não diz.";

interface CheckedDate {
  date: PartialDate | null;
  doubt?: string;
}

// ───────────────────────── Conversão ─────────────────────────

const MAX_HIGHLIGHTS = 25;
const TOKEN = /\p{L}[\p{L}\p{N}+#]{3,}/gu;
/** Palavras que não contam como conteúdo esquecido: datas e rótulos. */
const FILLER = new Set(
  (
    "janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro january february march april june july august september october " +
    "november december atual atualmente presente present current cursando curso andamento inicio previsao conclusao concluido concluida termino desde cliente " +
    "client empresa cargo periodo local repositorio site link credencial para pela pelo como with from"
  ).split(" "),
);

export interface ReadingInput {
  reading: ResumeReading;
  lines: Line[];
  masked: MaskedResume;
  /** A leitura feita dentro do Farol: dela vêm os dados pessoais, que a IA não recebe. */
  local: ParsedResume;
  today?: Date;
}

export function resumeFromReading({ reading, lines, masked, local, today = new Date() }: ReadingInput): ParsedResume {
  const count = lines.length;
  const doc = new Written(lines.map((l) => l.text).join("\n"));
  const docText = lines.map((l) => l.text).join("\n");
  const clean = (value: string) => masked.restore(value).replace(/^[\s·|,;:–—-]+|[\s·|,;:–—-]+$/g, "");

  /** Quem já deu conta de cada linha: `quoted` foi copiada inteira; `fields` são os valores lidos dela. */
  const quoted = new Set<number>();
  const fields = new Map<number, string[]>();
  const account = (range: Range | null, values: string[]) => {
    for (const i of range ? indexes(range) : []) fields.set(i, [...(fields.get(i) ?? []), ...values]);
  };

  // Um item não passa do começo do seguinte, mesmo que a IA tenha apontado linhas demais.
  const allItems = [reading.experiences, reading.projects, reading.education, reading.courses, reading.skills, reading.languages].flat();
  const starts = [...new Set(allItems.flatMap((it) => rangeOf(it.lines, count)?.from ?? []))].sort((a, b) => a - b);
  const itemRange = (ref: string): Range | null => {
    const r = rangeOf(ref, count);
    if (!r) return null;
    const next = starts.find((s) => s > r.from);
    return { from: r.from, to: next === undefined ? r.to : Math.max(r.from, Math.min(r.to, next - 1)) };
  };
  const textOf = (r: Range | null) => (r ? indexes(r).map((i) => lines[i]!.text).join("\n") : docText);

  /** Os textos apontados: linhas copiadas do arquivo ou um trecho que esteja escrito nele. */
  const passagesOf = (refs: string[], scope: Range | null): Passage[] => {
    const out: Passage[] = [];
    for (const ref of refs) {
      const r = rangeOf(ref, count);
      if (r) {
        // A IA juntou vários marcadores num intervalo só: cada marcador é um item.
        const groups: number[][] = [];
        for (const i of indexes(r)) {
          if (quoted.has(i)) continue;
          quoted.add(i);
          if (lines[i]!.bullet || !groups.length) groups.push([i]);
          else groups.at(-1)!.push(i);
        }
        for (const g of groups) out.push({ at: g[0]!, text: joinLines(g.map((i) => lines[i]!.text)) });
        continue;
      }
      const copy = clean(ref);
      if (copy.length < 3 || /^\d+\s*[-–]\s*\d+$/.test(copy)) continue;
      const scoped = new Written(textOf(scope));
      if (!scoped.has(copy)) continue;
      out.push({ at: scope?.from ?? count, text: upperFirst(copy) });
      account(scope, [copy]);
    }
    return out;
  };

  /** Linhas do item que a IA não usou em nada: os marcadores entram nos destaques; as frases, na descrição. */
  const forgotten = (range: Range | null, known: string[]): { bullets: Passage[]; texts: Passage[] } => {
    const bullets: Passage[] = [];
    const texts: Passage[] = [];
    if (!range || range.to === range.from) return { bullets, texts };
    for (const i of indexes(range).slice(1)) {
      const line = lines[i]!;
      if (quoted.has(i) || headingInfo(line) || missing(line.text, [...known, ...(fields.get(i) ?? [])]).length < (line.bullet ? 2 : 5)) continue;
      quoted.add(i);
      (line.bullet ? bullets : texts).push({ at: i, text: line.text });
    }
    return { bullets, texts };
  };

  const bodyOf = (item: { description: string[]; highlights: string[] }, range: Range | null, known: string[]) => {
    // Os destaques primeiro: uma linha apontada nos dois lugares é destaque.
    const highlights = passagesOf(item.highlights, range);
    const description = passagesOf(item.description, range);
    const { bullets, texts } = forgotten(range, known);
    const inOrder = (list: Passage[]) => list.sort((a, b) => a.at - b.at).map((p) => p.text);
    return { highlights: inOrder([...highlights, ...bullets]).slice(0, MAX_HIGHLIGHTS), description: inOrder([...description, ...texts]).join("\n") };
  };

  /** Um campo curto só vale se estiver escrito: primeiro nas linhas do item, depois no resto do arquivo. */
  const field = (value: string, range: Range | null): string => {
    const v = clean(value);
    return v && (new Written(textOf(range)).has(v) || doc.has(v)) ? v : "";
  };
  const names = (list: string[], range: Range | null) => uniqueNames(list.map((t) => field(t, range)).filter((t) => t && t.length <= 60));

  const checkDate = (value: string, range: Range | null): CheckedDate => {
    const m = value.trim().match(/^(\d{4})(?:-(\d{1,2}))?$/);
    if (!m) return { date: null };
    const [year, month] = [Number(m[1]), m[2] ? Number(m[2]) : null];
    const look = (text: string): PartialDate | null => {
      const dates = [...datesIn(text), ...shortDates(text)].filter((d) => d.year === year);
      if (month && dates.some((d) => d.month === month)) return { year, month };
      // O mês que a IA disse não está escrito: fica só o ano.
      return dates.length || new RegExp(`(?<!\\d)${year}(?!\\d)`).test(text) ? { year, month: null } : null;
    };
    const near = range && look(textOf(range));
    if (near) return { date: near };
    const far = look(docText);
    return far ? { date: far, doubt: DATES_DOUBT } : { date: null };
  };
  const periodOf = (item: { start: string; end: string; current?: boolean }, range: Range | null) => {
    const start = checkDate(item.start, range);
    const end = item.current ? { date: null } : checkDate(item.end, range);
    const current = Boolean(item.current);
    const known = [start.date, end.date].filter((d): d is PartialDate => d !== null);
    return {
      start: start.date,
      end: end.date,
      current,
      approximateDates: known.some((d) => d.month === null),
      doubts: [...new Set([start.doubt, end.doubt, current && !saysPresent(textOf(range)) ? CURRENT_DOUBT : undefined])].filter((d): d is string => Boolean(d)),
    };
  };

  const linksOf = (range: Range | null) => {
    const own = range ? indexes(range).map((i) => lines[i]!) : [];
    const links = own.flatMap((l) => l.links ?? []);
    // "Node.js" e "Booking.com" não são endereços: sem link no arquivo, só vale o que tem jeito de um.
    const urls = own.flatMap((l) => findUrls(l.text)).filter((u) => /^https?:|^www\.|\//i.test(u));
    return { links, urls };
  };
  const sourceOf = (range: Range | null, links: LinkRef[]) => (range ? [textOf(range), ...linksText(links)].join("\n") : "");

  // ── Experiências ──
  const experiences: ExperienceDraft[] = [];
  for (const it of reading.experiences) {
    const range = itemRange(it.lines);
    const title = upperFirst(field(it.title, range));
    let organization = field(it.organization, range);
    if (!title && !organization) continue;
    // Evento sem organizador escrito: o nome dele ocupa o lugar, como na leitura simples.
    if (!organization && it.type === "EXTRACURRICULAR") organization = title.replace(/\b(?:19|20)\d{2}\b/g, "").trim();
    const [projectName, client, location] = [field(it.projectName, range), field(it.client, range), field(it.location, range)];
    const technologies = names(it.technologies, range);
    const known = [title, organization, projectName, client, location, ...technologies];
    account(range, known);
    const period = periodOf(it, range);
    const { links, urls } = linksOf(range);
    const { site, repo } = pickLinks(links, urls);
    experiences.push({
      type: it.type,
      workMode: it.workMode === "NONE" ? "" : it.workMode,
      title,
      organization,
      projectName: projectName === title ? "" : projectName,
      client,
      location,
      startDate: toMonthValue(period.start),
      endDate: toMonthValue(period.end),
      isCurrent: period.current,
      ...bodyOf(it, range, known),
      technologies,
      url: site,
      repositoryUrl: repo,
      approximateDates: period.approximateDates,
      doubts: period.doubts,
      source: sourceOf(range, links),
    });
  }

  // ── Projetos ──
  const projects: ProjectDraft[] = [];
  for (const it of reading.projects) {
    const range = itemRange(it.lines);
    const name = field(it.name, range);
    if (!name) continue;
    const role = field(it.role, range);
    const technologies = names(it.technologies, range);
    const known = [name, role, ...technologies];
    account(range, known);
    const period = periodOf(it, range);
    const { links, urls } = linksOf(range);
    const { site, repo } = pickLinks(links, urls);
    projects.push({
      kind: it.kind,
      name,
      role: role === name ? "" : role,
      url: site,
      repositoryUrl: repo,
      isLive: it.live,
      technologies,
      startDate: toMonthValue(period.start),
      endDate: toMonthValue(period.end),
      isOngoing: period.current && Boolean(period.start),
      ...bodyOf(it, range, known),
      approximateDates: period.approximateDates,
      doubts: period.start ? period.doubts : [],
      source: sourceOf(range, links),
    });
  }

  // ── Formação ──
  const education: EducationDraft[] = [];
  for (const it of reading.education) {
    const range = itemRange(it.lines);
    const [course, institution] = [upperFirst(field(it.course, range)), field(it.institution, range)];
    if (!course && !institution && it.level === "OUTRO") continue;
    const [degree, currentPeriod, location] = [field(it.degree, range), field(it.currentPeriod, range), field(it.location, range)];
    const known = [course, institution, degree, currentPeriod, location];
    account(range, known);
    const period = periodOf(it, range);
    const place = cityOf(location) ?? { city: /\d/.test(location) ? "" : location, state: "" };
    const text = textOf(range);
    // A situação que a IA não achou sai das datas, e a pessoa confere.
    const status: EducationDraft["status"] =
      it.status !== "UNKNOWN" ? it.status : saysPresent(text) || isFuture(period.end, today) || (period.start && !period.end) ? "IN_PROGRESS" : "COMPLETED";
    const { highlights, description } = bodyOf({ description: [], highlights: it.highlights }, range, known);
    education.push({
      level: it.level,
      status,
      institution,
      degree: degree === course ? "" : degree,
      course,
      currentPeriod,
      ...place,
      startDate: toMonthValue(period.start),
      endDate: toMonthValue(period.end),
      description,
      highlights,
      approximateDates: period.approximateDates,
      guessedLevel: educationLevel(`${text} ${degree}`) === "OUTRO",
      guessedStatus: it.status === "UNKNOWN",
      doubts: period.doubts,
      source: sourceOf(range, linksOf(range).links),
    });
  }

  // ── Cursos, certificados e prêmios ──
  const certifications: CertificationDraft[] = [];
  const orphanLinks: LinkRef[] = [];
  const sharing = new Map<string, number>();
  for (const it of reading.courses) sharing.set(it.lines.trim(), (sharing.get(it.lines.trim()) ?? 0) + 1);
  const taken = new Map<string, number>();
  for (const it of reading.courses) {
    const range = itemRange(it.lines);
    const name = field(it.name, range);
    if (name.length < 3) continue;
    const [issuer, detail] = [field(it.issuer, range), field(it.detail, range)];
    account(range, [name, issuer, detail]);
    const text = textOf(range);
    const { date, doubt } = checkDate(it.date, range);
    const { links, urls } = linksOf(range);
    // Vários cursos na mesma linha: os links só são de cada um se houver um para cada.
    const key = it.lines.trim();
    const [mates, at] = [sharing.get(key) ?? 1, taken.get(key) ?? 0];
    taken.set(key, at + 1);
    const own = mates === 1 ? links : links.length === mates ? [links[at]!] : [];
    if (!own.length && at === 0) orphanLinks.push(...links);
    const { credential } = pickLinks(own, []);
    certifications.push({
      kind: it.kind,
      name,
      issuer: issuer === name ? "" : issuer,
      issueDate: toMonthValue(date),
      workloadHours: it.hours > 0 && new RegExp(`(?<!\\d)${it.hours}\\s*(?:h|ore|stunden|std)`, "i").test(text) ? it.hours : null,
      credentialUrl: credential || own[0]?.url || (mates === 1 ? (urls[0] ?? "") : ""),
      description: detail === name ? "" : detail,
      approximateDates: date?.month === null,
      doubts: doubt ? [doubt] : [],
      source: sourceOf(range, own),
    });
  }

  // ── Competências ──
  const skills: SkillDraft[] = [];
  const seen = new Set<string>();
  for (const g of reading.skills) {
    const range = itemRange(g.lines);
    const group = field(g.group, range).slice(0, 60);
    const found = g.names.map((n) => field(n, range)).filter((n) => n.length <= 60 && n);
    account(range, [group, ...found]);
    for (const name of found) {
      if (seen.has(fold(name))) continue;
      seen.add(fold(name));
      skills.push({ name, category: g.category, status: g.learning ? "LEARNING" : "PRACTICED", group });
    }
  }

  // ── Idiomas ──
  const languages: LanguageDraft[] = [];
  for (const it of reading.languages) {
    const range = itemRange(it.lines);
    const code = it.code.trim().toLowerCase().replace(/^pt-br$/, "pt");
    const name = field(it.name, range);
    if (!name || !LANGUAGE_CODES.includes(code) || languages.some((l) => l.language === code)) continue;
    const text = textOf(range);
    account(range, [name, text.length <= 60 ? text : ""]);
    // "Inglês (C2)" traz o nível escrito; "Inglês avançado" foi convertido pela IA.
    const own = text.split(/\s*[;|•·,\n]\s*/).find((part) => new Written(part).has(name)) ?? text;
    account(range, [own]);
    const isExplicit = it.level === "NATIVE" ? /\b(?:nativ|matern|native|mother|madre|muttersprach)/.test(fold(own)) : new RegExp(`\\b${it.level}\\b`).test(own);
    languages.push({
      language: code,
      level: it.level === "NONE" ? "" : it.level,
      levelSource: it.level === "NONE" ? "missing" : isExplicit ? "explicit" : "estimated",
      source: own.trim(),
    });
  }

  // ── Título e resumo ──
  const headline = field(reading.headline, null).slice(0, 160);
  const summary = passagesOf(reading.summary, null)
    .map((p) => p.text)
    .join("\n")
    .slice(0, 2500);
  // Sem títulos de seção, a leitura simples pode tomar um cargo por título profissional ou o
  // repositório de um projeto por site pessoal. O que a IA pôs num item é do item.
  const inItem = (value: string) => {
    const at = value ? lines.findIndex((l) => l.text.includes(value)) : -1;
    return at >= 0 && allItems.some((it) => ((r) => r !== null && at >= r.from && at <= r.to)(itemRange(it.lines)));
  };
  const itemUrls = new Set([...experiences, ...projects].flatMap((x) => [x.url, x.repositoryUrl]).filter(Boolean));
  const ownUrl = (url: string) => (itemUrls.has(url) ? "" : url);
  const personal = {
    ...local.personal,
    githubUrl: ownUrl(local.personal.githubUrl),
    websiteUrl: ownUrl(local.personal.websiteUrl),
    headline: headline || (inItem(local.personal.headline) ? "" : local.personal.headline),
    summary: summary || local.personal.summary,
  };

  // ── O que ficou de fora ──
  const person = Object.values(personal).filter(Boolean);
  const unclassified = lines.flatMap((line, i) => {
    if (quoted.has(i) || headingInfo(line)) return [];
    const row = masked.rows[i];
    // Contato e dados de cadastro já foram lidos dentro do Farol.
    if (row === null && !local.unclassified.includes(line.text)) return [];
    const left = missing(line.text, [...(fields.get(i) ?? []), ...person]);
    return left.length > (fields.has(i) ? 3 : 0) ? [line.text] : [];
  });

  return {
    ...local,
    personal,
    experiences,
    education,
    projects,
    certifications,
    skills: skills.slice(0, 80),
    languages,
    unclassified: [...unclassified, ...linksText(orphanLinks)],
    // Os avisos da leitura simples falam de títulos de seção, de que a IA não depende.
    warnings: [],
  };
}

/** Palavras da linha que não aparecem em nenhum dos valores já lidos dela. */
function missing(line: string, values: string[]): string[] {
  const known = new Set(fold(values.join(" ")).match(TOKEN) ?? []);
  return (fold(line).match(TOKEN) ?? []).filter((w) => !known.has(w) && !FILLER.has(w));
}

/** A leitura trouxe alguma coisa? Vazia, vale mais a leitura simples. */
export const hasItems = (r: ParsedResume): boolean =>
  r.experiences.length + r.education.length + r.projects.length + r.certifications.length + r.skills.length + r.languages.length > 0;
