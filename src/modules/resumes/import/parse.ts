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
import { findPeriod, fold, isApproximate, isFuture, stripPeriod, toMonthValue, type ParsedPeriod } from "./dates";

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

export interface ExperienceDraft {
  type: "EMPLOYMENT" | "INTERNSHIP" | "APPRENTICESHIP" | "FREELANCE" | "VOLUNTEER" | "EXTRACURRICULAR" | "RESEARCH" | "OTHER";
  workMode: "" | "ONSITE" | "HYBRID" | "REMOTE";
  title: string;
  organization: string;
  location: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  description: string;
  highlights: string[];
  approximateDates: boolean;
  source: string;
}

export interface EducationDraft {
  level: "FUNDAMENTAL" | "MEDIO" | "TECNICO" | "TECNOLOGO" | "GRADUACAO" | "POS_GRADUACAO" | "MESTRADO" | "DOUTORADO" | "CURSO_LIVRE" | "OUTRO";
  status: "IN_PROGRESS" | "COMPLETED" | "INTERRUPTED" | "PLANNED";
  institution: string;
  course: string;
  currentPeriod: string;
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
}

const BULLET_RE = /^\s*(?:[•·▪◦●○■□➢➤►▶✓✔‣⁃∙*]|[-–—](?=\s))\s*/;

export function toLines(raw: string): Line[] {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/\u00ad/g, "")
    .split("\n")
    .map((l) => l.replace(/\t+/g, "  ").replace(/[ ]{2,}/g, "  ").trim())
    .filter((l) => l.length > 0)
    .map((l) => {
      const bullet = BULLET_RE.test(l) && l.replace(BULLET_RE, "").length > 0;
      const text = (bullet ? l.replace(BULLET_RE, "") : l).replace(/\s{2,}/g, " ").trim();
      return { text, bullet };
    })
    .filter((l) => l.text.length > 0);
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

