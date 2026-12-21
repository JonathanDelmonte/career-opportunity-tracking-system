import { languageName } from "@/lib/languages";
import { durationLabel, type DigestRef, type RefKind } from "../digest";
import { DICTIONARY, adHocTerm, findTerms, languageClaims, mentions, normalizeText, type TermDef } from "../lexicon";
import { verifySentence, type FidelityProfile } from "../verifier";
import type { AnalysisExtraction, Assessment, EducationDemand, LanguageDemandLevel, RequirementKind, Seniority } from "./extraction";

/**
 * Nota de compatibilidade calculada pelo código, com critérios ponderados e explicados.
 *
 * A IA lê o anúncio e aponta, para cada requisito, os itens do perfil que servem de evidência.
 * Aqui cada apontamento é conferido: código que não existe sai; "atende" sem evidência vira "não
 * atende"; competência em desenvolvimento conta como estudo, nunca como domínio; uma tecnologia
 * pedida que o perfil tem e a IA não viu conta em parte. Idiomas, formação, experiência e
 * preferências são comparados direto com os dados do perfil, sem depender da IA.
 *
 * Critérios e pesos (critério sem dados sai da conta e os pesos restantes são redistribuídos):
 *   requisitos obrigatórios 35 · desejáveis 15 · experiência 15 · idiomas 15 · formação 10 · preferências 10
 */

export const SCORING_VERSION = 1;

export type ReqStatus = Assessment;
export const STATUS_CREDIT: Record<ReqStatus, number> = { met: 1, partial: 0.6, learning: 0.3, missing: 0 };
export const STATUS_LABELS: Record<ReqStatus, string> = { met: "Atende", partial: "Atende em parte", learning: "Em estudo", missing: "Não atende" };

export type CriterionKey = "required" | "preferred" | "experience" | "languages" | "education" | "preferences";
export const CRITERIA: { key: CriterionKey; label: string; weight: number }[] = [
  { key: "required", label: "Requisitos obrigatórios", weight: 35 },
  { key: "preferred", label: "Requisitos desejáveis", weight: 15 },
  { key: "experience", label: "Experiência e nível", weight: 15 },
  { key: "languages", label: "Idiomas", weight: 15 },
  { key: "education", label: "Formação", weight: 10 },
  { key: "preferences", label: "Preferências (modalidade, contrato, salário, local)", weight: 10 },
];

export type Recommendation = "STRONG" | "GOOD" | "PARTIAL" | "WEAK" | "NOT_RECOMMENDED";
export const RECOMMENDATION_LABELS: Record<Recommendation, string> = {
  STRONG: "Muito compatível",
  GOOD: "Compatível",
  PARTIAL: "Compatível em parte",
  WEAK: "Pouco compatível",
  NOT_RECOMMENDED: "Não recomendada",
};
export const RECOMMENDATION_HELP: Record<Recommendation, string> = {
  STRONG: "Nota 75 ou mais: vale priorizar.",
  GOOD: "Nota de 60 a 74: boa candidata.",
  PARTIAL: "Nota de 40 a 59, ou poucos dados no anúncio: avalie os pontos que faltam.",
  WEAK: "Nota abaixo de 40: falta muito do que a vaga pede.",
  NOT_RECOMMENDED: "Há um impedimento de elegibilidade (idade, direito de trabalho ou restrição do anúncio).",
};

export interface EvidenceView {
  alias: string;
  kind: RefKind;
  id: string;
  label: string;
}

export interface RequirementResult {
  text: string;
  kind: RequirementKind;
  importance: "required" | "preferred";
  terms: string[];
  status: ReqStatus;
  aiAssessment: Assessment;
  evidence: EvidenceView[];
  note: string;
  /** Ajustes feitos pelo código sobre a leitura da IA, explicados. */
  adjustments: string[];
}

export interface CriterionResult {
  key: CriterionKey;
  label: string;
  weight: number;
  /** Peso depois da redistribuição (soma 100 entre os critérios com dados). */
  effectiveWeight: number;
  /** 0 a 1; null = sem dados, fora da conta. */
  credit: number | null;
  points: number;
  detail: string;
  items: string[];
}

export interface ScoreResult {
  score: number;
  recommendation: Recommendation;
  criteria: CriterionResult[];
  requirements: RequirementResult[];
  reasons: { for: string[]; against: string[] };
  lowData: boolean;
}

