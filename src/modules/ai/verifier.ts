import {
  DICTIONARY,
  LEVEL_RANK,
  MODEST_LEVELS,
  adHocTerm,
  claimsMastery,
  languageClaims,
  mentions,
  normalizeText,
  numbersIn,
  seniorityLevels,
  splitSentences,
  type TermDef,
} from "./lexicon";

/**
 * Verificador de fidelidade: confere, frase por frase, o que a IA escreveu contra o perfil.
 * Uma frase sai do documento quando:
 *  - cita tecnologia, ferramenta ou certificação que não está no perfil (num destaque de uma
 *    experiência, que não está naquela experiência);
 *  - traz um número que não aparece no perfil (resultados, anos, quantidades);
 *  - afirma domínio de uma competência marcada como "em desenvolvimento";
 *  - sobe o nível do cargo (sênior, líder, especialista) além do que os cargos do perfil dizem;
 *  - afirma um idioma, ou um nível de idioma, que o perfil não tem.
 * O que sai fica registrado com o motivo, para a pessoa ver.
 */

export interface FidelityItem {
  id: string;
  kind: "experience" | "project" | "education" | "certification";
  title: string;
  /** Tudo o que o perfil diz sobre o item: título, organização, descrição, destaques, tecnologias, competências ligadas, anos. */
  text: string;
  educationLevel?: string;
}

export interface FidelityProfile {
  items: Map<string, FidelityItem>;
  /** Todo o texto profissional do perfil. */
  text: string;
  skills: { name: string; status: string }[];
  /** Idiomas do perfil (ISO 639-1) com o nível (A1…C2, NATIVE). */
  languages: { code: string; level: string }[];
  /** Idioma-base do perfil (o da pessoa), tratado como nativo. */
  nativeLanguage: string;
  /** Cargos, título e resumo escritos pela pessoa (referência de senioridade). */
  seniorityText: string;
  /** Números calculados pelo Farol que podem aparecer (anos de experiência, quantidades). */
  extraNumbers: string[];
}

export interface VerifyContext {
  /** "item": o texto é de uma experiência/projeto; "profile": resumo, carta, resposta. */
  scope: "item" | "profile";
  itemId?: string;
  /** Texto da vaga (cartas e respostas podem citar números da vaga). */
  jobText?: string;
  /** Empresa da vaga: o nome dela nunca conta como tecnologia inventada. */
  company?: string | null;
  /** Termos dos requisitos da vaga, além do dicionário. */
  extraTerms?: TermDef[];
  /**
   * Comentário sobre a vaga (notas da análise): pode citar o que está no anúncio (tecnologias,
   * nível, idiomas). Só confere tecnologias e números que não estão nem no perfil nem no anúncio.
   */
  commentary?: boolean;
}

export interface Removal {
  text: string;
  reasons: string[];
}

export interface VerifiedText {
  text: string;
  removed: Removal[];
}

