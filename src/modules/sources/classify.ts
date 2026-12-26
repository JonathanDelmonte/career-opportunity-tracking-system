import type { ContractType } from "@/generated/prisma/enums";
import { normalizeText } from "./text";

/**
 * Sinais extraídos do texto de cada vaga no momento em que ela entra no Farol.
 * São heurísticas transparentes: cada sinal mostra de onde veio, e a ausência de sinal
 * nunca é tratada como "não exige" — apenas como "não identificado".
 */

export const SENIORITIES = ["INTERN", "APPRENTICE", "TRAINEE", "JUNIOR", "MID", "SENIOR", "LEAD"] as const;
export type Seniority = (typeof SENIORITIES)[number];

export const SENIORITY_LABELS: Record<Seniority, string> = {
  INTERN: "Estágio",
  APPRENTICE: "Aprendiz",
  TRAINEE: "Trainee",
  JUNIOR: "Júnior",
  MID: "Pleno",
  SENIOR: "Sênior",
  LEAD: "Liderança",
};

const SENIORITY_RULES: [Seniority, RegExp][] = [
  ["APPRENTICE", /\b(jovem aprendiz|aprendiz|apprentice|apprenticeship|ausbildung|azubi|apprendista|apprentissage|alternance|alternant|alternante|larling)\b/],
  ["INTERN", /\b(intern|interns|internship|estagio|estagiario|estagiaria|praktikum|praktikant|praktikantin|werkstudent|werkstudentin|working student|stage|stagiaire|tirocinio|tirocinante|stagista|becario|becaria|practicas|pasantia|pasante|co op|praktikplats|praktik (inom|pa|hos|som))\b/],
  ["TRAINEE", /\b(trainee|graduate program|graduate programme|programa de trainee|graduate scheme)\b/],
  [
    "LEAD",
    /\b(lead|leader|tech lead|team lead|principal|staff( \w+)? (engineer|developer|scientist|designer|architect)|head of|head|director|diretor|diretora|vp|vice president|chief|gerente|engineering manager|teamleitung|teamleiter|abteilungsleiter|teamledare|gruppledare|\w{3,}chef)\b/,
  ],
  ["SENIOR", /\b(senior|sr|snr|iii|iv|experienced|berufserfahren|erfaren)\b/],
  ["JUNIOR", /\b(junior|jr|entry level|graduate|early career|new grad|young professional|einsteiger|berufseinsteiger|debutant|neolaureato|nyexaminerad)\b/],
  ["MID", /\b(pleno|mid|mid level|intermediate|ii)\b/],
];

/** Senioridade pelo título (o texto do anúncio costuma citar vários níveis e confundiria). */
export function detectSeniority(title: string, hints: readonly string[] = []): Seniority | null {
  const t = normalizeText(title);
  for (const [level, re] of SENIORITY_RULES) if (re.test(t)) return level;
  // "Software Engineer I" → júnior.
  if (/\b(engineer|developer|analyst|designer|scientist) i\b/.test(t)) return "JUNIOR";
  const h = normalizeText(hints.join(" "));
  if (/\b(entry level|junior|intern)\b/.test(h)) return /\bintern\b/.test(h) ? "INTERN" : "JUNIOR";
  if (/\b(senior|expert)\b/.test(h)) return "SENIOR";
  if (/\b(mid level|mid)\b/.test(h)) return "MID";
  if (/\b(lead|manager|executive|director)\b/.test(h)) return "LEAD";
  return null;
}

/**
 * Nível na escala que vários sistemas de vagas copiaram do LinkedIn, como pista de senioridade.
 * "Mid-Senior level" junta pleno e sênior e "Associate" varia de empresa para empresa: não dizem o nível.
 */
export function levelHints(...labels: (string | null | undefined)[]): string[] {
  return labels.map(normalizeText).flatMap((l) => (!l || /\b(mid senior|associate|not applicable|any)\b/.test(l) ? [] : [l === "internship" ? "intern" : l]));
}

export interface ContractGuess {
  contractType: ContractType | null;
  /** Texto curto em português para exibição ("Tempo integral", "Meio período"...). */
  employmentText: string | null;
}

const EMPLOYMENT_LABELS: [RegExp, string][] = [
  [/\b(full time|fulltime|full_time|tempo integral|vollzeit|temps plein|tempo pieno|jornada completa)\b/, "Tempo integral"],
  [/\b(part time|parttime|part_time|meio periodo|meio expediente|teilzeit|temps partiel|tempo parziale|media jornada)\b/, "Meio período"],
];