export interface ScoringProfile {
  refs: Map<string, DigestRef>;
  skills: { id: string; name: string; status: string }[];
  experienceMonths: number;
  educations: { id: string; level: string; status: string }[];
  /** Idioma (ISO 639-1) → nível (A1…C2, NATIVE); o idioma-base entra como NATIVE. */
  languages: Record<string, string>;
  preferences: {
    workModes: string[];
    contractTypes: string[];
    salaryMin: number | null;
    salaryCurrency: string | null;
    salaryPeriod: string | null;
    openToRelocation: boolean;
    relocationCountries: string[];
  } | null;
  residence: string | null;
  fidelity: FidelityProfile;
}

export interface ScoringPosting {
  workMode: string | null;
  contractType: string | null;
  category: string | null;
  seniority: string | null;
  countryCodes: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  language: string | null;
  requiredLanguages: string[];
  eligibilityStatus: string | null;
  eligibilitySummary: string | null;
  /** Texto do anúncio (as notas da IA podem citar o que está nele). */
  text: string;
}

// ── Auxiliares ──

const LEVEL_RANK: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, NATIVE: 7 };
const NEED_RANK: Record<LanguageDemandLevel, number> = { basic: 2, intermediate: 3, advanced: 4, fluent: 5, native: 6 };
export const DEMAND_LABELS: Record<LanguageDemandLevel, string> = { basic: "básico", intermediate: "intermediário", advanced: "avançado", fluent: "fluente", native: "nativo" };
const LEVEL_LABEL = (l: string) => (l === "NATIVE" ? "nativo" : l);
const DICTIONARY_KEYS = new Set(DICTIONARY.map((t) => t.key));
/** Requisito com alternativas ("React ou Vue", "AWS/GCP"): basta uma das tecnologias. */
const ALTERNATIVES = /(?<![\p{L}])(?:ou|or|oder|oppure)(?![\p{L}])|§\s*\/\s*§|§\s+o\s+§/u;

function hasAlternatives(text: string, known: TermDef[]): boolean {
  // Os termos viram "§" antes, para "CI/CD" e "PL/SQL" não contarem como alternativas.
  let rest = normalizeText(text);
  for (const t of known) rest = rest.replace(new RegExp(t.loose.source, "gu"), "§");
  return ALTERNATIVES.test(rest);
}

const EDU_NEED: Record<EducationDemand, number> = { none: 0, high_school: 1, technical: 2, technologist: 3, bachelor: 3, postgraduate: 4, master: 5, doctorate: 6 };
const EDU_HAVE: Record<string, number> = { FUNDAMENTAL: 0, MEDIO: 1, TECNICO: 2, TECNOLOGO: 3, GRADUACAO: 3, POS_GRADUACAO: 4, MESTRADO: 5, DOUTORADO: 6 };
export const EDUCATION_DEMAND_LABELS: Record<EducationDemand, string> = {
  none: "não pede",
  high_school: "ensino médio",
  technical: "curso técnico",
  technologist: "tecnólogo",
  bachelor: "graduação",
  postgraduate: "pós-graduação",
  master: "mestrado",
  doctorate: "doutorado",
};

/** Meses de experiência implícitos no nível, quando o anúncio não diz os anos. */
const IMPLIED_MONTHS: Record<string, number> = { mid: 24, senior: 60, lead: 84 };
const POSTING_SENIORITY: Record<string, Seniority> = { INTERN: "intern", APPRENTICE: "apprentice", TRAINEE: "trainee", JUNIOR: "junior", MID: "mid", SENIOR: "senior", LEAD: "lead" };
export const SENIORITY_LABELS: Record<Seniority, string> = {
  intern: "estágio",
  apprentice: "aprendizagem",
  trainee: "trainee",
  junior: "júnior",
  mid: "pleno",
  senior: "sênior",
  lead: "liderança",
  unspecified: "não informado",
};

const WORK_MODE_LABEL: Record<string, string> = { REMOTE: "remota", HYBRID: "híbrida", ONSITE: "presencial" };

