import { createHash } from "node:crypto";
import { languageName } from "@/lib/languages";
import { inPlace, inPlaces, thePlaces } from "@/lib/place-text";
import { expandScope } from "@/modules/sources/location";
import { LEGAL, type LegalRef } from "./legal";
import { CATEGORY_LABELS, evaluateEligibility, OPPORTUNITY_CATEGORIES, type EligibilityStatus, type OpportunityCategory } from "./minors";
import { finishedHighSchool, isEnrolled, schoolingCheck, type Studies } from "./studies";
import { workRightIn, type WorkRightsSummary } from "./work-rights";

/**
 * Elegibilidade de uma vaga para um perfil, com o motivo e a base legal de cada ponto.
 *
 * Usa só dados reais do perfil (idade calculada, formação, cidadanias, autorizações, idiomas) e
 * sinais explícitos do anúncio (país, restrição de localização, escolaridade, "maior de 18", trabalho noturno...).
 * Cidadania garante o direito de trabalhar, não o domínio do idioma: os dois são avaliados à parte.
 */

export type LanguageLevelCode = "A1" | "A2" | "B1" | "B2" | "C1" | "C2" | "NATIVE";
const LEVEL_RANK: Record<LanguageLevelCode, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6, NATIVE: 7 };
const LEVEL_LABEL: Record<LanguageLevelCode, string> = { A1: "A1", A2: "A2", B1: "B1", B2: "B2", C1: "C1", C2: "C2", NATIVE: "nativo" };

export interface ProfileEligibilityContext {
  age: number | null;
  studies: Studies | null;
  residence: string | null;
  rights: WorkRightsSummary;
  languages: Record<string, LanguageLevelCode>;
  /** Resumo das entradas: quando muda, as avaliações guardadas são refeitas. */
  key: string;
}

export function contextKey(input: Omit<ProfileEligibilityContext, "key">): string {
  const basis = {
    age: input.age,
    studies: input.studies && [input.studies.current, input.studies.done],
    res: input.residence,
    rights: input.rights.rights.map((r) => `${r.countryCode}:${r.status}`).sort(),
    langs: Object.entries(input.languages).sort(),
    v: 2,
  };
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex").slice(0, 24);
}

/** Campos da vaga que a avaliação usa. */
export interface PostingEligibilityInput {
  category: string | null;
  workMode: "REMOTE" | "HYBRID" | "ONSITE" | null;
  countryCodes: string[];
  remoteScope: string[];
  language: string | null;
  requiredLanguages: string[];
  restrictions: string[];
  schooling: string[];
  visaSponsorship: boolean | null;
}

/** Versão das regras: mudar refaz as avaliações guardadas. */
const RULES_VERSION = 5;

/**
 * Começo da chave de avaliação: perfil + versão das regras. Quando um dos dois muda, todas as
 * avaliações guardadas do perfil ficam para trás — e o banco acha todas pelo prefixo.
 */
export function evaluationPrefix(ctx: Pick<ProfileEligibilityContext, "key">): string {
  return `${ctx.key}.r${RULES_VERSION}.`;
}

/**
 * Chave da avaliação guardada de uma vaga para um perfil: muda quando o perfil, os campos da
 * vaga que a avaliação usa ou as regras mudam. Avaliação com chave diferente é refeita.
 */
export function evaluationKey(ctx: Pick<ProfileEligibilityContext, "key">, p: PostingEligibilityInput): string {
  const sorted = (list: string[]) => [...list].sort();
  const basis = [p.category, p.workMode, sorted(p.countryCodes), sorted(p.remoteScope), p.language, sorted(p.requiredLanguages), sorted(p.restrictions), p.visaSponsorship, p.schooling];
  return `${evaluationPrefix(ctx)}${createHash("sha256").update(JSON.stringify(basis)).digest("hex").slice(0, 12)}`;
}

export type CheckKind = "age" | "education" | "restriction" | "work_rights" | "location" | "language" | "profile";

export interface EligibilityCheck {
  kind: CheckKind;
  status: EligibilityStatus;
  title: string;
  detail: string;
  legalBasis: LegalRef[];
}

export interface PostingEligibility {
  status: EligibilityStatus;
  summary: string;
  checks: EligibilityCheck[];
  needsGuardian: boolean;
}

const SEVERITY: Record<EligibilityStatus, number> = { INELIGIBLE: 3, CONDITIONAL: 2, UNKNOWN: 1, ELIGIBLE: 0 };

function categoryOf(value: string | null): OpportunityCategory {
  return (OPPORTUNITY_CATEGORIES as readonly string[]).includes(value ?? "") ? (value as OpportunityCategory) : "EMPLOYMENT";
}