/** Bolsa de pesquisa ou de inovação: não é emprego nem estágio. */
const GRANT = "Bolsa";

/** Tipo de contrato a partir dos campos estruturados da fonte e do título. */
export function detectContract(fields: readonly (string | null | undefined)[], title: string, seniority: Seniority | null): ContractGuess {
  const raw = normalizeText(fields.filter(Boolean).join(" "));
  const t = normalizeText(title);
  const both = `${raw} ${t}`;
  let contractType: ContractType | null = null;

  if (seniority === "APPRENTICE" || /\b(apprenticeship|ausbildung|aprendiz)\b/.test(both)) contractType = "APPRENTICESHIP";
  else if (seniority === "INTERN" || /\b(internship|intern|praktikum|werkstudent|stage|estagio)\b/.test(raw)) contractType = "INTERNSHIP";
  else if (seniority === "TRAINEE" || /\btrainee\b/.test(raw)) contractType = "TRAINEE";
  else if (/\b(volunteer|voluntario|voluntaria|voluntariado|ehrenamt|ehrenamtlich|benevolat|volontariato)\b/.test(both)) contractType = "VOLUNTEER";
  else if (/\bclt\b/.test(both)) contractType = "CLT";
  else if (/\b(pj|pessoa juridica)\b/.test(both)) contractType = "PJ";
  else if (/\b(freelance|freelancer|freiberuflich|contractor|contract|freela|autonomo|independent contractor|1099)\b/.test(raw) || /\b(freelance|freelancer|contractor)\b/.test(t))
    contractType = "FREELANCE";
  else if (/\b(temporary|temporario|temporaria|temp|seasonal|zeitarbeit|interim|interinale)\b/.test(both)) contractType = "TEMPORARY";
  else if (/\b(befristet|befristeter|cdd|fixed term|tempo determinado|prazo determinado|tempo determinato)\b/.test(raw)) contractType = "FIXED_TERM";
  else if (/\b(unbefristet|unbefristeter|cdi|permanent|indeterminato|tempo indeterminado|efetivo)\b/.test(raw)) contractType = "PERMANENT";

  const hours = EMPLOYMENT_LABELS.filter(([re]) => re.test(raw)).map(([, label]) => label);
  if (!contractType && /\b(bolsa|bolsista)\b/.test(raw)) return { contractType, employmentText: GRANT };
  return { contractType, employmentText: hours.length > 1 ? "Tempo integral ou meio período" : (hours[0] ?? null) };
}

/** Categoria legal usada pelo motor de elegibilidade (src/modules/eligibility/minors.ts). */
export function detectCategory({ contractType, employmentText }: ContractGuess, seniority: Seniority | null) {
  if (contractType === "APPRENTICESHIP" || seniority === "APPRENTICE") return "APPRENTICESHIP" as const;
  if (contractType === "INTERNSHIP" || seniority === "INTERN") return "INTERNSHIP" as const;
  if (contractType === "TRAINEE" || seniority === "TRAINEE") return "TRAINEE" as const;
  if (contractType === "VOLUNTEER") return "VOLUNTEER" as const;
  if (contractType === "PJ" || contractType === "FREELANCE") return "FREELANCE_PJ" as const;
  if (employmentText === GRANT) return "SCHOLARSHIP" as const;
  return "EMPLOYMENT" as const;
}

// ───────────────────────────── Idioma do anúncio ─────────────────────────────