function avg(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function short(text: string, max = 70): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function listText(items: string[], max = 4): string {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return `${shown.join("; ")}${rest > 0 ? ` e mais ${rest}` : ""}`;
}

export function normalizeAlias(raw: string): string {
  return raw.replace(/[\[\]\s]/g, "").toUpperCase();
}

/** Código de idioma a partir do que a IA escreveu ("en", "EN", "English", "inglês"). */
export function languageCode(raw: string): string | null {
  const t = raw.trim().toLowerCase();
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(t)) return t.slice(0, 2);
  return languageClaims(raw)[0]?.code ?? null;
}

// ── Requisitos ──

function evidenceFor(ref: DigestRef): EvidenceView {
  return { alias: ref.alias, kind: ref.kind, id: ref.id, label: ref.label };
}

interface LanguageResult {
  code: string;
  level: LanguageDemandLevel;
  required: boolean;
  implicit: boolean;
  have: string | null;
  credit: number;
}

function languageCredit(have: string | null, level: LanguageDemandLevel): number {
  const rank = have ? (LEVEL_RANK[have] ?? 0) : 0;
  const need = NEED_RANK[level];
  if (!rank) return 0;
  if (rank >= need) return 1;
  if (rank === need - 1) return 0.6;
  if (rank === need - 2) return 0.3;
  return 0;
}

function creditStatus(credit: number): ReqStatus {
  return credit >= 1 ? "met" : credit > 0 ? "partial" : "missing";
}

/** Comentário da IA (nota de requisito, ponto de atenção): some se citar tecnologia ou número que não está nem no perfil nem no anúncio. */
export function checkedNote(note: string, profile: FidelityProfile, jobText: string, max = 200): string {
  const text = short(note, max);
  if (!text) return "";
  const problems = verifySentence(text, profile, { scope: "profile", jobText, commentary: true });
  return problems.length ? "" : text;
}

