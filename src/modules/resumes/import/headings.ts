/** Títulos de seção de currículos (pt, en, es, it, fr, de): "Experiência profissional", "Languages"… */
import { fold } from "./dates";
import { isUpper, wordCount } from "./shape";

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
  | "personal"
  | "ignored";

type HeadingLine = { text: string; bullet?: boolean };

const HEADINGS: Record<SectionKey, string[]> = {
  summary: [
    "resumo", "resumo profissional", "perfil", "perfil profissional", "sobre mim", "sobre", "objetivo", "objetivos",
    "objetivo profissional", "apresentacao", "summary", "professional summary", "profile", "professional profile", "about",
    "about me", "objective", "career objective", "resumen", "resumen profesional", "perfil profesional", "sobre mi",
    "objetivo profesional", "profilo", "profilo professionale", "sommario", "riepilogo", "chi sono", "obiettivo",
    "obiettivo professionale", "profil", "profil professionnel", "a propos", "a propos de moi", "objectif", "resume",
    "zusammenfassung", "uber mich", "kurzprofil", "berufsziel", "personliches profil", "quem sou", "quem sou eu", "mini curriculo",
    "cargo pretendido", "cargo desejado", "vaga pretendida", "area de interesse", "areas de interesse", "area de atuacao", "areas de atuacao",
  ],
  experience: [
    "experiencia", "experiencias", "experiencia profissional", "experiencias profissionais", "historico profissional",
    "atuacao profissional", "experiencia de trabalho", "experience", "experiences", "work experience", "professional experience",
    "employment", "employment history", "work history", "career history", "experiencia laboral", "experiencia profesional",
    "esperienza", "esperienze", "esperienza professionale", "esperienze professionali", "esperienze lavorative",
    "esperienza lavorativa", "experience professionnelle", "experiences professionnelles", "parcours professionnel",
    "berufserfahrung", "berufliche erfahrung", "praxiserfahrung", "erfahrung", "werdegang", "beruflicher werdegang",
    "vida profissional", "emprego atual", "trabalhos anteriores", "trabalhos realizados", "vinculos empregaticios",
  ],
  education: [
    "formacao", "formacao academica", "formacao escolar", "educacao", "escolaridade", "historico academico", "education",
    "academic background", "academic history", "formacion", "formacion academica", "educacion", "estudios", "istruzione",
    "formazione", "istruzione e formazione", "titoli di studio", "formation", "formations", "parcours academique", "etudes",
    "ausbildung", "bildung", "schulbildung", "akademischer werdegang", "bildungsweg", "studium", "schulische ausbildung",
    "historico escolar", "historico educacional",
  ],
  skills: [
    "competencias", "competencias tecnicas", "habilidades", "habilidades tecnicas", "conhecimentos", "conhecimentos tecnicos",
    "ferramentas", "tecnologias", "skills", "technical skills", "core skills", "key skills", "competencies", "tools",
    "technologies", "hard skills", "soft skills", "skills & tools", "skills and tools", "aptitudes", "conocimientos",
    "competenze", "competenze tecniche", "capacita", "conoscenze", "competences", "competences techniques", "savoir faire",
    "outils", "kenntnisse", "fahigkeiten", "fachkenntnisse", "it kenntnisse", "edv kenntnisse", "kompetenzen",
    "competencias e habilidades", "habilidades e competencias", "principais competencias", "top skills", "principales aptitudes",
    "competenze principali", "pontos fortes",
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
    "proyectos", "progetti", "projets", "projekte", "trabalhos academicos",
  ],
  volunteering: [
    "voluntariado", "trabalho voluntario", "experiencia voluntaria", "volunteering", "volunteer experience", "volunteer work",
    "volontariato", "benevolat", "engagement benevole", "ehrenamt", "ehrenamtliches engagement", "ehrenamtliche tatigkeit",
    "trabalho social", "acoes sociais",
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
    "activites extrascolaires", "aktivitaten", "ausserschulische aktivitaten", "außerschulische aktivitaten", "extracurriculars", "participacoes em eventos", "outras atividades",
  ],
  personal: [
    "dados pessoais", "informacoes pessoais", "informacoes de contato", "dados de contato", "contato", "contatos", "identificacao",
    "personal information", "personal details", "contact", "contact information", "datos personales", "contacto", "dati personali", "contatti",
    "coordonnees", "personliche daten", "kontakt", "redes sociais", "informacoes para contato",
  ],
  ignored: [
    "referencias", "references", "interesses", "interests", "hobbies", "informacoes adicionais", "additional information",
    "intereses", "interessi", "centres d'interet", "interessen", "hobbys", "publicacoes", "publications", "producao academica",
    "producao cientifica", "coursework", "relevant coursework",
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

/**
 * Palavras que formam um título com os complementos de sempre: "Experiências anteriores", "Outros cursos".
 * "Atividades" fica de fora: "Principais atividades" é a lista de um emprego, e não uma seção.
 */
const NOUNS = new Map<string, SectionKey>(
  (
    [
      ["summary", "resumo sintese perfil objetivo objetivos"],
      ["experience", "experiencia experiencias empregos estagios carreira trajetoria experience internships"],
      ["education", "formacao escolaridade instrucao education"],
      ["skills", "competencia competencias habilidade habilidades conhecimento conhecimentos ferramentas tecnologias softwares linguagens aptidoes skills"],
      ["languages", "idiomas linguas languages"],
      ["courses", "cursos treinamentos capacitacao capacitacoes aperfeicoamento qualificacao qualificacoes workshops"],
      ["certifications", "certificacoes certificados licencas"],
      ["projects", "projetos projects"],
      ["volunteering", "voluntariado voluntario voluntaria voluntarios voluntarias volunteer"],
      ["awards", "premios premiacoes conquistas reconhecimentos honrarias"],
      ["activities", "eventos palestras congressos seminarios"],
      ["personal", "dados contato contatos"],
      ["ignored", "referencias interesses informacoes publicacoes artigos"],
    ] as [SectionKey, string][]
  ).flatMap(([key, words]) => words.split(" ").map((w): [string, SectionKey] => [w, key])),
);
const COMPLEMENTS = new Set(
  (
    "de da do das dos em no na para com minha minhas meu meus outra outras outro outros principal principais ultima ultimas ultimo ultimos " +
    "demais breve profissional profissionais pessoal pessoais academica academicas academico academicos tecnica tecnicas tecnico tecnicos " +
    "escolar escolares educacional complementar complementares adicional adicionais relevante relevantes anterior anteriores atual internacional " +
    "especifica especificas especifico especificos geral gerais comportamental comportamentais interpessoal interpessoais socioemocionais " +
    "linguisticas desenvolvidos realizados realizadas concluidos publicados extracurricular extracurriculares livres profissionalizantes destaque " +
    "nivel grau historico carreira informatica programacao estrangeiro estrangeiros estrangeira estrangeiras trabalho trabalhos estagio " +
    "relevant professional technical personal additional key core selected other previous research leadership"
  ).split(" "),
);

/** Também são palavras comuns: só são título em maiúsculas ou com dois-pontos. */
const LOUD_ONLY = new Map<string, SectionKey>([
  ["informatica", "skills"],
  ["caracteristicas", "skills"],
  ["caracteristicas pessoais", "skills"],
  ["qualidades", "skills"],
  ["stack", "skills"],
  ["disponibilidade", "ignored"],
  ["disponibilidade de horario", "ignored"],
  ["pretensao salarial", "ignored"],
  ["observacoes", "ignored"],
]);

function sectionOf(title: string): SectionKey | null {
  const exact = HEADING_MAP.get(title);
  if (exact) return exact;
  const words = title.split(" ");
  if (words.length > 6 || !words.every((w) => NOUNS.has(w) || COMPLEMENTS.has(w))) return null;
  const keys = words.flatMap((w) => NOUNS.get(w) ?? []);
  return keys.find((k) => k === "volunteering" || k === "languages") ?? keys[0] ?? null;
}

/** "1. ", "2) ", "III – " ou "a) " antes do título. */
const NUMBERING = /^(?:(?:\d{1,2}|[ivx]{1,4})\s*[.)ºª°:–—-]|[a-z]\))+\s*/i;
/** Marcador, ícone, traço ou sublinhado em volta do título. */
const DECOR = "[\\s\\p{S}\\p{Co}\\p{Pd}•·.:;_*#]+";
const BEFORE = new RegExp(`^${DECOR}`, "u");
const AFTER = new RegExp(`${DECOR}$`, "u");