const STOPWORDS: Record<string, string[]> = {
  pt: ["voce", "nao", "sao", "com", "uma", "um", "para", "das", "dos", "os", "as", "em", "e", "nossa", "nosso", "tambem", "experiencia", "conhecimento", "conhecimentos", "vaga", "vagas", "trabalho", "trabalhar", "ou", "na", "no", "ao", "seu", "sua", "seus", "suas", "atividades", "requisitos", "beneficios", "empresa", "equipe", "como", "mais", "pelo", "pela", "desejavel", "diferencial", "salario"],
  es: ["usted", "con", "una", "para", "del", "los", "las", "nuestro", "nuestra", "tambien", "experiencia", "conocimiento", "trabajo", "el", "en", "y", "que", "su", "requisitos", "beneficios", "empresa", "equipo", "como", "mas", "por", "puesto", "ofrecemos"],
  en: ["the", "and", "you", "with", "our", "for", "are", "will", "your", "this", "that", "have", "experience", "team", "work", "we", "of", "to", "in", "is", "as", "on", "be", "or", "requirements", "about", "role"],
  de: ["und", "der", "die", "das", "mit", "fur", "wir", "sie", "ihre", "eine", "ein", "ist", "auf", "bei", "zu", "von", "den", "dem", "des", "erfahrung", "kenntnisse", "unser", "unsere", "aufgaben", "profil", "bieten", "nicht", "auch"],
  fr: ["et", "les", "des", "une", "pour", "avec", "vous", "nous", "est", "dans", "sur", "le", "la", "du", "au", "aux", "votre", "notre", "nos", "experience", "equipe", "poste", "profil", "missions", "pas", "plus", "qui"],
  it: ["e", "il", "la", "di", "che", "per", "con", "una", "un", "del", "della", "dei", "delle", "nel", "nella", "sono", "esperienza", "conoscenza", "lavoro", "nostro", "nostra", "requisiti", "offriamo", "azienda", "gli", "le", "anche"],
  // Só palavras que não existem iguais em dinamarquês e norueguês, que o Farol não identifica.
  sv: ["och", "att", "ar", "inte", "till", "ett", "fran", "som", "med", "arbeta", "arbetar", "arbetet", "arbetsuppgifter", "erfarenhet", "soker", "tjanst", "tjansten", "kunskap", "kunskaper", "inom", "samt", "aven", "dar", "nar", "dig", "dina", "ditt", "ska", "goda", "meriterande", "ansokan", "foretag", "utbildning"],
  nl: ["en", "de", "het", "een", "van", "voor", "met", "je", "jij", "wij", "ons", "onze", "zijn", "op", "te", "ervaring", "werk", "bij", "als", "niet", "ook", "kennis", "functie", "wat", "jouw"],
};

const STOP_SETS = Object.fromEntries(Object.entries(STOPWORDS).map(([k, v]) => [k, new Set(v)])) as Record<string, Set<string>>;

/** Idioma predominante do anúncio (pt, es, en, de, fr, it, sv, nl) ou null quando não há texto suficiente. */
export function detectLanguage(text: string | null | undefined): string | null {
  if (!text) return null;
  const words = normalizeText(text.slice(0, 4000)).split(" ");
  if (words.length < 12) return null;
  const scores: Record<string, number> = {};
  for (const w of words) for (const [lang, set] of Object.entries(STOP_SETS)) if (set.has(w)) scores[lang] = (scores[lang] ?? 0) + 1;
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  if (!first || first[1] < 6) return null;
  if (second && first[1] < second[1] * 1.3) return null;
  return first[0];
}

/**
 * Idioma mais provável de textos curtos, como as perguntas de um formulário. Menos rigoroso do que
 * `detectLanguage`: serve para escolher em que idioma responder, não para classificar a vaga.
 */
export function guessLanguage(text: string): string | null {
  const scores: Record<string, number> = {};
  for (const w of normalizeText(text.slice(0, 6000)).split(" ")) for (const [lang, set] of Object.entries(STOP_SETS)) if (set.has(w)) scores[lang] = (scores[lang] ?? 0) + 1;
  const [first, second] = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 2 && (!second || first[1] > second[1]) ? first[0] : null;
}

// ───────────────────────────── Idiomas exigidos ─────────────────────────────

const LANGUAGE_WORDS: Record<string, string[]> = {
  en: ["english", "ingles", "englisch", "anglais", "inglese", "engelska"],
  pt: ["portuguese", "portugues", "portugiesisch", "portugais", "portoghese", "portugisiska"],
  es: ["spanish", "espanhol", "espanol", "castellano", "spanisch", "espagnol", "spagnolo", "spanska"],
  de: ["german", "alemao", "aleman", "deutsch", "deutsche", "allemand", "tedesco", "tyska"],
  fr: ["french", "frances", "franzosisch", "francais", "francese", "franska"],
  it: ["italian", "italiano", "italiana", "italienisch", "italien", "italienne", "italienska"],
  sv: ["swedish", "sueco", "schwedisch", "suedois", "svedese", "svenska"],
  nl: ["dutch", "holandes", "neerlandes", "niederlandisch", "neerlandais", "olandese", "nederlands", "nederlandska"],
};

const WORD_TO_LANG = new Map<string, string>();
for (const [lang, words] of Object.entries(LANGUAGE_WORDS)) for (const w of words) WORD_TO_LANG.set(w, lang);
/** Idiomas citados num texto ("What is your English level?" → en). */
export function mentionedLanguages(text: string): string[] {
  const found = new Set<string>();
  for (const w of normalizeText(text).split(" ")) {
    const lang = WORD_TO_LANG.get(w) ?? WORD_TO_LANG.get(w.replace(/(kenntnisse|sprachkenntnisse)$/, ""));
    if (lang) found.add(lang);
  }
  return [...found];
}

