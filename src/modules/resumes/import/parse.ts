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
import { findPeriod, fold, isApproximate, isFuture, parseDateToken, stripPeriod, toMonthValue, type ParsedPeriod } from "./dates";

// ───────────────────────── Tipos de saída ─────────────────────────

export type SectionKey =
  | "summary"
  | "experience"
  | "education"
  | "projects"
  | "skills"
  | "languages"
  | "certifications"
  | "courses"
  | "volunteering"
  | "awards"
  | "activities"
  | "ignored";

export interface LinkRef {
  /** Texto do link no arquivo ("Repositório", "Site", "Ver credencial" ou o próprio título). */
  label: string;
  url: string;
}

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

// ───────────────────────── Linhas ─────────────────────────

interface Line {
  text: string;
  bullet: boolean;
  links?: LinkRef[];
}

const BULLET_RE = /^\s*(?:[•·▪◦●○■□➢➤►▶✓✔‣⁃∙*]|[-–—](?=\s))\s*/;
const LONE_GLYPH = /^[•·▪◦●○■□➢➤►▶✓✔‣⁃∙*–—-]$/u;

// Links vindos da extração: "Repositório <https://…>" (PDF: anotações; DOCX: hyperlinks).
const LINK_MARK_RE = /<((?:https?:\/\/|mailto:)[^\s<>"]{3,500})>/gi;
const LINK_WORDS =
  /^(?:site|website|web site|pagina|link|links|demo|live|live demo|deploy|online|ver online|ver site|acessar|app|repositorio|repo|repository|codigo|codigo fonte|code|source|source code|github|gitlab|bitbucket|ver credencial|credencial|credential|view credential|show credential|ver certificado|certificado|certificate|verificar|verify|validar|portfolio|linkedin|lattes|behance|dribbble|e mail|email)$/;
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

/** Separa os links do texto. Rótulos genéricos ("Site", "Repositório") saem do texto; títulos com link ficam. */
export function takeLinks(text: string): { text: string; links: LinkRef[] } {
  if (!text.includes("<")) return { text, links: [] };
  const links: LinkRef[] = [];
  let out = "";
  let last = 0;
  for (const m of text.matchAll(LINK_MARK_RE)) {
    const before = text.slice(last, m.index);
    let cut = 0;
    for (const d of before.matchAll(LABEL_DELIM)) cut = d.index! + d[0].length;
    const label = before.slice(cut).trim();
    const generic = LINK_WORDS.test(fold(label).replace(/[-_]/g, " ").replace(/\s+/g, " "));
    links.push({ label: label.slice(0, 120), url: m[1]! });
    out += generic ? before.slice(0, cut) : before;
    last = m.index! + m[0].length;
  }
  out += text.slice(last);
  return { text: tidySeparators(out), links };
}

export function toLines(raw: string): Line[] {
  const out: Line[] = [];
  const rows = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/\u00ad/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !LONE_GLYPH.test(l));
  for (const row of rows) {
    const bullet = BULLET_RE.test(row) && row.replace(BULLET_RE, "").length > 0;
    const { text, links } = takeLinks(bullet ? row.replace(BULLET_RE, "") : row);
    // Coluna alinhada à direita (tabulação) vira separador " · ".
    const flat = text.replace(/\s*\t+\s*/g, " · ").replace(/\s{2,}/g, " ").trim();
    if (!flat) {
      // Linha só com links ("Site · Repositório" isolados): pertencem à linha anterior.
      const prev = out[out.length - 1];
      if (prev && links.length) prev.links = [...(prev.links ?? []), ...links];
      continue;
    }
    out.push({ text: flat, bullet, links });
  }
  return out;
}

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
  if (/\b(reposit\w*|repo|codigo|code|source|github|gitlab|bitbucket)\b/.test(label)) return "repository";
  if (/\b(credencia\w*|credential\w*|certificad\w*|certificate\w*|verifica\w*|verify|validar|badge)\b/.test(label)) return "credential";
  if (isRepoUrl(u)) return "repository";
  if (/^(?:https?:\/\/)?(?:www\.)?(?:github\.com|gitlab\.com)\/[^/]+\/?$/i.test(u)) return "github";
  if (CREDENTIAL_HOSTS.test(u)) return "credential";
  return "site";
}

function linksText(links: LinkRef[]): string[] {
  return links.map((l) => `${l.label || "Link"}: ${l.url}`);
}

// ───────────────────────── Títulos de seção ─────────────────────────