function processRequirements(ex: AnalysisExtraction, profile: ScoringProfile, posting: ScoringPosting, languages: LanguageResult[], education: EducationResult): RequirementResult[] {
  const skillById = new Map(profile.skills.map((s) => [s.id, s]));
  const skillRefs = [...profile.refs.values()].filter((r) => r.kind === "skill");
  const languageRefs = new Map([...profile.refs.values()].filter((r) => r.kind === "language" && r.code).map((r) => [r.code!, r]));
  const out: RequirementResult[] = [];

  for (const r of ex.requirements.slice(0, 15)) {
    const adjustments: string[] = [];
    const evidence: EvidenceView[] = [];
    const seen = new Set<string>();
    let unknown = 0;
    for (const raw of r.evidence) {
      const ref = profile.refs.get(normalizeAlias(raw));
      if (!ref) {
        unknown++;
        continue;
      }
      if (seen.has(ref.alias)) continue;
      seen.add(ref.alias);
      evidence.push(evidenceFor(ref));
    }
    if (unknown) adjustments.push("Evidência citada que não existe no perfil foi descartada.");
    let status: ReqStatus = r.assessment;

    if (r.kind === "language") {
      const codes = [...new Set([...r.terms.map(languageCode), ...languageClaims(r.text).map((c) => c.code)].filter((c): c is string => Boolean(c)))];
      const result = languages.find((l) => codes.includes(l.code));
      if (result) {
        status = creditStatus(result.credit);
        const ref = languageRefs.get(result.code);
        evidence.length = 0;
        if (ref && result.have) evidence.push(evidenceFor(ref));
        if (status !== r.assessment) adjustments.push("Situação calculada pelo nível de idioma registrado no perfil.");
      }
    } else if (r.kind === "education" && education.credit !== null) {
      status = education.best >= 1 ? "met" : education.best > 0 ? "partial" : "missing";
      evidence.length = 0;
      if (education.ref && education.best > 0) evidence.push(evidenceFor(education.ref));
      if (status !== r.assessment) adjustments.push("Situação calculada pela formação registrada no perfil.");
    } else {
      // Tecnologias do requisito que o perfil tem (mesmo que a IA não tenha apontado).
      const terms = new Map<string, TermDef>();
      for (const t of [...r.terms.map((x) => adHocTerm(x)), ...findTerms(r.text)]) if (t) terms.set(t.key, t);
      const known = [...terms.values()].filter((t) => DICTIONARY_KEYS.has(t.key));
      // Requisito com tecnologia conhecida: a evidência precisa citá-la (a competência, ou o texto da experiência/projeto).
      if (known.length) {
        const before = evidence.length;
        const kept = evidence.filter((e) => {
          if (e.kind === "skill") return known.some((t) => mentions(e.label, t));
          const item = profile.fidelity.items.get(e.id);
          return Boolean(item && known.some((t) => mentions(item.text, t)));
        });
        if (kept.length < before) {
          evidence.length = 0;
          evidence.push(...kept);
          adjustments.push(`Evidência que não cita ${listText(known.map((t) => t.canonical), 3)} foi descartada.`);
        }
      }
      const itemMatched = known.length
        ? [...profile.refs.values()].filter((ref) => ref.kind !== "skill" && ref.kind !== "language" && known.some((t) => mentions(profile.fidelity.items.get(ref.id)?.text ?? "", t)))
        : [];
      const matched = skillRefs.filter((ref) => [...terms.values()].some((t) => mentions(ref.label, t)));
      const solidMatched = [...matched.filter((m) => skillById.get(m.id)?.status !== "LEARNING"), ...itemMatched];
      const learningMatched = matched.filter((m) => skillById.get(m.id)?.status === "LEARNING");
      const isSolid = (e: EvidenceView) => e.kind !== "skill" || skillById.get(e.id)?.status !== "LEARNING";
      const isLearning = (e: EvidenceView) => e.kind === "skill" && skillById.get(e.id)?.status === "LEARNING";

      if (status === "met" || status === "partial") {
        if (!evidence.some(isSolid)) {
          for (const m of solidMatched) if (!seen.has(m.alias)) evidence.push(evidenceFor(m));
          if (evidence.some(isSolid)) {
            adjustments.push("Evidência completada com a competência do perfil que corresponde ao requisito.");
          } else if (evidence.some(isLearning) || learningMatched.length) {
            for (const m of learningMatched) if (!evidence.some((e) => e.id === m.id)) evidence.push(evidenceFor(m));
            status = "learning";
            adjustments.push("A competência está em desenvolvimento no perfil: conta como estudo, não como domínio.");
          } else {
            status = "missing";
            adjustments.push("Sem evidência no perfil: contado como não atendido.");
          }
        }
      } else if (status === "learning") {
        if (!evidence.length && !learningMatched.length) {
          if (solidMatched.length) {
            status = "partial";
            evidence.push(...solidMatched.map(evidenceFor));
            adjustments.push("O perfil tem a competência pedida: contado como atendido em parte.");
          } else {
            status = "missing";
            adjustments.push("Sem evidência de estudo no perfil: contado como não atendido.");
          }
        } else for (const m of learningMatched) if (!evidence.some((e) => e.id === m.id)) evidence.push(evidenceFor(m));
      } else if (status === "missing") {
        if (solidMatched.length) {
          status = "partial";
          evidence.push(...solidMatched.filter((m) => !seen.has(m.alias)).map(evidenceFor));
          adjustments.push(`O perfil tem ${solidMatched.map((m) => m.label).join(", ")}: contado como atendido em parte.`);
        } else if (learningMatched.length) {
          status = "learning";
          evidence.push(...learningMatched.filter((m) => !seen.has(m.alias)).map(evidenceFor));
          adjustments.push(`${learningMatched.map((m) => m.label).join(", ")} em desenvolvimento no perfil: conta como estudo.`);
        } else evidence.length = 0;
      }

      // "Atende" só fica se o perfil sustentar as tecnologias pedidas: uma que não aparece no
      // perfil, ou que está marcada como em desenvolvimento, deixa o requisito atendido em parte.
      // Em requisitos com alternativas ("React ou Vue"), basta uma sustentada.
      let absentExplained = false;
      if (status === "met" && known.length) {
        const absent: string[] = [];
        const learningOnly: string[] = [];
        for (const t of known) {
          const solidSkill = profile.skills.some((s) => s.status !== "LEARNING" && mentions(s.name, t));
          const learningSkill = profile.skills.some((s) => s.status === "LEARNING" && mentions(s.name, t));
          if (learningSkill && !solidSkill) learningOnly.push(t.canonical);
          else if (!mentions(profile.fidelity.text, t)) absent.push(t.canonical);
        }
        const supported = known.length - absent.length - learningOnly.length;
        if (hasAlternatives(r.text, known) ? supported === 0 : supported < known.length) {
          status = "partial";
          const parts = [
            absent.length ? `${listText(absent, 3)} não ${absent.length > 1 ? "aparecem" : "aparece"} no perfil` : "",
            learningOnly.length ? `${listText(learningOnly, 3)} ${learningOnly.length > 1 ? "estão" : "está"} em desenvolvimento` : "",
          ].filter(Boolean);
          adjustments.push(`${parts.join("; ")}: contado como atendido em parte.`);
          absentExplained = absent.length > 0;
        }
      }
      // "Em estudo" ou "em parte" num requisito com várias tecnologias: diz quais não aparecem no
      // perfil, para o rótulo não sugerir que a pessoa estuda ou conhece todas.
      if ((status === "learning" || status === "partial") && known.length > 1 && !absentExplained) {
        const absent = known.filter((t) => !mentions(profile.fidelity.text, t)).map((t) => t.canonical);
        if (absent.length && absent.length < known.length) adjustments.push(`${listText(absent, 3)} não ${absent.length > 1 ? "aparecem" : "aparece"} no perfil.`);
      }
    }

    out.push({
      text: short(r.text, 160),
      kind: r.kind,
      importance: r.importance,
      terms: r.terms.map((t) => short(t, 40)).filter(Boolean).slice(0, 8),
      status,
      aiAssessment: r.assessment,
      evidence: evidence.slice(0, 6),
      // A nota da IA explica a avaliação dela; se o código mudou a avaliação, a nota não vale mais
      // (os ajustes explicam a mudança).
      note: status === r.assessment ? checkedNote(r.note, profile.fidelity, posting.text) : "",
      adjustments,
    });
  }
  return out;
}