const LANG_ALT = [...WORD_TO_LANG.keys()].sort((a, b) => b.length - a.length).join("|");

/** Níveis de exigência, do mais forte ao mais fraco. */
export type LanguageDemand = "NATIVE" | "FLUENT";

const NATIVE_WORDS = "native|nativo|nativa|muttersprache|muttersprachlich|langue maternelle|madrelingua|lengua materna|modersmal";
const FLUENT_WORDS =
  "fluent|fluency|fluently|proficient|proficiency|business level|business fluent|advanced|excellent|strong|professional working|full professional|c1|c2|b2|fluente|fluencia|avancado|avancada|dominio|fliessend|fliessende|verhandlungssicher|sehr gute|ausgezeichnete|courant|courante|excellente|maitrise|ottima|ottimo|ottime|buona conoscenza|ottima conoscenza|padronanza|avanzato|avanzata|excelente|nivel alto|alto nivel|flytande|obehindrat|obehindrade kunskaper|goda kunskaper|professionella kunskaper|god|beharskar|i tal och skrift";

const PATTERNS: RegExp[] = [
  // "fluent English", "fluência em inglês", "sehr gute Deutschkenntnisse", "ottima conoscenza della lingua inglese"
  new RegExp(`\\b(${NATIVE_WORDS}|${FLUENT_WORDS})\\b(?:\\s+(?:in|em|en|of|de|da|do|della|i|pa|bade|det|lingua|language|idioma|command of|knowledge of|conhecimento|conocimiento|spoken and written|written and spoken|verbal and written|written and verbal))*\\s+(${LANG_ALT})(kenntnisse)?\\b`, "g"),
  // "English (fluent)", "inglês fluente", "Deutsch C1", "English: C1"
  new RegExp(`\\b(${LANG_ALT})(?:kenntnisse)?\\b\\s*[:(\\-–]?\\s*(?:level\\s+|nivel\\s+|niveau\\s+)?(${NATIVE_WORDS}|${FLUENT_WORDS})\\b`, "g"),
  // "German-speaking", "French speaker", "falante de inglês", "hablante de alemán"
  new RegExp(`\\b(${LANG_ALT})\\s+(?:speaking|speaker|speakers)\\b`, "g"),
  new RegExp(`\\b(?:falante|falantes|hablante|hablantes)\\s+(?:de\\s+|nativo\\s+de\\s+|nativa\\s+de\\s+)?(${LANG_ALT})\\b`, "g"),
];

/** Idiomas que o anúncio pede explicitamente em nível alto (fluente/nativo). */
export function detectRequiredLanguages(text: string | null | undefined): { lang: string; demand: LanguageDemand }[] {
  if (!text) return [];
  const norm = normalizeText(text.slice(0, 12000)).replace(/\b(\w+)kenntnissen\b/g, "$1kenntnisse");
  const found = new Map<string, LanguageDemand>();
  for (const re of PATTERNS) {
    re.lastIndex = 0;
    for (const m of norm.matchAll(re)) {
      const tokens = m.slice(1).filter(Boolean) as string[];
      const langWord = tokens.find((t) => WORD_TO_LANG.has(t));
      if (!langWord) continue;
      const lang = WORD_TO_LANG.get(langWord)!;
      const native = tokens.some((t) => new RegExp(`^(${NATIVE_WORDS})$`).test(t));
      const demand: LanguageDemand = native ? "NATIVE" : "FLUENT";
      if (found.get(lang) !== "NATIVE") found.set(lang, demand);
    }
  }
  return [...found.entries()].map(([lang, demand]) => ({ lang, demand }));
}

// ───────────────────────────── Visto e autorização de trabalho ─────────────────────────────

const NO_SPONSORSHIP =
  /\b(no visa sponsorship|not able to sponsor|unable to sponsor|cannot sponsor|can not sponsor|do not sponsor|does not sponsor|will not sponsor|won t sponsor|not offer visa sponsorship|not provide visa sponsorship|without sponsorship|without visa sponsorship|sponsorship is not available|sponsorship not available|no sponsorship|must be authorized to work|must be legally authorized|must have the right to work|must already have the right to work|existing right to work|nao oferecemos patrocinio|sem patrocinio de visto|keine visa|kein visum|arbeitserlaubnis erforderlich|giltigt arbetstillstand)\b/;