export function evaluatePostingEligibility(p: PostingEligibilityInput, ctx: ProfileEligibilityContext): PostingEligibility {
  const checks: EligibilityCheck[] = [];
  const category = categoryOf(p.category);
  const remote = p.workMode === "REMOTE";
  const legalCountry = (remote ? ctx.residence : p.countryCodes[0] ?? ctx.residence) ?? "BR";
  const minor = ctx.age !== null && ctx.age < 18;
  let needsGuardian = false;

  // 1. Idade e categoria (regras de aprendizagem, estágio e trabalho de menores)
  if (ctx.age === null) {
    if (p.restrictions.length || category === "APPRENTICESHIP" || category === "INTERNSHIP")
      checks.push({
        kind: "profile",
        status: "UNKNOWN",
        title: "Data de nascimento não informada",
        detail: "Informe a data de nascimento no perfil para avaliar as regras de idade desta vaga.",
        legalBasis: [],
      });
  } else {
    const r = evaluateEligibility(category, { age: ctx.age, countryCode: legalCountry, enrolled: isEnrolled(ctx.studies), completedHighSchool: finishedHighSchool(ctx.studies) });
    needsGuardian = r.needsGuardian;
    if (r.status !== "ELIGIBLE" || minor)
      checks.push({
        kind: "age",
        status: r.status,
        title: `${CATEGORY_LABELS[category]} ${inPlace(legalCountry)}`,
        detail: [r.summary, ...r.conditions].join(" "),
        legalBasis: r.legalBasis,
      });
  }

  // 2. Escolaridade que a vaga pede
  const schooling = schoolingCheck(p.schooling, category, ctx.studies, legalCountry === "BR");
  if (schooling) checks.push(schooling);

  // 3. Sinais do anúncio que impedem menores
  if (minor) {
    const br = legalCountry === "BR";
    for (const kind of p.restrictions) {
      if (kind === "ADULT_ONLY")
        checks.push({ kind: "restriction", status: "INELIGIBLE", title: "A vaga exige 18 anos ou mais", detail: "O anúncio pede maioridade.", legalBasis: [] });
      else if (kind === "NIGHT")
        checks.push({
          kind: "restriction",
          status: "INELIGIBLE",
          title: "Trabalho noturno",
          detail: "O anúncio menciona trabalho noturno, proibido para menores de 18 anos.",
          legalBasis: br ? [LEGAL.CF_7_XXXIII, LEGAL.CLT_MENOR] : [LEGAL.DIRETIVA_94_33],
        });
      else if (kind === "HAZARD")
        checks.push({
          kind: "restriction",
          status: "INELIGIBLE",
          title: "Atividade perigosa ou insalubre",
          detail: "O anúncio menciona periculosidade, insalubridade ou atividade de risco, proibidas para menores de 18 anos.",
          legalBasis: br ? [LEGAL.CF_7_XXXIII, LEGAL.LISTA_TIP] : [LEGAL.DIRETIVA_94_33],
        });
      else if (kind === "DRIVING")
        checks.push(
          br
            ? {
                kind: "restriction",
                status: "INELIGIBLE",
                title: "Exige carteira de motorista",
                detail: "No Brasil, a habilitação para dirigir só pode ser obtida a partir dos 18 anos.",
                legalBasis: [LEGAL.CTB_140],
              }
            : {
                kind: "restriction",
                status: "CONDITIONAL",
                title: "Exige carteira de motorista",
                detail: `Confira a idade mínima para dirigir ${inPlace(legalCountry)}.`,
                legalBasis: [],
              },
        );
    }
  }

  // 4. Direito de trabalhar no local da vaga
  if (remote) {
    const scope = p.remoteScope;
    if (!scope.length) {
      checks.push({ kind: "location", status: "UNKNOWN", title: "Restrição de país não informada", detail: "A vaga é remota, mas não diz de quais países aceita candidatos.", legalBasis: [] });
    } else if (scope.includes("WORLDWIDE")) {
      checks.push({ kind: "location", status: "ELIGIBLE", title: "Remota, qualquer país", detail: "A vaga aceita candidatos de qualquer país.", legalBasis: [] });
    } else {
      const expanded = expandScope(scope);
      const where = inPlaces(scope);
      const right = ctx.rights.rights.find((r) => r.status === "FULL" && expanded.has(r.countryCode));
      if (ctx.residence && expanded.has(ctx.residence))
        checks.push({ kind: "location", status: "ELIGIBLE", title: `Aceita candidatos ${where}`, detail: `Você mora ${inPlace(ctx.residence)}, dentro da área aceita pela vaga.`, legalBasis: [] });
      else if (right)
        checks.push({
          kind: "location",
          status: "CONDITIONAL",
          title: `Só aceita candidatos ${where}`,
          detail: `Você tem direito de trabalhar ${inPlace(right.countryCode)} (${right.explanation}) mas não mora lá: confirme se a empresa contrata quem mora fora ou se exige mudança.`,
          legalBasis: right.legalBasis,
        });
      else
        checks.push({
          kind: "location",
          status: "INELIGIBLE",
          title: `Só aceita candidatos ${where}`,
          detail: "Restrição definida pela empresa; seu perfil não tem residência nem direito de trabalho nessa área.",
          legalBasis: [],
        });
    }
  } else if (!p.countryCodes.length) {
    checks.push({ kind: "work_rights", status: "UNKNOWN", title: "Local não identificado", detail: "Não foi possível identificar o país da vaga para conferir o direito de trabalho.", legalBasis: [] });
  } else {
    const rights = p.countryCodes.map((c) => ({ c, r: workRightIn(ctx.rights, c) }));
    const full = rights.find((x) => x.r?.status === "FULL");
    const conditional = rights.find((x) => x.r?.status === "CONDITIONAL");
    const visa = `Exige visto para ${thePlaces(p.countryCodes)}`;
    if (full)
      checks.push({ kind: "work_rights", status: "ELIGIBLE", title: `Pode trabalhar ${inPlace(full.c)}`, detail: full.r!.explanation, legalBasis: full.r!.legalBasis });
    else if (conditional)
      checks.push({
        kind: "work_rights",
        status: "CONDITIONAL",
        title: `Trabalho ${inPlace(conditional.c)} com condições`,
        detail: [conditional.r!.explanation, ...conditional.r!.formalities].join(" "),
        legalBasis: conditional.r!.legalBasis,
      });
    else if (p.visaSponsorship === true)
      checks.push({ kind: "work_rights", status: "CONDITIONAL", title: visa, detail: "Você não tem autorização de trabalho cadastrada para esse país, mas a vaga oferece patrocínio ou ajuda com o visto.", legalBasis: [] });
    else if (p.visaSponsorship === false)
      checks.push({ kind: "work_rights", status: "INELIGIBLE", title: `Exige autorização de trabalho ${inPlaces(p.countryCodes)}`, detail: "A vaga pede autorização de trabalho prévia ou não oferece patrocínio de visto, e o perfil não tem direito de trabalho nesse país.", legalBasis: [] });
    else
      checks.push({ kind: "work_rights", status: "CONDITIONAL", title: visa, detail: "Você não tem autorização de trabalho cadastrada para esse país, e o anúncio não diz se patrocina visto.", legalBasis: [] });
  }

  // 5. Idioma (independente da cidadania)
  const citizenshipRight = !remote ? p.countryCodes.map((c) => workRightIn(ctx.rights, c)).find((r) => r && r.status === "FULL" && r.basis !== "DECLARED_AUTHORIZATION") : undefined;
  const citizenshipNote = citizenshipRight ? " A cidadania garante o direito de trabalhar, mas não substitui o domínio do idioma." : "";
  const demanded = new Map<string, "FLUENT" | "NATIVE">();
  for (const item of p.requiredLanguages) {
    const [lang, demand] = item.split(":");
    if (lang) demanded.set(lang, demand === "NATIVE" ? "NATIVE" : "FLUENT");
  }
  for (const [lang, demand] of demanded) {
    const level = ctx.languages[lang];
    const needed = demand === "NATIVE" ? LEVEL_RANK.C2 : LEVEL_RANK.B2;
    if (!level || LEVEL_RANK[level] < needed)
      checks.push({
        kind: "language",
        status: "CONDITIONAL",
        title: `Pede ${languageName(lang).toLowerCase()} ${demand === "NATIVE" ? "nativo" : "fluente"}`,
        detail: `${level ? `Seu perfil registra ${languageName(lang).toLowerCase()} ${LEVEL_LABEL[level]}.` : `Seu perfil não registra ${languageName(lang).toLowerCase()}.`}${citizenshipNote}`,
        legalBasis: [],
      });
  }
  if (p.language && !demanded.has(p.language)) {
    const level = ctx.languages[p.language];
    if (!level || LEVEL_RANK[level] < LEVEL_RANK.B2)
      checks.push({
        kind: "language",
        status: "CONDITIONAL",
        title: `Anúncio em ${languageName(p.language).toLowerCase()}`,
        detail: `${level ? `Seu perfil registra ${languageName(p.language).toLowerCase()} ${LEVEL_LABEL[level]}` : `Seu perfil não registra ${languageName(p.language).toLowerCase()}`}, abaixo de B2 — o trabalho provavelmente exige o idioma.${citizenshipNote}`,
        legalBasis: [],
      });
  }

  const worst = checks.reduce<EligibilityStatus>((acc, c) => (SEVERITY[c.status] > SEVERITY[acc] ? c.status : acc), "ELIGIBLE");
  const main = checks.filter((c) => c.status === worst).find(Boolean);
  const summary =
    worst === "ELIGIBLE" ? "Nenhum impedimento identificado." : worst === "UNKNOWN" ? `Falta informação: ${main?.title.replace(/^./, (x) => x.toLowerCase())}.` : (main?.title ?? "");
  return { status: worst, summary, checks: checks.sort((a, b) => SEVERITY[b.status] - SEVERITY[a.status]), needsGuardian };
}