// ── Critérios ──

function languagesFor(ex: AnalysisExtraction, profile: ScoringProfile, posting: ScoringPosting): LanguageResult[] {
  const byCode = new Map<string, { level: LanguageDemandLevel; required: boolean; implicit: boolean }>();
  for (const l of ex.languages) {
    const code = languageCode(l.code);
    if (!code) continue;
    const prev = byCode.get(code);
    if (!prev || NEED_RANK[l.level] > NEED_RANK[prev.level] || (l.required && !prev.required)) byCode.set(code, { level: l.level, required: l.required || Boolean(prev?.required), implicit: false });
  }
  for (const item of posting.requiredLanguages) {
    const [code, demand] = item.split(":");
    if (!code) continue;
    const level: LanguageDemandLevel = demand === "NATIVE" ? "native" : "fluent";
    const prev = byCode.get(code);
    if (!prev || NEED_RANK[level] > NEED_RANK[prev.level]) byCode.set(code, { level, required: true, implicit: false });
  }
  // Anúncio escrito num idioma que a vaga não citou: o trabalho provavelmente usa o idioma.
  if (posting.language && !byCode.has(posting.language)) byCode.set(posting.language, { level: "advanced", required: false, implicit: true });
  return [...byCode].map(([code, d]) => {
    const have = profile.languages[code] ?? null;
    return { code, ...d, have, credit: languageCredit(have, d.level) };
  });
}

interface EducationResult {
  /** Crédito no critério (formação desejável que falta pesa a metade). */
  credit: number | null;
  /** Quanto a melhor formação do perfil atende ao pedido (0 a 1). */
  best: number;
  ref: DigestRef | null;
  detail: string;
}

function educationFor(ex: AnalysisExtraction, profile: ScoringProfile, posting: ScoringPosting): EducationResult {
  const need = EDU_NEED[ex.education.level];
  if (ex.education.level === "none" || need === 0) return { credit: null, best: 0, ref: null, detail: "O anúncio não pede formação específica." };
  const internship = posting.category === "INTERNSHIP" || posting.category === "APPRENTICESHIP";
  let best = 0;
  let bestRef: DigestRef | null = null;
  let bestText = "";
  const refs = [...profile.refs.values()];
  for (const e of profile.educations) {
    const have = EDU_HAVE[e.level];
    if (have === undefined) continue;
    let credit = 0;
    if (e.status === "COMPLETED") credit = have >= need ? 1 : have === need - 1 ? 0.5 : 0;
    else if (e.status === "IN_PROGRESS") credit = have >= need ? (internship ? 1 : 0.7) : 0;
    if (credit > best) {
      best = credit;
      bestRef = refs.find((r) => r.id === e.id) ?? null;
      bestText = `${bestRef?.label ?? "formação do perfil"}${e.status === "IN_PROGRESS" ? " (em andamento)" : ""}`;
    }
  }
  const credit = ex.education.required ? best : 0.5 + 0.5 * best;
  const what = `${EDUCATION_DEMAND_LABELS[ex.education.level]}${ex.education.area ? ` em ${short(ex.education.area, 60)}` : ""}`;
  const detail = `A vaga ${ex.education.required ? "pede" : "valoriza"} ${what}; ${best > 0 ? `o perfil tem ${bestText}` : "o perfil não tem formação nesse nível"}.`;
  return { credit, best, ref: bestRef, detail };
}