const SPONSORSHIP =
  /\b(visa sponsorship|sponsor visas|sponsor your visa|sponsorship available|we sponsor|will sponsor|visa support|visa assistance|help with your visa|work permit support|patrocinio de visto|apoio com visto|visum unterstutzung|unterstutzung beim visum)\b/g;
/** Negação logo antes da menção ("we do not provide visa assistance", "sem apoio com visto"). */
const NEGATION = /\b(no|not|never|without|cannot|unable|don t|doesn t|won t|isn t|nao|sem|nenhum|nenhuma|kein|keine|keinen|nicht|ohne)\b/;

/** true = anuncia patrocínio/apoio de visto; false = diz que não oferece ou exige autorização prévia; null = não informa. */
export function detectVisaSponsorship(text: string | null | undefined, explicit?: boolean | null): boolean | null {
  if (typeof explicit === "boolean") return explicit;
  if (!text) return null;
  const norm = normalizeText(text.slice(0, 15000));
  if (NO_SPONSORSHIP.test(norm)) return false;
  let offered = false;
  for (const m of norm.matchAll(SPONSORSHIP)) {
    const before = norm.slice(Math.max(0, m.index - 60), m.index).split(" ").slice(-5).join(" ");
    if (NEGATION.test(before)) return false;
    offered = true;
  }
  return offered ? true : null;
}

// ───────────────────────────── Restrições relevantes para menores ─────────────────────────────

export const POSTING_RESTRICTIONS = ["ADULT_ONLY", "NIGHT", "HAZARD", "DRIVING"] as const;
export type PostingRestriction = (typeof POSTING_RESTRICTIONS)[number];

const RESTRICTION_RULES: [PostingRestriction, RegExp][] = [
  [
    "ADULT_ONLY",
    /\b(18 anos ou mais|maior de 18|maiores de 18|maioridade|acima de 18 anos|idade minima de 18|must be 18|must be at least 18|at least 18 years|18 years of age or older|18 years or older|over 18|aged 18 or over|mindestens 18|volljahrig|volljahrigkeit|maggiorenne|maggiore eta|mayor de edad|mayores de 18|avoir 18 ans|fyllt 18|fylld 18|minst 18 ar)\b|\s18\+/,
  ],
  [
    "NIGHT",
    /\b(trabalho noturno|turno noturno|turno da noite|periodo noturno|horario noturno|escala noturna|madrugada|night shift|night shifts|overnight shift|overnight shifts|graveyard shift|nachtschicht|nachtschichten|nachtarbeit|travail de nuit|poste de nuit|turno notturno|lavoro notturno|turno de noche|trabajo nocturno|nattarbete|nattskift)\b/,
  ],
  [
    "HAZARD",
    /\b(periculosidade|insalubridade|insalubre|trabalho em altura|nr 35|nr35|nr 10|nr10|alta tensao|explosivos|produtos quimicos perigosos|hazardous materials|hazmat|heavy machinery|forklift|empilhadeira|working at heights|high voltage|gefahrstoffe|gefahrgut|stapler|travail en hauteur|lavori in quota|carrello elevatore|trabajo en altura|carretilla elevadora|truckkort|farligt gods)\b/,
  ],
  [
    "DRIVING",
    /\b(cnh|carteira de motorista|carteira nacional de habilitacao|habilitacao categoria|driver s license|drivers license|driving licence|driving license|valid driver|fuhrerschein|permis de conduire|patente di guida|patente b|carnet de conducir|licencia de conducir|korkort)\b/,
  ],
];

/** "Cursando o ensino médio no turno da noite" fala do estudo, e não do horário de trabalho. */
const STUDYING = /\b(cursando|cursar|curse|estudando|estudar|estude|matriculad[oa]s?|aulas?)\b/;
const WORKING = /\b(trabalh\w*|disponib\w*|escalas?|jornada|plant(ao|oes)|atuar)\b/;
const aboutStudies = (sentence: string) => STUDYING.test(sentence) && !WORKING.test(sentence);

/** Restrições do anúncio que importam para perfis menores de idade. */
export function detectRestrictions(text: string | null | undefined): PostingRestriction[] {
  if (!text) return [];
  const norm = ` ${normalizeText(text.slice(0, 15000)).replace(/18 \+/g, "18+")} `;
  return RESTRICTION_RULES.filter(([kind, re]) => {
    if (!re.test(norm)) return false;
    return kind !== "NIGHT" || text.slice(0, 15000).split(/[\n.;•]/).some((s) => ((sentence) => !aboutStudies(sentence) && re.test(sentence))(normalizeText(s)));
  }).map(([kind]) => kind);
}