const bareTitle = (text: string): string => text.replace(BEFORE, "").replace(NUMBERING, "").replace(AFTER, "");

function normalizeHeading(text: string): string {
  return fold(bareTitle(text))
    .replace(/\((?:s|is|es)\)/g, "") // "Experiência(s) profissional(is)"
    .replace(/[´ˆ˜¨¸`]/g, "")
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

export function headingInfo(line: HeadingLine): HeadingInfo | null {
  if (line.bullet || line.text.length > 70) return null;
  const raw = bareTitle(line.text);
  const n = normalizeHeading(line.text);
  if (!n) return null;
  const isLoud = isUpper(raw) || /:\s*$/.test(line.text);
  // Em "Qualificações", cursos e idiomas costumam vir juntos.
  const also: SectionKey[] = /\bqualificac/.test(n) ? ["languages"] : [];
  const direct = sectionOf(n) ?? (isLoud ? LOUD_ONLY.get(n) : undefined);
  if (direct) return { key: direct, qualifier: "", also: direct === "courses" ? also : [] };
  const plain = !/\d/.test(raw) && !/[.;!?,]/.test(raw) && wordCount(raw) <= 8;
  if (plain) {
    // "EXPERIÊNCIA — PROJETO DE EXTENSÃO UNIVERSITÁRIA"
    const dash = raw.match(/^(.{3,40}?)\s+[—–-]\s+(.{2,60})$/);
    if (dash) {
      const k = sectionOf(normalizeHeading(dash[1]!));
      if (k && (isUpper(raw) || wordCount(raw) <= 5)) return { key: k, qualifier: dash[2]!.trim(), also: [] };
    }
    // "CERTIFICAÇÕES & IDIOMAS", "Atividades e diferenciais"
    const parts = n.split(/\s+(?:&|\+|e|and|y|und|et|ed)\s+/);
    if (parts.length >= 2 && parts.length <= 3) {
      const keys = parts.map((part) => sectionOf(part.trim()));
      if (keys[0] && keys.every((k, i) => k !== null || wordCount(parts[i]!) <= 2))
        return { key: keys[0], qualifier: "", also: [...new Set([...keys, ...also])].filter((k): k is SectionKey => k !== null && k !== keys[0]) };
    }
    // "EXPERIÊNCIA NA ÁREA ADMINISTRATIVA"
    if (isUpper(raw) && /^experiencias? (?:n[ao]|em) /.test(n)) return { key: "experience", qualifier: "", also: [] };
  }
  // Títulos com letras espaçadas ("E X P E R I Ê N C I A", "RESU MO").
  const compact = n.replace(/[\s&'-]/g, "");
  if (compact.length >= 4) {
    const k = HEADING_MAP_NOSPACE.get(compact);
    if (k) return { key: k, qualifier: "", also: [] };
  }
  return null;
}

export function headingKey(line: HeadingLine): SectionKey | null {
  return headingInfo(line)?.key ?? null;
}