function experienceFor(ex: AnalysisExtraction, profile: ScoringProfile, posting: ScoringPosting): { credit: number | null; detail: string; required: number; level: Seniority } {
  const level: Seniority = ex.seniority !== "unspecified" ? ex.seniority : (POSTING_SENIORITY[posting.seniority ?? ""] ?? "unspecified");
  const stated = Math.max(0, Math.min(30, ex.minYearsExperience)) * 12;
  const required = stated || IMPLIED_MONTHS[level] || 0;
  const have = profile.experienceMonths;
  if (!required) {
    if (level === "unspecified") return { credit: null, detail: "O anúncio não diz o nível nem o tempo de experiência.", required, level };
    return { credit: 1, detail: `Vaga de nível ${SENIORITY_LABELS[level]}, sem tempo mínimo de experiência.`, required, level };
  }
  const credit = Math.min(1, have / required);
  const source = stated ? `pede ${durationLabel(required)} de experiência` : `é de nível ${SENIORITY_LABELS[level]} (em geral, ${durationLabel(required)} de experiência ou mais)`;
  return { credit, detail: `A vaga ${source}; o perfil soma ${durationLabel(have)} de experiência profissional.`, required, level };
}

function preferencesFor(profile: ScoringProfile, posting: ScoringPosting): { credit: number | null; items: string[]; matches: string[]; misses: string[] } {
  const pref = profile.preferences;
  const items: string[] = [];
  const matches: string[] = [];
  const misses: string[] = [];
  const scores: number[] = [];
  if (!pref) return { credit: null, items, matches, misses };
  if (posting.workMode && pref.workModes.length) {
    const ok = pref.workModes.includes(posting.workMode);
    scores.push(ok ? 1 : 0);
    const text = `Modalidade ${WORK_MODE_LABEL[posting.workMode] ?? posting.workMode.toLowerCase()}${ok ? ", como você prefere" : ", fora das suas preferências"}`;
    items.push(text);
    (ok ? matches : misses).push(text);
  }
  if (posting.contractType && pref.contractTypes.length) {
    const ok = pref.contractTypes.includes(posting.contractType);
    scores.push(ok ? 1 : 0);
    const text = ok ? "Tipo de contrato entre os que você aceita" : "Tipo de contrato fora dos que você marcou";
    items.push(text);
    (ok ? matches : misses).push(text);
  }
  const offer = posting.salaryMax ?? posting.salaryMin;
  if (offer && pref.salaryMin && posting.salaryCurrency && posting.salaryCurrency === pref.salaryCurrency && posting.salaryPeriod && posting.salaryPeriod === pref.salaryPeriod) {
    const ratio = offer / pref.salaryMin;
    const credit = ratio >= 1 ? 1 : ratio >= 0.8 ? 0.5 : 0;
    scores.push(credit);
    const text = credit === 1 ? "Salário dentro da sua pretensão" : credit > 0 ? "Salário um pouco abaixo da sua pretensão" : "Salário abaixo da sua pretensão";
    items.push(text);
    (credit === 1 ? matches : misses).push(text);
  }
  if (posting.workMode !== "REMOTE" && posting.countryCodes.length && profile.residence) {
    const home = posting.countryCodes.includes(profile.residence);
    const relocate = !home && pref.openToRelocation && (!pref.relocationCountries.length || posting.countryCodes.some((c) => pref.relocationCountries.includes(c)));
    scores.push(home || relocate ? 1 : 0);
    const text = home ? "No seu país de residência" : relocate ? "Em país para onde você aceita se mudar" : "Fora do seu país, e você não marcou mudança para lá";
    items.push(text);
    (home || relocate ? matches : misses).push(text);
  }
  return { credit: avg(scores), items, matches, misses };
}