const DEGREE_WORDS: [string, RegExp][] = [
  ["DOUTORADO", /(?<![\p{L}])(doutorado|doutora?|phd|ph\.d|doctorate|doctoral|dottorato|doctorado|promotion)(?![\p{L}])/u],
  ["MESTRADO", /(?<![\p{L}])(mestrado|mestre|master|masters|msc|m\.sc|mba|laurea magistrale|maestria|master's)(?![\p{L}])/u],
  ["POS_GRADUACAO", /(?<![\p{L}])(pos-graduacao|pos graduacao|especializacao|postgraduate|post-graduate|postgrado)(?![\p{L}])/u],
  ["GRADUACAO", /(?<![\p{L}])(bacharelado|bacharel|bachelor|bachelor's|bsc|b\.sc|licenciatura|laurea triennale|grado|undergraduate)(?![\p{L}])/u],
  ["TECNOLOGO", /(?<![\p{L}])(tecnologo|technologist|associate degree|tecnologia em)(?![\p{L}])/u],
  ["TECNICO", /(?<![\p{L}])(tecnico|technician|technical diploma|curso tecnico)(?![\p{L}])/u],
];

function degreeLevels(text: string): Set<string> {
  const norm = normalizeText(text);
  return new Set(DEGREE_WORDS.filter(([, re]) => re.test(norm)).map(([level]) => level));
}

const KNOWLEDGE = /(?<![\p{L}])(falo|fala|falar|speak|speaks|speaking|domino|dominio|conhecimento|knowledge|comunico|comunicar|leio|escrevo|converso|conversacao|conversational|proficien\w*)(?![\p{L}])/u;

function companyTerms(company: string | null | undefined): (t: TermDef) => boolean {
  if (!company) return () => false;
  const c = normalizeText(company);
  return (t) => t.variants.some((v) => c.includes(normalizeText(v)));
}

export function verifySentence(sentence: string, profile: FidelityProfile, ctx: VerifyContext): string[] {
  const reasons: string[] = [];
  const item = ctx.scope === "item" && ctx.itemId ? profile.items.get(ctx.itemId) : undefined;
  const allowedText = item ? item.text : profile.text;
  const isCompany = companyTerms(ctx.company);

  // 1. Tecnologias, ferramentas, certificações
  const watch = [...DICTIONARY, ...(ctx.extraTerms ?? [])];
  const seen = new Set<string>();
  for (const term of watch) {
    if (seen.has(term.key) || !mentions(sentence, term, true)) continue;
    seen.add(term.key);
    if (isCompany(term)) continue;
    if (ctx.commentary && ctx.jobText && mentions(ctx.jobText, term)) continue;
    if (!mentions(allowedText, term)) {
      reasons.push(item ? `“${term.canonical}” não consta nesta ${item.kind === "project" ? "atividade" : "experiência"} do perfil` : `“${term.canonical}” não consta no perfil`);
    }
  }

  // 2. Competências em desenvolvimento apresentadas como domínio
  if (!ctx.commentary && claimsMastery(sentence)) {
    for (const s of profile.skills) {
      if (s.status !== "LEARNING") continue;
      const t = adHocTerm(s.name);
      if (t && mentions(sentence, t, false)) reasons.push(`“${s.name}” está marcada como em desenvolvimento, não como domínio`);
    }
  }

  // 3. Números
  const allowedNumbers = new Set([
    ...numbersIn(allowedText),
    ...(item ? [] : profile.extraNumbers),
    ...(item || !ctx.jobText ? [] : numbersIn(ctx.jobText)),
  ]);
  for (const n of numbersIn(sentence)) {
    if (!allowedNumbers.has(n) && !allowedNumbers.has(n.replace("%", ""))) {
      reasons.push(`o número ${n} não aparece no perfil`);
      break;
    }
  }

  if (ctx.commentary) return [...new Set(reasons)];

  // 4. Senioridade
  const allowedLevels = seniorityLevels(item ? `${item.title} ${item.text}` : profile.seniorityText);
  for (const level of seniorityLevels(sentence)) {
    if (MODEST_LEVELS.has(level) || allowedLevels.has(level)) continue;
    reasons.push("indica um nível de cargo que os cargos do perfil não indicam");
    break;
  }

  // 5. Idiomas
  const native = profile.nativeLanguage.slice(0, 2);
  for (const claim of languageClaims(sentence)) {
    const own = profile.languages.find((l) => l.code === claim.code);
    const rank = claim.code === native ? LEVEL_RANK.NATIVE! : own ? (LEVEL_RANK[own.level] ?? 0) : 0;
    const asserts = claim.claimed > 0 || KNOWLEDGE.test(normalizeText(sentence));
    if (!asserts) continue;
    if (rank === 0) reasons.push("afirma conhecimento de um idioma que não está no perfil");
    else if (claim.claimed > rank) reasons.push("afirma um nível de idioma acima do que está no perfil");
  }
  return [...new Set(reasons)];
}

/** Confere um texto corrido (resumo, parágrafo, resposta). Frases com problema saem. */
export function verifyText(text: string, profile: FidelityProfile, ctx: VerifyContext): VerifiedText {
  const kept: string[] = [];
  const removed: Removal[] = [];
  for (const sentence of splitSentences(text)) {
    const reasons = verifySentence(sentence, profile, ctx);
    if (reasons.length) removed.push({ text: sentence, reasons });
    else kept.push(sentence);
  }
  return { text: kept.join(" "), removed };
}

/** Confere uma lista de destaques de um item: cada destaque inteiro fica ou sai. */
export function verifyBullets(bullets: string[], profile: FidelityProfile, ctx: VerifyContext): { bullets: string[]; removed: Removal[] } {
  const kept: string[] = [];
  const removed: Removal[] = [];
  for (const b of bullets) {
    const reasons = splitSentences(b).flatMap((s) => verifySentence(s, profile, ctx));
    if (reasons.length) removed.push({ text: b, reasons: [...new Set(reasons)] });
    else kept.push(b);
  }
  return { bullets: kept, removed };
}

/**
 * Título traduzido de um item: só vale se mantiver o nível (estagiário continua estagiário) e o
 * grau da formação, sem tecnologia que o item não tenha. Senão, fica o título do perfil.
 */
export function verifyTitle(title: string, profile: FidelityProfile, itemId: string): string[] {
  const item = profile.items.get(itemId);
  if (!item) return ["item não encontrado no perfil"];
  const reasons: string[] = [];
  const original = seniorityLevels(item.title);
  for (const level of seniorityLevels(title)) if (!original.has(level)) reasons.push("muda o nível do cargo");
  if (item.kind === "education" && item.educationLevel && item.educationLevel !== "OUTRO") {
    const claimed = degreeLevels(title);
    const allowed = new Set([item.educationLevel, ...(item.educationLevel === "MESTRADO" ? ["POS_GRADUACAO"] : [])]);
    if ([...claimed].some((l) => !allowed.has(l))) reasons.push("muda o grau da formação");
  }
  for (const term of DICTIONARY) if (mentions(title, term, true) && !mentions(item.text, term)) reasons.push(`“${term.canonical}” não consta no item`);
  return [...new Set(reasons)];
}