const HEADINGS: Record<SectionKey, string[]> = {
  summary: [
    "resumo", "resumo profissional", "perfil", "perfil profissional", "sobre mim", "sobre", "objetivo", "objetivos",
    "objetivo profissional", "apresentacao", "summary", "professional summary", "profile", "professional profile", "about",
    "about me", "objective", "career objective", "resumen", "resumen profesional", "perfil profesional", "sobre mi",
    "objetivo profesional", "profilo", "profilo professionale", "sommario", "riepilogo", "chi sono", "obiettivo",
    "obiettivo professionale", "profil", "profil professionnel", "a propos", "a propos de moi", "objectif", "resume",
    "zusammenfassung", "uber mich", "kurzprofil", "berufsziel", "personliches profil",
  ],
  experience: [
    "experiencia", "experiencias", "experiencia profissional", "experiencias profissionais", "historico profissional",
    "atuacao profissional", "experiencia de trabalho", "experience", "experiences", "work experience", "professional experience",
    "employment", "employment history", "work history", "career history", "experiencia laboral", "experiencia profesional",
    "esperienza", "esperienze", "esperienza professionale", "esperienze professionali", "esperienze lavorative",
    "esperienza lavorativa", "experience professionnelle", "experiences professionnelles", "parcours professionnel",
    "berufserfahrung", "berufliche erfahrung", "praxiserfahrung", "erfahrung", "werdegang", "beruflicher werdegang",
  ],
  education: [
    "formacao", "formacao academica", "formacao escolar", "educacao", "escolaridade", "historico academico", "education",
    "academic background", "academic history", "formacion", "formacion academica", "educacion", "estudios", "istruzione",
    "formazione", "istruzione e formazione", "titoli di studio", "formation", "formations", "parcours academique", "etudes",
    "ausbildung", "bildung", "schulbildung", "akademischer werdegang", "bildungsweg", "studium", "schulische ausbildung",
  ],
  skills: [
    "competencias", "competencias tecnicas", "habilidades", "habilidades tecnicas", "conhecimentos", "conhecimentos tecnicos",
    "ferramentas", "tecnologias", "skills", "technical skills", "core skills", "key skills", "competencies", "tools",
    "technologies", "hard skills", "soft skills", "skills & tools", "skills and tools", "aptitudes", "conocimientos",
    "competenze", "competenze tecniche", "capacita", "conoscenze", "competences", "competences techniques", "savoir faire",
    "outils", "kenntnisse", "fahigkeiten", "fachkenntnisse", "it kenntnisse", "edv kenntnisse", "kompetenzen",
    "competencias e habilidades", "habilidades e competencias",
  ],
  languages: [
    "idiomas", "linguas", "languages", "language skills", "lenguas", "idiomi", "lingue", "conoscenze linguistiche",
    "langues", "competences linguistiques", "sprachen", "sprachkenntnisse",
  ],
  certifications: [
    "certificacoes", "certificados", "certificacoes e cursos", "certifications", "certificates", "licenses & certifications",
    "licenses and certifications", "licencas e certificados", "certificaciones", "certificazioni", "attestati", "certificats",
    "zertifikate", "zertifizierungen",
  ],
  courses: [
    "cursos", "cursos complementares", "cursos e certificacoes", "formacao complementar", "cursos extracurriculares",
    "cursos livres", "courses", "training", "trainings", "formacion complementaria", "corsi", "formations complementaires",
    "weiterbildung", "weiterbildungen", "kurse", "fortbildungen",
  ],
  projects: [
    "projetos", "projetos pessoais", "projetos academicos", "portfolio", "projects", "personal projects", "academic projects",
    "proyectos", "progetti", "projets", "projekte",
  ],
  volunteering: [
    "voluntariado", "trabalho voluntario", "experiencia voluntaria", "volunteering", "volunteer experience", "volunteer work",
    "volontariato", "benevolat", "engagement benevole", "ehrenamt", "ehrenamtliches engagement", "ehrenamtliche tatigkeit",
  ],
  awards: [
    "premios", "premiacoes", "conquistas", "reconhecimentos", "honors", "awards", "honors & awards", "honors and awards",
    "achievements", "logros", "premi", "riconoscimenti", "prix", "distinctions", "auszeichnungen", "preise",
  ],
  activities: [
    "atividades", "atividades extracurriculares", "atividades complementares", "extracurricular", "extracurricular activities",
    "diferenciais", "atividades e diferenciais", "atividades e conquistas", "eventos", "eventos e atividades", "participacao em eventos",
    "eventos e hackathons", "hackathons", "eventos academicos",
    "activities", "actividades", "actividades extracurriculares", "attivita", "attivita extracurricolari", "activites",
    "activites extrascolaires", "aktivitaten", "ausserschulische aktivitaten",
  ],
  ignored: [
    "referencias", "references", "interesses", "interests", "hobbies", "informacoes adicionais", "additional information",
    "dados pessoais", "personal information", "personal details", "contato", "contatos", "contact", "informacoes pessoais",
    "intereses", "interessi", "centres d'interet", "interessen", "hobbys", "publicacoes", "publications",
  ],
};