// ── Nota final ──

export function scoreAnalysis(ex: AnalysisExtraction, profile: ScoringProfile, posting: ScoringPosting): ScoreResult {
  const languages = languagesFor(ex, profile, posting);
  const education = educationFor(ex, profile, posting);
  const experience = experienceFor(ex, profile, posting);
  const preferences = preferencesFor(profile, posting);
  const requirements = processRequirements(ex, profile, posting, languages, education);

  const core = requirements.filter((r) => r.kind !== "language" && r.kind !== "education");
  const required = core.filter((r) => r.importance === "required");
  const preferred = core.filter((r) => r.importance === "preferred");
  const count = (list: RequirementResult[], s: ReqStatus) => list.filter((r) => r.status === s).length;
  // Formação e idiomas pedidos aparecem na lista de requisitos, mas a nota deles sai dos critérios próprios.
  const elsewhere = (importance: "required" | "preferred") =>
    requirements.some((r) => r.importance === importance && (r.kind === "language" || r.kind === "education"));
  const reqDetail = (list: RequirementResult[], importance: "required" | "preferred") => {
    const other = elsewhere(importance);
    if (!list.length) return other ? "Só formação ou idiomas, que contam nos critérios próprios." : "O anúncio não lista requisitos deste tipo.";
    const counts = [`${count(list, "met")} de ${list.length} atendidos`, count(list, "partial") ? `${count(list, "partial")} em parte` : "", count(list, "learning") ? `${count(list, "learning")} em estudo` : ""];
    return `${counts.filter(Boolean).join(", ")}.${other ? " Formação e idiomas contam nos critérios próprios." : ""}`;
  };

  const langWeights = languages.map((l) => (l.required ? 1 : 0.5));
  const langCredit = languages.length ? languages.reduce((acc, l, i) => acc + l.credit * langWeights[i]!, 0) / langWeights.reduce((a, b) => a + b, 0) : null;

  const raw: Record<CriterionKey, { credit: number | null; detail: string; items: string[] }> = {
    required: { credit: avg(required.map((r) => STATUS_CREDIT[r.status])), detail: reqDetail(required, "required"), items: required.map((r) => `${STATUS_LABELS[r.status]}: ${short(r.text)}`) },
    preferred: { credit: avg(preferred.map((r) => STATUS_CREDIT[r.status])), detail: reqDetail(preferred, "preferred"), items: preferred.map((r) => `${STATUS_LABELS[r.status]}: ${short(r.text)}`) },
    experience: { credit: experience.credit, detail: experience.detail, items: [] },
    languages: {
      credit: langCredit,
      detail: languages.length ? "Comparação com os níveis registrados no perfil (cidadania não conta como domínio do idioma)." : "O anúncio não cita idiomas.",
      items: languages.map(
        (l) =>
          `${languageName(l.code)}: ${l.implicit ? "anúncio escrito no idioma (provável uso no trabalho)" : `${l.required ? "pede" : "valoriza"} ${DEMAND_LABELS[l.level]}`}; perfil ${l.have ? LEVEL_LABEL(l.have) : "não registra"}`,
      ),
    },
    education: { credit: education.credit, detail: education.detail, items: [] },
    preferences: { credit: preferences.credit, detail: preferences.items.length ? "Comparação com as preferências de trabalho do perfil." : "Sem dados suficientes na vaga ou nas preferências.", items: preferences.items },
  };

  const available = CRITERIA.filter((c) => raw[c.key].credit !== null);
  const totalWeight = available.reduce((acc, c) => acc + c.weight, 0);
  const criteria: CriterionResult[] = CRITERIA.map((c) => {
    const r = raw[c.key];
    const effectiveWeight = r.credit === null || !totalWeight ? 0 : (c.weight * 100) / totalWeight;
    return {
      key: c.key,
      label: c.label,
      weight: c.weight,
      effectiveWeight: Math.round(effectiveWeight * 10) / 10,
      credit: r.credit === null ? null : Math.round(r.credit * 100) / 100,
      points: r.credit === null ? 0 : Math.round(r.credit * effectiveWeight * 10) / 10,
      detail: r.detail,
      items: r.items,
    };
  });
  const score = totalWeight ? Math.max(0, Math.min(100, Math.round(criteria.reduce((acc, c) => acc + (c.credit ?? 0) * ((c.weight * 100) / totalWeight), 0)))) : 0;
  const lowData = totalWeight < 50 || core.length < 2;

  let recommendation: Recommendation = score >= 75 ? "STRONG" : score >= 60 ? "GOOD" : score >= 40 ? "PARTIAL" : "WEAK";
  const missingRequired = count(required, "missing");
  if ((recommendation === "STRONG" || recommendation === "GOOD") && (lowData || (required.length >= 3 && missingRequired / required.length > 0.5))) recommendation = "PARTIAL";
  if (posting.eligibilityStatus === "INELIGIBLE") recommendation = "NOT_RECOMMENDED";

  // Motivos
  const pros: string[] = [];
  const cons: string[] = [];
  const metRequired = required.filter((r) => r.status === "met");
  if (metRequired.length) pros.push(`Atende ${metRequired.length} de ${required.length} requisitos obrigatórios: ${listText(metRequired.map((r) => short(r.text, 50)), 3)}.`);
  const metPreferred = preferred.filter((r) => r.status === "met");
  if (metPreferred.length) pros.push(`Atende ${metPreferred.length} de ${preferred.length} requisitos desejáveis.`);
  const missing = required.filter((r) => r.status === "missing");
  if (missing.length) cons.push(`Requisitos obrigatórios que o perfil não comprova: ${listText(missing.map((r) => short(r.text, 50)))}.`);
  const partial = required.filter((r) => r.status === "partial");
  if (partial.length) cons.push(`Atendidos só em parte: ${listText(partial.map((r) => short(r.text, 50)))}.`);
  const learning = core.filter((r) => r.status === "learning");
  if (learning.length) cons.push(`Em estudo, ainda sem domínio: ${listText(learning.map((r) => short(r.text, 50)))} (conta pouco na nota).`);
  if (experience.credit !== null) {
    if (experience.credit >= 1) pros.push(experience.required ? `Experiência suficiente: ${durationLabel(profile.experienceMonths)} (a vaga pede ${durationLabel(experience.required)}).` : `Vaga de nível ${SENIORITY_LABELS[experience.level]}, sem tempo mínimo de experiência.`);
    else cons.push(`A vaga pede ${durationLabel(experience.required)} de experiência; o perfil soma ${durationLabel(profile.experienceMonths)}.`);
  }
  for (const l of languages) {
    if (l.credit >= 1 && !l.implicit) pros.push(`${languageName(l.code)}: o perfil registra ${LEVEL_LABEL(l.have!)}, e a vaga ${l.required ? "pede" : "valoriza"} ${DEMAND_LABELS[l.level]}.`);
    else if (l.credit < 1)
      cons.push(
        l.implicit
          ? `Anúncio em ${languageName(l.code).toLowerCase()}: o perfil ${l.have ? `registra ${LEVEL_LABEL(l.have)}` : "não registra o idioma"}.`
          : `${languageName(l.code)}: a vaga ${l.required ? "pede" : "valoriza"} ${DEMAND_LABELS[l.level]}; o perfil ${l.have ? `registra ${LEVEL_LABEL(l.have)}` : "não registra o idioma"}.`,
      );
  }
  if (education.credit !== null) (education.best >= 1 ? pros : cons).push(education.detail);
  pros.push(...preferences.matches);
  cons.push(...preferences.misses);
  if (posting.eligibilityStatus === "INELIGIBLE") cons.unshift(`Impedimento de elegibilidade: ${posting.eligibilitySummary ?? "veja a seção de elegibilidade"}.`);
  else if (posting.eligibilityStatus === "CONDITIONAL") cons.push(`Elegibilidade com condições: ${posting.eligibilitySummary ?? "veja a seção de elegibilidade"}.`);
  else if (posting.eligibilityStatus === "UNKNOWN") cons.push(`Elegibilidade incompleta: ${posting.eligibilitySummary ?? "falta informação no perfil"}.`);
  if (lowData) cons.push("O anúncio traz poucos requisitos claros: a nota é pouco confiável.");

  return { score, recommendation, criteria, requirements, reasons: { for: pros, against: cons }, lowData };
}