export function headingKey(line: Line): SectionKey | null {
  if (line.bullet || line.text.length > 60) return null;
  const n = normalizeHeading(line.text);
  const direct = HEADING_MAP.get(n);
  if (direct) return direct;
  // Títulos com letras espaçadas ("E X P E R I Ê N C I A", "RESU MO").
  const compact = n.replace(/[\s&'-]/g, "");
  if (compact.length >= 4) return HEADING_MAP_NOSPACE.get(compact) ?? null;
  return null;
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

export function splitEntries(lines: Line[]): { entries: Entry[]; preamble: string[] } {
  const anchors = lines.map((l, i) => ({ i, p: anchorPeriod(l) })).filter((a) => a.p !== null) as { i: number; p: ParsedPeriod }[];
  if (!anchors.length) return splitWithoutDates(lines);

  type Draft = { start: number; anchor: number; header: string[]; period: ParsedPeriod; headerAfter: boolean };
  const drafts: Draft[] = [];
  let boundary = -1;
  for (const { i, p } of anchors) {
    const rest = stripPeriod(lines[i]!.text, p);
    if (rest.length >= 2) {
      drafts.push({ start: i, anchor: i, header: [rest], period: p, headerAfter: false });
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
      current = { entry: { header: [l.text], period: null, description: [], bullets: [], urls: [], raw: [l.text] }, body: [] };
    } else if (current && headerLike && current.body.length === 0) {
      current.entry.header.push(l.text);
      current.entry.raw.push(l.text);
    } else if (current) {
      current.body.push(l);
    } else {
      current = { entry: { header: [], period: null, description: [], bullets: [], urls: [], raw: [] }, body: [l] };
    }
  }
  flush();
  return { entries, preamble: [] };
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

function experienceFrom(e: Entry, section: SectionKey): ExperienceDraft {
  let title = "";
  let organization = "";
  let location = "";
  if (e.header.length >= 2) {
    [title, organization] = [e.header[0]!, e.header[1]!];
    const [t2, o2] = splitPair(title);
    if (o2 && !organization) [title, organization] = [t2, o2];
  } else if (e.header.length === 1) {
    [title, organization] = splitPair(e.header[0]!);
  }
  // "Empresa X — Juiz de Fora, MG"
  const orgParts = organization.split(/\s+(?:—|–|-|\||·)\s+/);
  if (orgParts.length > 1 && locationOf(orgParts[orgParts.length - 1]!)) {
    location = orgParts.pop()!;
    organization = orgParts.join(" — ");
  }
  const all = [title, organization, ...e.description, ...e.bullets].join(" ");
  let type: ExperienceDraft["type"] =
    section === "volunteering" ? "VOLUNTEER" : section === "activities" ? "EXTRACURRICULAR" : "EMPLOYMENT";
  const tf = `${title} ${organization}`;
  if (has(tf, /\b(estagi\w*|intern(ship)?|practicas|tirocin\w*|stagiaire|praktik\w*|trainee)\b/)) type = "INTERNSHIP";
  else if (has(tf, /\b(jovem aprendiz|aprendiz\w*|apprentice\w*|apprendist\w*|apprenti\w*|azubi|auszubildende\w*)\b/)) type = "APPRENTICESHIP";
  else if (has(tf, /\b(freela\w*|freelanc\w*|autonom\w*|self-employed)\b/)) type = "FREELANCE";
  else if (has(tf, /\b(voluntari\w*|volunteer\w*|volontari\w*|benevol\w*|ehrenamt\w*)\b/)) type = "VOLUNTEER";
  else if (has(tf, /\b(pesquisa\w*|iniciacao cientifica|research\w*|investigacion|ricerca|recherche|forschung)\b/)) type = "RESEARCH";
  else if (has(tf, /\b(monitor\w*|extracurricular\w*)\b/)) type = "EXTRACURRICULAR";
  const workMode: ExperienceDraft["workMode"] = has(all, /\b(remoto|remote|home office|teletrabalho|da remoto|teletravail|fernarbeit)\b/)
    ? "REMOTE"
    : has(all, /\b(hibrido|hybrid|ibrido|hybride)\b/)
      ? "HYBRID"
      : has(all, /\b(presencial|on-site|onsite|in sede|sur site|vor ort)\b/)
        ? "ONSITE"
        : "";
  const p = e.period;
  return {
    type,
    workMode,
    title,
    organization,
    location,
    startDate: toMonthValue(p?.start ?? null),
    endDate: p?.current ? "" : toMonthValue(p?.end ?? null),
    isCurrent: Boolean(p?.current),
    description: e.description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: isApproximate(p),
    source: e.raw.join("\n"),
  };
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

function educationFrom(e: Entry): EducationDraft {
  let institution = "";
  let course = "";
  const [a, b] = e.header.length >= 2 ? [e.header[0]!, e.header[1]!] : splitPair(e.header[0] ?? "");
  if (b) {
    if (INSTITUTION_RE.test(fold(a)) && !INSTITUTION_RE.test(fold(b))) [institution, course] = [a, b];
    else [course, institution] = [a, b];
  } else if (INSTITUTION_RE.test(fold(a))) institution = a;
  else course = a;
  const all = [a, b, ...e.description, ...e.bullets].join(" ");
  const level = educationLevel(`${course} ${institution} ${all}`);
  const p = e.period;
  let status: EducationDraft["status"] = "COMPLETED";
  if (has(all, /\b(trancad\w*|interrompid\w*|incomplet\w*|unfinished|interrupted|abandonad\w*)\b/)) status = "INTERRUPTED";
  else if (p?.current || p?.expected || isFuture(p?.end ?? null) || has(all, /\b(cursando|em andamento|in progress|currently|en curso|in corso|en cours|laufend)\b/))
    status = "IN_PROGRESS";
  else if (!p?.end && !p?.start) status = has(all, /\b(conclu\w*|completed|graduated)\b/) ? "COMPLETED" : "IN_PROGRESS";
  const periodMatch = all.match(/(\d{1,2})\s*[ºo°ª]?\s*(ano|semestre|periodo|período|year|semester|anno|annee|année|semester)/i);
  // Período "fim" de uma formação em andamento é a previsão de conclusão.
  return {
    level,
    status,
    institution,
    course: level === "MEDIO" && fold(course) === "ensino medio" ? "" : course,
    currentPeriod: periodMatch ? periodMatch[0] : "",
    startDate: toMonthValue(p?.start ?? null),
    endDate: p?.current ? "" : toMonthValue(p?.end ?? null),
    description: e.description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: isApproximate(p),
    source: e.raw.join("\n"),
  };
}

function projectFrom(e: Entry): ProjectDraft {
  const [name, second] = e.header.length >= 2 ? [e.header[0]!, e.header[1]!] : splitPair(e.header[0] ?? "");
  const urls = [...e.urls, ...findUrls([name, second].join(" "))];
  const repo = urls.find((u) => /github\.com|gitlab\.com|bitbucket\.org/i.test(u)) ?? "";
  const url = urls.find((u) => u !== repo) ?? "";
  const all = [name, second, ...e.description, ...e.bullets].join(" ");
  let kind: ProjectDraft["kind"] = "PERSONAL";
  if (has(all, /\b(tcc|academico|academic|universidade|faculdade|university|escola|school|trabalho de conclusao)\b/)) kind = "ACADEMIC";
  if (has(all, /\b(open source|open-source|codigo aberto)\b/)) kind = "OPEN_SOURCE";
  if (has(all, /\b(hackathon|competicao|olimpiada|competition|torneio|maratona)\b/)) kind = "COMPETITION";
  if (has(all, /\b(voluntari\w*|volunteer\w*)\b/)) kind = "VOLUNTEER";
  const p = e.period;
  const role = second && !findUrls(second).length && second.length <= 120 ? second : "";
  return {
    kind,
    name: name.replace(URL_RE, "").trim() || name,
    role,
    url,
    repositoryUrl: repo,
    startDate: toMonthValue(p?.start ?? null),
    endDate: p?.current ? "" : toMonthValue(p?.end ?? null),
    isOngoing: Boolean(p?.current),
    description: e.description.join("\n"),
    highlights: e.bullets.slice(0, 25),
    approximateDates: isApproximate(p),
    source: e.raw.join("\n"),
  };
}

const HOURS_RE = /\(?\b(\d{1,4})\s*(?:h\b|hrs?\b|horas\b|hours\b|ore\b|heures\b|stunden\b|std\.?)\)?/i;

function certificationFrom(text: string, section: SectionKey): CertificationDraft {
  const hours = text.match(HOURS_RE);
  const period = findPeriod(text);
  let rest = stripPeriod(text, period);
  if (hours) rest = rest.replace(hours[0], " ");
  const urls = findUrls(rest);
  for (const u of urls) rest = rest.replace(u, " ");
  rest = rest.replace(/\(\s*\)/g, " ").replace(/\s{2,}/g, " ").replace(/[\s,;:–—|-]+$/g, "").trim();
  const by = rest.split(/\s+(?:—|–|-|\||·|pela|pelo|by|from|por|emitido por|issued by|de la|von|par)\s+/i);
  const name = (by[0] ?? rest).replace(/[,;:]$/, "").trim();
  const issuer = by.slice(1).join(" — ").replace(/^[,;:\s]+|[,;:\s]+$/g, "").trim();
  const kind: CertificationDraft["kind"] =
    section === "awards" ? (has(text, /\b(hackathon|olimpiada|competition|competicao|torneio)\b/) ? "COMPETITION" : "AWARD") : section === "courses" ? "COURSE" : "CERTIFICATION";
  const date = period?.end ?? period?.start ?? null;
  return {
    kind,
    name,
    issuer,
    issueDate: toMonthValue(date),
    workloadHours: hours ? Number(hours[1]) : null,
    credentialUrl: urls[0] ?? "",
    approximateDates: Boolean(date && date.month === null),
    source: text,
  };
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

// ───────────────────────── Orquestração ─────────────────────────

export function parseResumeText(raw: string): ParsedResume {
  const text = raw.slice(0, 60_000);
  const lines = toLines(text).slice(0, 2_000);
  const warnings: string[] = [];

  // 1. Seções
  const sections: { key: SectionKey; lines: Line[] }[] = [];
  const header: Line[] = [];
  let current: { key: SectionKey; lines: Line[] } | null = null;
  for (const l of lines) {
    const key = headingKey(l);
    if (key) {
      current = { key, lines: [] };
      sections.push(current);
    } else if (current) current.lines.push(l);
    else header.push(l);
  }
  const sectionsFound = [...new Set(sections.map((s) => s.key))];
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
      case "experience":
      case "volunteering":
      case "activities": {
        const { entries, preamble } = splitEntries(s.lines);
        unclassified.push(...preamble);
        for (const e of entries) {
          if (!e.header.length && !e.period) {
            unclassified.push(...e.raw);
            continue;
          }
          result.experiences.push(experienceFrom(e, s.key));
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
          const c = certificationFrom(l.text, s.key);
          if (c.name.length >= 3) result.certifications.push(c);
          else unclassified.push(l.text);
        }
        break;
      }
      case "skills":
        result.skills.push(...parseSkills(s.lines));
        break;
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