const HEADING_MAP = new Map<string, SectionKey>();
const HEADING_MAP_NOSPACE = new Map<string, SectionKey>();
for (const [key, list] of Object.entries(HEADINGS) as [SectionKey, string[]][]) {
  for (const h of list) {
    HEADING_MAP.set(h, key);
    HEADING_MAP_NOSPACE.set(h.replace(/[\s&'-]/g, ""), key);
  }
}

function normalizeHeading(text: string): string {
  return fold(text)
    .replace(/[:：.•·|_*#=]+$/g, "")
    .replace(/^[\s:•·|_*#=-]+/g, "")
    .replace(/[-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface HeadingInfo {
  key: SectionKey;
  /** Complemento do título ("EXPERIÊNCIA — PROJETO DE EXTENSÃO" → "PROJETO DE EXTENSÃO"). */
  qualifier: string;
  /** Outras seções combinadas no mesmo título ("CERTIFICAÇÕES & IDIOMAS"). */
  also: SectionKey[];
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /\p{L}/u.test(w)).length;
}

export function headingInfo(line: Line): HeadingInfo | null {
  if (line.bullet || line.text.length > 70) return null;
  const n = normalizeHeading(line.text);
  const direct = HEADING_MAP.get(n);
  if (direct) return { key: direct, qualifier: "", also: [] };
  const raw = line.text.trim();
  const plain = !/\d/.test(raw) && !/[.;!?,]/.test(raw) && wordCount(raw) <= 8;
  if (plain) {
    // "EXPERIÊNCIA — PROJETO DE EXTENSÃO UNIVERSITÁRIA"
    const dash = raw.match(/^(.{3,40}?)\s+[—–-]\s+(.{2,60})$/);
    if (dash) {
      const k = HEADING_MAP.get(normalizeHeading(dash[1]!));
      const letters = raw.replace(/[^\p{L}]/gu, "");
      const upper = letters.length > 0 && letters === letters.toUpperCase();
      if (k && (upper || wordCount(raw) <= 5)) return { key: k, qualifier: dash[2]!.trim(), also: [] };
    }
    // "CERTIFICAÇÕES & IDIOMAS", "Atividades e diferenciais"
    const parts = n.split(/\s+(?:&|\+|e|and|y|und|et|ed)\s+/);
    if (parts.length >= 2 && parts.length <= 3) {
      const keys = parts.map((part) => HEADING_MAP.get(part.trim()) ?? null);
      if (keys[0] && keys.every((k, i) => k !== null || wordCount(parts[i]!) <= 2)) {
        const also = [...new Set(keys.filter((k): k is SectionKey => k !== null && k !== keys[0]))];
        return { key: keys[0], qualifier: "", also };
      }
    }
  }
  // Títulos com letras espaçadas ("E X P E R I Ê N C I A", "RESU MO").
  const compact = n.replace(/[\s&'-]/g, "");
  if (compact.length >= 4) {
    const k = HEADING_MAP_NOSPACE.get(compact);
    if (k) return { key: k, qualifier: "", also: [] };
  }
  return null;
}

export function headingKey(line: Line): SectionKey | null {
  return headingInfo(line)?.key ?? null;
}

// ───────────────────────── Contatos ─────────────────────────

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(?:\+\s?\d{1,3}[\s.-]?)?(?:\(?\d{2,3}\)?[\s.-]?)?\d{4,5}[\s.-]?\d{4}\b/;
const URL_RE =
  /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|dev|io|me|net|org|br|app|site|tech|xyz|page|eu|it|de|pt|es|fr|co|info|blog|online|portfolio|vercel\.app|github\.io)(?:\.[a-z]{2})?(?:\/[^\s,;)]*)?/i;

function findUrls(text: string): string[] {
  const withoutEmails = text.replace(new RegExp(EMAIL_RE.source, "g"), " ");
  const out: string[] = [];
  const re = new RegExp(URL_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutEmails))) out.push(m[0].replace(/[.,;:]+$/, ""));
  return out;
}

function phoneIn(text: string): string | null {
  const m = text.match(PHONE_RE);
  if (!m) return null;
  const digits = m[0].replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  // Evita confundir períodos ("2019 - 2021") com telefone.
  if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) return null;
  return m[0].trim();
}

function isContactLine(text: string): boolean {
  return EMAIL_RE.test(text) || Boolean(phoneIn(text)) || /linkedin\.com|github\.com/i.test(text);
}

const BR_STATES = new Set("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" "));

function locationOf(piece: string): { city: string; state: string } | null {
  const m = piece.trim().match(/^([\p{L}][\p{L} .'’-]{1,60}?)\s*(?:,|-|–|\/)\s*([A-Z]{2})(?:\s*(?:,|-|–)\s*[\p{L} ]{2,40})?$/u);
  if (m && BR_STATES.has(m[2]!)) return { city: m[1]!.trim(), state: m[2]! };
  return null;
}

const NAME_PARTICLES = new Set(["de", "da", "do", "das", "dos", "e", "di", "del", "della", "van", "von", "der", "la", "le", "du"]);

function looksLikeName(text: string): boolean {
  if (text.length < 4 || text.length > 70) return false;
  if (isContactLine(text) || findUrls(text).length) return false;
  if (/\d/.test(text)) return false;
  const words = text.split(/\s+/);
  if (words.length < 2 || words.length > 7) return false;
  return words.every((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w)) && /\p{Lu}/u.test(text);
}

function tidyName(text: string): string {
  const isAllCaps = text === text.toUpperCase();
  if (!isAllCaps) return text.trim();
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && NAME_PARTICLES.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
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
  period: ParsedPeriod | null;
  description: string[];
  bullets: string[];
  urls: string[];
  links: LinkRef[];
  raw: string[];
}

function isHeaderLike(line: Line): boolean {
  return !line.bullet && line.text.length <= 100 && !/[.;!?]$/.test(line.text) && !/^\p{Ll}/u.test(line.text);
}

function anchorPeriod(line: Line): ParsedPeriod | null {
  if (line.bullet) return null;
  const p = findPeriod(line.text);
  if (!p) return null;
  const isRange = Boolean(p.end || p.current);
  const rest = stripPeriod(line.text, p);
  // Uma data isolada só vale como âncora se a linha for curta (evita frases do corpo do texto).
  if (!isRange && rest.length > 60) return null;
  if (rest.length > 140) return null;
  return p;
}

/** Junta linhas quebradas pelo PDF: continuação de frase e de marcador. */
function reflow(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) {
    const prev = out[out.length - 1];
    const urlOnly = findUrls(l.text).join(" ").length >= l.text.trim().length - 3;
    if (prev && !l.bullet && !urlOnly && /^\p{Ll}/u.test(l.text) && !/[.!?:]$/.test(prev.text)) {
      prev.text = `${prev.text} ${l.text}`;
      if (l.links?.length) prev.links = [...(prev.links ?? []), ...l.links];
      continue;
    }
    out.push({ ...l });
  }
  return out;
}

function finishBody(entry: Entry, body: Line[]) {
  for (const l of reflow(body)) {
    entry.raw.push(l.text);
    const urls = findUrls(l.text);
    if (urls.length && l.text.replace(urls.join(" "), "").trim().length < 4) {
      entry.urls.push(...urls);
      continue;
    }
    if (l.bullet) entry.bullets.push(l.text);
    else entry.description.push(l.text);
  }
}

/** Linha de metadados no estilo "Organização · Cliente: X · 2024 – presente · React, Node.js". */
const META_SPLIT = /\s+[·|]\s+/;

export function splitEntries(lines: Line[]): { entries: Entry[]; preamble: string[] } {
  const anchors = lines.map((l, i) => ({ i, p: anchorPeriod(l) })).filter((a) => a.p !== null) as { i: number; p: ParsedPeriod }[];
  if (!anchors.length) return splitWithoutDates(lines);

  type Draft = { start: number; anchor: number; header: string[]; period: ParsedPeriod; headerAfter: boolean };
  const drafts: Draft[] = [];
  let boundary = -1;
  for (const { i, p } of anchors) {
    const rest = stripPeriod(lines[i]!.text, p);
    if (rest.length >= 2) {
      // Título numa linha e metadados (com o período) na seguinte.
      const prev = i - 1 > boundary ? lines[i - 1] : undefined;
      if (prev && META_SPLIT.test(rest) && isHeaderLike(prev) && !anchorPeriod(prev)) {
        drafts.push({ start: i - 1, anchor: i, header: [prev.text, rest], period: p, headerAfter: false });
      } else {
        drafts.push({ start: i, anchor: i, header: [rest], period: p, headerAfter: false });
      }
    } else {
      const back: string[] = [];
      let j = i - 1;
      while (j > boundary && back.length < 2 && isHeaderLike(lines[j]!) && !anchorPeriod(lines[j]!)) {
        back.unshift(lines[j]!.text);
        j--;
      }
      drafts.push({ start: j + 1, anchor: i, header: back, period: p, headerAfter: back.length === 0 });
    }
    boundary = i;
  }

  const entries: Entry[] = [];
  drafts.forEach((d, k) => {
    const end = k + 1 < drafts.length ? drafts[k + 1]!.start : lines.length;
    const body = lines.slice(d.anchor + 1, end);
    const header = [...d.header];
    // Data primeiro ("2020 – 2022" / "Cargo" / "Empresa"): o cabeçalho vem depois.
    if (d.headerAfter) {
      while (header.length < 2 && body.length && isHeaderLike(body[0]!)) header.push(body.shift()!.text);
    } else if (header.length === 1 && body.length && isHeaderLike(body[0]!) && body[0]!.text.length <= 90) {
      header.push(body.shift()!.text);
    }
    const entry: Entry = {
      header,
      period: d.period,
      description: [],
      bullets: [],
      urls: [],
      links: lines.slice(d.start, end).flatMap((l) => l.links ?? []),
      raw: [...lines.slice(d.start, d.anchor + 1).map((l) => l.text), ...header.filter((h) => !d.header.includes(h))],
    };
    finishBody(entry, body);
    entries.push(entry);
  });

  const preamble = lines.slice(0, drafts[0]!.start).map((l) => l.text);
  return { entries, preamble };
}

function splitWithoutDates(lines: Line[]): { entries: Entry[]; preamble: string[] } {
  const entries: Entry[] = [];
  let current: { entry: Entry; body: Line[] } | null = null;
  const blank = (): Entry => ({ header: [], period: null, description: [], bullets: [], urls: [], links: [], raw: [] });
  const flush = () => {
    if (current) {
      finishBody(current.entry, current.body);
      entries.push(current.entry);
    }
  };
  for (const l of lines) {
    const headerLike = isHeaderLike(l) && !(findUrls(l.text).length && l.text.split(/\s+/).length === 1);
    const startsNew = headerLike && (!current || current.body.length > 0 || current.entry.header.length >= 2);
    if (startsNew) {
      flush();
      current = { entry: { ...blank(), header: [l.text], raw: [l.text], links: [...(l.links ?? [])] }, body: [] };
    } else if (current && headerLike && current.body.length === 0) {
      current.entry.header.push(l.text);
      current.entry.raw.push(l.text);
      current.entry.links.push(...(l.links ?? []));
    } else if (current) {
      current.body.push(l);
      current.entry.links.push(...(l.links ?? []));
    } else {
      current = { entry: { ...blank(), links: [...(l.links ?? [])] }, body: [l] };
    }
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
  const techy = items.filter((i) => KNOWN_TECH.test(fold(i)) || KNOWN_TOOLS.test(fold(i)) || hint.test(i)).length;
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
    const client = part.match(/^(?:cliente|client|customer|cliente final)\s*:\s*(.+)$/i);
    if (client) {
      m.client = client[1]!.trim();
      continue;
    }
    if (!m.location && (locationOf(part) || /^(remoto|remote|h[íi]brido|hybrid|presencial|on-?site|home office)$/i.test(part))) {
      m.location = part;
      continue;
    }
    const tech = techList(part);
    if (tech) {
      m.tech.push(...tech);
      continue;
    }
    if (!m.org) m.org = part;
  }
  return m;
}

function pickLinks(links: LinkRef[], urls: string[]): { site: string; repo: string; credential: string } {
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

function experienceFrom(e: Entry, section: SectionKey, qualifier = ""): ExperienceDraft {
  let title = "";
  let organization = "";
  let location = "";
  let projectName = "";
  let client = "";
  let technologies: string[] = [];
  const header = [...e.header];
  const description = [...e.description];
  const metaIdx = header.findIndex((h, i) => i > 0 && META_SPLIT.test(h));
  if (metaIdx > 0) {
    // "Cargo — Projeto" + "Organização · Cliente: X · período · tecnologias"
    const meta = parseMeta(header[metaIdx]!);
    header.splice(metaIdx, 1);
    client = meta.client;
    technologies = meta.tech;
    location = meta.location;
    const [t, rest] = splitPair(header[0] ?? "");
    title = t;
    if (meta.org) {
      organization = meta.org;
      projectName = rest;
    } else organization = rest || header[1] || "";
  } else if (header.length >= 2) {
    [title, organization] = [header[0]!, header[1]!];
    const [t2, o2] = splitPair(title);
    if (o2 && !organization) [title, organization] = [t2, o2];
  } else if (header.length === 1) {
    [title, organization] = splitPair(header[0]!);
  }
  // "Empresa X — Belo Horizonte, MG"
  const orgParts = organization.split(/\s+(?:—|–|-|\||·)\s+/);
  if (orgParts.length > 1 && locationOf(orgParts[orgParts.length - 1]!)) {
    location = orgParts.pop()!;
    organization = orgParts.join(" — ");
  }
  if (!technologies.length && description.length) {
    const t = techList(description[0]!);
    if (t) {
      technologies = t;
      description.shift();
    }
  }
  const all = [title, organization, ...description, ...e.bullets].join(" ");
  const fromQualifier = typeFromQualifier(qualifier);
  let type: ExperienceDraft["type"] =
    fromQualifier ?? (section === "volunteering" ? "VOLUNTEER" : section === "activities" ? "EXTRACURRICULAR" : "EMPLOYMENT");
  const tf = `${title} ${organization}`;
  if (!fromQualifier) {
    if (has(tf, /\b(estagi\w*|intern(ship)?|practicas|tirocin\w*|stagiaire|praktik\w*|trainee)\b/)) type = "INTERNSHIP";
    else if (has(tf, /\b(jovem aprendiz|aprendiz\w*|apprentice\w*|apprendist\w*|apprenti\w*|azubi|auszubildende\w*)\b/)) type = "APPRENTICESHIP";
    else if (has(tf, /\b(freela\w*|freelanc\w*|autonom\w*|self-employed)\b/)) type = "FREELANCE";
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
    technologies: technologies.slice(0, 30),
    url: site,
    repositoryUrl: repo,
    approximateDates: isApproximate(p),
    source: [...e.raw, ...linksText(e.links)].join("\n"),
  };
}

/** Atividade numa linha: "Evento 2024 (observação) — descrição (ORG)". */
function activityFrom(l: Line): ExperienceDraft | null {
  const text = l.text.trim();
  const m = text.match(/^(.{3,140}?)\s+[—–]\s+(.+)$/);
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
  /\b(universidade|faculdade|centro universitario|colegio|escola|instituto|etec|fatec|senai|senac|sesi|cefet|uf[a-z]{1,4}|usp|unicamp|university|college|school|academy|universidad|colegio|escuela|universita|politecnico|liceo|istituto|universite|ecole|lycee|hochschule|universitat|gymnasium|fachhochschule|schule)\b/;

function educationLevel(text: string): EducationDraft["level"] {
  const t = fold(text);
  if (/\b(ensino medio|high school|secondary school|bachillerato|liceo|lycee|baccalaureat|abitur|gymnasium|scuola superiore)\b/.test(t)) return "MEDIO";
  if (/\b(ensino fundamental|middle school|primary school|educacion primaria|scuola media|college \(fr\)|grundschule)\b/.test(t)) return "FUNDAMENTAL";
  if (/\b(doutorado|doctorate|phd|ph\.d|doctorado|dottorato|doctorat|promotion)\b/.test(t)) return "DOUTORADO";
  if (/\b(mestrado|master|msc|m\.sc|mba|maestria|laurea magistrale)\b/.test(t)) return /\bmba\b/.test(t) ? "POS_GRADUACAO" : "MESTRADO";
  if (/\b(pos-graduacao|pos graduacao|especializacao|postgraduate|post-graduate|especializacion|specializzazione)\b/.test(t)) return "POS_GRADUACAO";
  if (/\b(tecnologo|tecnologia em)\b/.test(t)) return "TECNOLOGO";
  if (/\b(tecnico|technical|tecnico superior|technicien|techniker)\b/.test(t)) return "TECNICO";
  if (/\b(bacharelado|licenciatura|graduacao|bachelor|bsc|b\.sc|ba|grado|laurea|licence|bachelier)\b/.test(t)) return "GRADUACAO";
  if (/\b(curso livre|bootcamp|curso de|course)\b/.test(t)) return "CURSO_LIVRE";
  return "OUTRO";
}

const EDU_STATUS_SUFFIX =
  /\s*(?:[—–-]\s*|\(\s*)(em curso|cursando(?: atualmente)?|em andamento|in progress|ongoing|en curso|in corso|en cours|conclu[íi]d[oa]|completo|completed|trancad[oa]|interrompid[oa])\s*\)?\s*$/i;
const DEGREE_RE =
  /^(bacharelado|licenciatura|tecn[óo]logo|curso t[ée]cnico|t[ée]cnico|especializa[çc][ãa]o|mestrado(?: profissional| acad[êe]mico)?|doutorado|mba|p[óo]s[- ]gradua[çc][ãa]o|bachelor(?:'s)?(?: of (?:science|arts|engineering))?|master(?:'s)?(?: of (?:science|arts|engineering|business administration))?|b\.?sc\.?|m\.?sc\.?|ph\.?d\.?|laurea(?: magistrale| triennale)?)\s+(?:em|in|de|en|of|di)\s+(.{3,})$/i;
const YEAR_TOKEN = "((?:\\d{1,2}\\/)?(?:19|20)\\d{2})";
const START_PHRASE = new RegExp(`\\b(?:in[íi]cio|ingresso|come[çc]o|started|start|desde|since)\\s*(?:em|in|:|-)?\\s*${YEAR_TOKEN}`, "i");
const EXPECTED_PHRASE = new RegExp(
  `\\b(?:previs[ãa]o(?: de (?:conclus[ãa]o|t[ée]rmino|formatura))?|conclus[ãa]o prevista|t[ée]rmino previsto|formatura prevista|expected(?: graduation| completion)?|graduation expected|previsto)\\s*(?:em|para|in|:|-)?\\s*${YEAR_TOKEN}`,
  "i",
);
const DONE_PHRASE = new RegExp(`\\b(?:conclu[íi]d[oa]|conclus[ãa]o|formad[oa]|graduated|completed|finished|t[ée]rmino)\\s*(?:em|in|:|-)?\\s*${YEAR_TOKEN}`, "i");
const IN_PROGRESS_RE = /\b(cursando|em curso|em andamento|in progress|currently enrolled|currently|en curso|in corso|en cours|laufend)\b/;

function isEduPhrase(part: string): boolean {
  const f = fold(part);
  return IN_PROGRESS_RE.test(f) || START_PHRASE.test(part) || EXPECTED_PHRASE.test(part) || DONE_PHRASE.test(part) || /^(conclu\w*|completo|completed)$/.test(f);
}

/** "Instituição, Cidade/UF" → nome + local. */
function splitPlace(p: string): { name: string; city: string; state: string } {
  const idx = p.lastIndexOf(", ");
  if (idx > 0) {
    const loc = locationOf(p.slice(idx + 2));
    if (loc) return { name: p.slice(0, idx).trim(), ...loc };
  }
  const dash = p.split(/\s+[—–-]\s+/);
  if (dash.length > 1) {
    const loc = locationOf(dash[dash.length - 1]!);
    if (loc) return { name: dash.slice(0, -1).join(" — ").trim(), ...loc };
  }
  return { name: p.trim(), city: "", state: "" };
}

function educationFrom(e: Entry): EducationDraft {
  const header = [...e.header];
  const description = [...e.description];
  // Metadados logo abaixo do título ("Instituição, Cidade/UF · Cursando atualmente · início em 2024").
  if (header.length === 1 && description.length && META_SPLIT.test(description[0]!) && description[0]!.length <= 240) header.push(description.shift()!);
  const all = [...header, ...description, ...e.bullets].join(" · ");
  let statusHint: EducationDraft["status"] | null = null;
  header[0] = (header[0] ?? "")
    .replace(EDU_STATUS_SUFFIX, (_m, st: string) => {
      const f = fold(st);
      statusHint = /conclu|complet/.test(f) ? "COMPLETED" : /tranc|interromp/.test(f) ? "INTERRUPTED" : "IN_PROGRESS";
      return "";
    })
    .trim();

  let institution = "";
  let course = "";
  let city = "";
  let state = "";
  const metaIdx = header.findIndex((h, i) => i > 0 && META_SPLIT.test(h));
  if (metaIdx > 0) {
    for (const part of header[metaIdx]!.split(META_SPLIT)) {
      const piece = part.trim();
      if (!piece || isEduPhrase(piece) || institution) continue;
      ({ name: institution, city, state } = splitPlace(piece));
    }
    header.splice(metaIdx, 1);
    course = header[0] ?? "";
  } else {
    const [a, b] = header.length >= 2 ? [header[0]!, header[1]!] : splitPair(header[0] ?? "");
    if (b) {
      if (INSTITUTION_RE.test(fold(a)) && !INSTITUTION_RE.test(fold(b))) [institution, course] = [a, b];
      else [course, institution] = [a, b];
    } else if (INSTITUTION_RE.test(fold(a))) institution = a;
    else course = a;
    ({ name: institution, city, state } = institution ? splitPlace(institution) : { name: "", city: "", state: "" });
  }

  const level = educationLevel(`${course} ${institution} ${all}`);
  let degree = "";
  const dm = course.match(DEGREE_RE);
  if (dm) {
    degree = dm[1]!;
    course = dm[2]!.trim();
  }

  const p = e.period;
  let start = p?.start ?? null;
  let end = p?.current ? null : (p?.end ?? null);
  let expected = Boolean(p?.expected);
  const sm = all.match(START_PHRASE);
  if (sm && !start) start = parseDateToken(sm[1]!);
  const em = all.match(EXPECTED_PHRASE);
  if (em) {
    const d = parseDateToken(em[1]!);
    if (d && !end) {
      end = d;
      expected = true;
    }
  } else {
    const dn = all.match(DONE_PHRASE);
    if (dn && !end) end = parseDateToken(dn[1]!);
  }
  let status: EducationDraft["status"] = "COMPLETED";
  if (has(all, /\b(trancad\w*|interrompid\w*|incomplet\w*|unfinished|interrupted|abandonad\w*)\b/)) status = "INTERRUPTED";
  else if (statusHint === "IN_PROGRESS" || p?.current || expected || isFuture(end) || IN_PROGRESS_RE.test(fold(all))) status = "IN_PROGRESS";
  else if (statusHint === "COMPLETED") status = "COMPLETED";
  else if (!end && !start) status = has(all, /\b(conclu\w*|completed|graduated)\b/) ? "COMPLETED" : "IN_PROGRESS";
  const periodMatch = all.match(/(\d{1,2})\s*[ºo°ª]?\s*(ano|semestre|periodo|período|year|semester|anno|annee|année|semester)/i);
  const approx = Boolean((start && start.month === null) || (end && end.month === null));
  return {
    level,
    status,
    institution,
    degree,
    course: level === "MEDIO" && fold(course) === "ensino medio" ? "" : course,
    currentPeriod: periodMatch ? periodMatch[0] : "",
    city,
    state,
    startDate: toMonthValue(start),
    endDate: toMonthValue(end),
    description: description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: approx,
    source: [...e.raw, ...linksText(e.links)].join("\n"),
  };
}

const LIVE_RE = /\s*\((?:em produ[çc][ãa]o|no ar|online|publicado|live|in production|deployed)\)\s*/i;
const ROLE_RE =
  /\b(desenvolvedor\w*|developer|dev|l[íi]der|lead|designer|engenheir\w*|engineer|analista|analyst|autor\w*|author|mantenedor\w*|maintainer|contribu\w*|criador\w*|creator|fundador\w*|founder|programador\w*|programmer|tech lead|product owner|scrum master)\b/i;

function projectFrom(e: Entry): ProjectDraft {
  const header = [...e.header];
  const description = [...e.description];
  let technologies: string[] = [];
  const techIdx = header.findIndex((h, i) => i > 0 && techList(h));
  if (techIdx > 0) {
    technologies = techList(header[techIdx]!)!;
    header.splice(techIdx, 1);
  } else if (description.length && techList(description[0]!)) {
    technologies = techList(description.shift()!)!;
  }
  let name = header[0] ?? "";
  const second = header[1] ?? "";
  let role = second && !findUrls(second).length && second.length <= 120 ? second : "";
  if (!second) {
    const [a, b] = splitPair(name);
    if (b && ROLE_RE.test(b) && b.split(/\s+/).length <= 6) {
      name = a;
      role = b;
    }
  }
  const isLive = header.some((h) => LIVE_RE.test(h));
  name = name.replace(LIVE_RE, " ").replace(URL_RE, "").replace(/\s{2,}/g, " ").trim() || name;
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
    technologies: technologies.slice(0, 30),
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

/** Trecho que descreve o resultado (nível, nota, colocação) e não o emissor. */
function looksLikeDetail(s: string): boolean {
  const f = fold(s);
  return (
    /\b[abc][12]\b/.test(f) ||
    /\d+\s*\/\s*\d+|\d+\s*%/.test(f) ||
    /\b(nota|score|pontua\w*|proficien\w*|aprovad\w*|nivel|level|grade|medalha|medal|lugar|place|colocad\w*|finalista|finalist)\b/.test(f) ||
    /^\p{Ll}/u.test(s.trim())
  );
}

function certificationFrom(text: string, section: SectionKey, links: LinkRef[] = []): CertificationDraft {
  const hours = text.match(HOURS_RE);
  const period = findPeriod(text);
  let rest = stripPeriod(text, period);
  if (hours) rest = rest.replace(hours[0], " ");
  const urls = findUrls(rest);
  for (const u of urls) rest = rest.replace(u, " ");
  rest = rest.replace(/\(\s*\)/g, " ").replace(/\s{2,}/g, " ").replace(/[\s,;:–—|-]+$/g, "").trim();
  const parts = rest
    .split(/\s+(?:—|–|-|\||·|pela|pelo|by|from|por|emitido por|issued by|de la|von|par)\s+/i)
    .map((x) => x.replace(/^[,;:\s]+|[,;:\s]+$/g, "").trim())
    .filter(Boolean);
  const name = (parts[0] ?? rest).replace(/[,;:]$/, "").trim();
  const others = parts.slice(1);
  let issuer = others.filter((x) => !looksLikeDetail(x)).join(" — ");
  const description = others
    .filter(looksLikeDetail)
    .join(" — ")
    .replace(/[.\s]+$/, "");
  if (!issuer) issuer = issuerFromName(name);
  const kind: CertificationDraft["kind"] =
    section === "awards" ? (has(text, /\b(hackathon|olimpiada|competition|competicao|torneio)\b/) ? "COMPETITION" : "AWARD") : section === "courses" ? "COURSE" : "CERTIFICATION";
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
      return items.map((it) => {
        const c = certificationFrom(it, section);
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
  /^(excel|word|powerpoint|pacote office|office|microsoft office|google workspace|google sheets|planilhas|git|github|gitlab|figma|photoshop|illustrator|canva|jira|trello|notion|power bi|tableau|vs code|visual studio code|autocad|sap|wordpress|premiere|after effects|capcut|lightroom)$/;
const KNOWN_SOFT =
  /^(comunicacao|trabalho em equipe|lideranca|proatividade|organizacao|criatividade|resiliencia|empatia|responsabilidade|pontualidade|adaptabilidade|resolucao de problemas|pensamento critico|gestao do tempo|teamwork|communication|leadership|problem solving|critical thinking|time management|adaptability|creativity|trabajo en equipo|comunicacion|liderazgo|lavoro di squadra|comunicazione|travail en equipe|teamfahigkeit|kommunikationsfahigkeit)$/;

function skillCategory(name: string, group: string): SkillDraft["category"] {
  const n = fold(name).trim();
  const g = fold(group);
  if (KNOWN_SOFT.test(n) || /soft|comportament|interpessoa|pessoa|socio|personal|soziale|trasversal|transvers/.test(g)) return "SOFT";
  if (KNOWN_TOOLS.test(n) || /ferrament|tools|herramient|strument|outils|werkzeug|software/.test(g)) return "TOOL";
  if (KNOWN_TECH.test(n) || /tecnolog|technolog|linguage|programa|framework|lenguaje|linguaggi|langage|programmier/.test(g)) return "TECHNOLOGY";
  return "TECHNICAL";
}

const LEARNING_GROUP = /aprendendo|em desenvolvimento|estudando|em estudo|learning|currently learning|aprendiendo|in apprendimento|en apprentissage|lerne|in ausbildung/;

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
      const name = piece.replace(/\((?:aprendendo|em estudo|learning)\)/i, "").replace(/^[\s-–—]+|[\s.]+$/g, "").trim();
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
  [/\b(nativ[oa]|lingua materna|materna|native|mother tongue|lengua materna|madrelingua|lingua madre|langue maternelle|muttersprach\w*)\b/, "NATIVE"],
  [/\b(bilingue|bilingual|proficiente|proficient)\b/, "C2"],
  [/\b(intermediario avancado|upper intermediate|upper-intermediate|intermedio alto|intermedio avanzato)\b/, "B2"],
  [/\b(fluente|fluent|fluido|fluida|courant|fliessend|fließend|avancad[oa]|advanced|avanzad[oa]|avanzat[oa]|avance|fortgeschritten\w*|verhandlungssicher|excelente|excellent|ottimo)\b/, "C1"],
  [/\b(intermediari[oa]|intermediate|intermedi[oa]|intermediaire|mittelstufe|gute kenntnisse|conversacao|conversational|bom|good|buono)\b/, "B1"],
  [/\b(iniciante|beginner|principiante|debutant|anfanger)\b/, "A1"],
  [/\b(basico|basica|basic|elementar|elementary|base|elementare|notions|grundkenntnisse|grundlagen)\b/, "A2"],
];

function parseLanguages(lines: Line[]): LanguageDraft[] {
  const out: LanguageDraft[] = [];
  const seen = new Set<string>();
  const chunks = lines.flatMap((l) => l.text.split(/\s*[;|•·]\s*|\s{2,}|,\s+(?=\p{Lu})/u));
  for (const chunk of chunks) {
    const f = fold(chunk).trim();
    if (!f) continue;
    const hit = LANGUAGE_LOOKUP.find(([name]) => f.startsWith(name) || new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(f));
    if (!hit) continue;
    const code = hit[1];
    if (seen.has(code)) continue;
    seen.add(code);
    const cefr = chunk.match(/\b([ABC][12])\b/);
    let level: LanguageDraft["level"] = "";
    let levelSource: LanguageDraft["levelSource"] = "missing";
    if (cefr) {
      level = cefr[1] as LanguageDraft["level"];
      levelSource = "explicit";
    } else {
      for (const [re, lv] of LEVEL_WORDS) {
        if (re.test(f)) {
          level = lv;
          levelSource = lv === "NATIVE" ? "explicit" : "estimated";
          break;
        }
      }
    }
    out.push({ language: code, level, levelSource, source: chunk.trim() });
  }
  return out;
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

export function parseResumeText(raw: string): ParsedResume {
  const text = raw.slice(0, 60_000);
  const lines = toLines(text).slice(0, 2_000);
  const warnings: string[] = [];

  // 1. Seções
  type Section = HeadingInfo & { lines: Line[] };
  const sections: Section[] = [];
  const header: Line[] = [];
  let current: Section | null = null;
  for (const l of lines) {
    const info = headingInfo(l);
    if (info) {
      current = { ...info, lines: [] };
      sections.push(current);
    } else if (current) current.lines.push(l);
    else header.push(l);
  }
  const sectionsFound = [...new Set(sections.flatMap((s) => [s.key, ...s.also]))];
  if (!sections.length) warnings.push("Nenhum título de seção foi reconhecido. Os itens precisarão ser cadastrados manualmente a partir do texto não classificado.");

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
  for (const u of findUrls(fullText)) {
    if (/linkedin\.com/i.test(u) && !personal.linkedinUrl) personal.linkedinUrl = u;
    else if (/github\.com/i.test(u) && !personal.githubUrl) personal.githubUrl = u;
  }
  const headerUrls = findUrls(header.map((l) => l.text).join(" ")).filter((u) => !/linkedin\.com|github\.com/i.test(u));
  personal.websiteUrl = headerUrls[0] ?? "";
  // Links do cabeçalho com rótulo ("LinkedIn", "Portfólio") em vez do endereço escrito.
  for (const link of header.flatMap((l) => l.links ?? [])) {
    const k = linkKind(link);
    if (k === "linkedin" && !personal.linkedinUrl) personal.linkedinUrl = link.url;
    else if (k === "github" && !personal.githubUrl) personal.githubUrl = link.url;
    else if (k === "email" && !personal.contactEmail) personal.contactEmail = link.url.replace(/^mailto:/i, "").split("?")[0]!.toLowerCase();
    else if ((k === "site" || k === "repository") && !personal.websiteUrl) personal.websiteUrl = link.url;
  }

  let nameIdx = header.findIndex((l) => looksLikeName(l.text));
  if (nameIdx === -1 && header[0] && looksLikeName(header[0].text.split(/\s[|·–—-]\s/)[0] ?? "")) nameIdx = 0;
  if (nameIdx >= 0) personal.fullName = tidyName(header[nameIdx]!.text.split(/\s[|·–—-]\s/)[0]!.trim());
  header.forEach((l, i) => {
    if (i === nameIdx) return;
    const pieces = l.text.split(/\s*[|·•]\s*|\s{2,}/);
    let used = false;
    for (const piece of pieces) {
      const loc = locationOf(piece);
      if (loc && !personal.city) {
        personal.city = loc.city;
        personal.state = loc.state;
        used = true;
      }
    }
    if (isContactLine(l.text) || findUrls(l.text).length) used = true;
    if (!used && !personal.headline && i > nameIdx && l.text.length <= 160 && !/[.!?]$/.test(l.text)) {
      personal.headline = l.text;
      used = true;
    }
    if (!used && l.text.length > 160 && !personal.summary) {
      personal.summary = l.text;
      used = true;
    }
    if (!used) unclassified.push(l.text);
  });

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
        const paragraph = reflow(s.lines).map((l) => (l.bullet ? `• ${l.text}` : l.text)).join("\n");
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
        const { entries, preamble } = splitEntries(s.lines);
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
        for (const l of reflow(s.lines)) {
          const lang = languageLine(l, s.also);
          if (lang !== null) {
            const langs = parseLanguages([{ text: lang, bullet: false }]);
            if (langs.length) {
              result.languages.push(...langs);
              continue;
            }
          }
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
          const langs = m ? parseLanguages([{ text: l.text.slice(m[0].length), bullet: false }]) : [];
          if (langs.length) result.languages.push(...langs);
          else skillLines.push(l);
        }
        result.skills.push(...parseSkills(skillLines));
        break;
      }
      case "languages": {
        const langs = parseLanguages(s.lines);
        result.languages.push(...langs);
        if (!langs.length) unclassified.push(...s.lines.map((l) => l.text));
        break;
      }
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

  if ([...result.experiences, ...result.education, ...result.projects].some((i) => i.approximateDates))
    warnings.push("Algumas datas tinham apenas o ano: o mês foi preenchido como janeiro. Confirme antes de aplicar.");
  if (result.languages.some((l) => l.levelSource === "estimated"))
    warnings.push("Alguns níveis de idioma foram estimados a partir de palavras como “avançado” ou “intermediário”. Confirme o nível no QECR.");
  if (lines.length > 0 && lines.length < 6) warnings.push("Pouco texto foi extraído do arquivo.");
  return result;
}
