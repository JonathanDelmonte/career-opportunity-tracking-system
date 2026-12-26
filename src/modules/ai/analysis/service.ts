import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import type { PostingEligibility } from "@/modules/eligibility/posting";
import { withAdText } from "@/modules/opportunities/ad-text";
import { loadProfileAggregate, type ProfileAggregate } from "@/modules/profiles/aggregate";
import { buildDigest, type ProfileDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { postingBlock, systemPrompt } from "../prompts";
import { verifyText } from "../verifier";
import { ANALYSIS_INSTRUCTIONS, AnalysisExtraction } from "./extraction";
import { checkedNote, scoreAnalysis, SCORING_VERSION, type CriterionResult, type Recommendation, type RequirementResult, type ScoringPosting, type ScoringProfile } from "./scoring";

/** Descrição do anúncio enviada na análise (cabe no plano gratuito do Groq junto com o perfil). */
const DESCRIPTION_MAX = 6_000;
const OUTPUT_MAX = 8_000;
const KEEP_PER_MATCH = 5;

export const POSTING_AI_SELECT = {
  title: true,
  company: true,
  locationText: true,
  workMode: true,
  contractType: true,
  employmentText: true,
  salaryText: true,
  language: true,
  description: true,
  category: true,
  seniority: true,
  countryCodes: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  requiredLanguages: true,
  restrictions: true,
  visaSponsorship: true,
  contentHash: true,
} as const;

/** A vaga do perfil, com os campos que a IA e a nota usam e o texto que a pessoa colou, se houver. */
export async function loadMatchForAi(userId: string, profileId: string, matchId: string) {
  const match = await prisma.opportunityMatch.findFirst({
    where: { id: matchId, profileId, profile: { userId } },
    include: { opportunity: { select: POSTING_AI_SELECT } },
  });
  if (!match) throw new AiTaskError("A vaga não existe mais neste perfil.");
  return { ...match, opportunity: withAdText(match.opportunity, match.adText) };
}

export type MatchForAi = Awaited<ReturnType<typeof loadMatchForAi>>;

/** Resumo dos dados usados na análise: mudou o perfil, a vaga ou a elegibilidade, a análise fica desatualizada. */
export function analysisInputKey(digest: Pick<ProfileDigest, "text">, match: Pick<MatchForAi, "eligibilityStatus" | "opportunity">): string {
  // A experiência somada muda sozinha com o tempo num emprego atual; não conta para a chave.
  const stable = digest.text
    .split("\n")
    .filter((l) => !l.startsWith("Experiência profissional somada"))
    .join("\n");
  const o = match.opportunity;
  const basis = [SCORING_VERSION, stable, o.title, o.company, o.description, o.contentHash, match.eligibilityStatus];
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex").slice(0, 24);
}

export function analysisDigest(profile: ProfileAggregate): ProfileDigest {
  return buildDigest(profile, { details: "short", preferences: true, instructionScopes: ["ALL"] });
}

export function scoringProfileOf(profile: ProfileAggregate, digest: ProfileDigest): ScoringProfile {
  const languages: Record<string, string> = {};
  const primary = profile.primaryLanguage.slice(0, 2).toLowerCase();
  if (primary) languages[primary] = "NATIVE";
  for (const l of profile.languages) languages[l.language.slice(0, 2).toLowerCase()] = l.level;
  const pref = profile.preferences;
  return {
    refs: digest.refs,
    skills: profile.skills.map((s) => ({ id: s.id, name: s.name, status: s.status })),
    experienceMonths: digest.experienceMonths,
    educations: profile.educations.map((e) => ({ id: e.id, level: e.level, status: e.status })),
    languages,
    preferences: pref
      ? {
          workModes: pref.workModes,
          contractTypes: pref.contractTypes,
          salaryMin: pref.salaryMin,
          salaryCurrency: pref.salaryCurrency,
          salaryPeriod: pref.salaryPeriod,
          openToRelocation: pref.openToRelocation,
          relocationCountries: pref.relocationCountries,
        }
      : null,
    residence: profile.personal?.countryOfResidence ?? null,
    fidelity: digest.fidelity,
  };
}

export function scoringPostingOf(match: MatchForAi): ScoringPosting {
  const o = match.opportunity;
  const eligibility = match.eligibility as PostingEligibility | null;
  return {
    workMode: o.workMode,
    contractType: o.contractType,
    category: o.category,
    seniority: o.seniority,
    countryCodes: o.countryCodes,
    salaryMin: o.salaryMin,
    salaryMax: o.salaryMax,
    salaryCurrency: o.salaryCurrency,
    salaryPeriod: o.salaryPeriod,
    language: o.language,
    requiredLanguages: o.requiredLanguages,
    eligibilityStatus: match.eligibilityStatus,
    eligibilitySummary: eligibility?.summary ?? null,
    text: [o.title, o.company, o.description].filter(Boolean).join("\n"),
  };
}

export async function runMatchAnalysis(task: AiTask, ctx: { deadline: number }) {
  if (!task.matchId) throw new AiTaskError("Tarefa sem vaga associada.");
  const match = await loadMatchForAi(task.userId, task.profileId, task.matchId);
  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const digest = analysisDigest(profile);
  const o = match.opportunity;
  const prompt = [digest.text, "", "VAGA", postingBlock(o, DESCRIPTION_MAX), "", ANALYSIS_INSTRUCTIONS].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "analysis",
    system: systemPrompt("ler o anúncio de vaga e apontar, para cada requisito, as evidências do perfil.", digest.isMinor),
    prompt,
    schemaName: "analise_de_vaga",
    schema: AnalysisExtraction,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const posting = scoringPostingOf(match);
  const result = scoreAnalysis(res.data, scoringProfileOf(profile, digest), posting);
  const jobCtx = { scope: "profile" as const, jobText: posting.text, commentary: true };
  const extraction = {
    summary: verifyText(res.data.summary.slice(0, 600), digest.fidelity, jobCtx).text,
    role: res.data.role.slice(0, 120),
    seniority: res.data.seniority,
    minYearsExperience: Math.max(0, Math.min(30, res.data.minYearsExperience)),
    education: { ...res.data.education, area: res.data.education.area.slice(0, 120) },
    languages: res.data.languages.slice(0, 8),
    attention: res.data.attention.map((a) => checkedNote(a, digest.fidelity, posting.text, 220)).filter(Boolean).slice(0, 6),
    lowData: result.lowData,
    servedModels: res.servedModels,
    costMicroUsd: res.costMicroUsd,
    free: res.free,
  };

  const analysis = await prisma.$transaction(async (tx) => {
    const created = await tx.matchAnalysis.create({
      data: {
        profileId: task.profileId,
        matchId: match.id,
        score: result.score,
        recommendation: result.recommendation,
        criteria: result.criteria as unknown as Prisma.InputJsonValue,
        requirements: result.requirements as unknown as Prisma.InputJsonValue,
        reasons: result.reasons as unknown as Prisma.InputJsonValue,
        extraction: extraction as unknown as Prisma.InputJsonValue,
        inputKey: analysisInputKey(digest, match),
        provider: res.provider,
        model: res.model,
      },
      select: { id: true },
    });
    await tx.opportunityMatch.update({
      where: { id: match.id },
      data: { aiScore: result.score, aiRecommendation: result.recommendation, aiAnalyzedAt: new Date() },
    });
    return created;
  });
  // Guarda as últimas análises de cada vaga.
  const old = await prisma.matchAnalysis.findMany({ where: { matchId: match.id }, orderBy: { createdAt: "desc" }, skip: KEEP_PER_MATCH, select: { id: true } });
  if (old.length) await prisma.matchAnalysis.deleteMany({ where: { id: { in: old.map((x) => x.id) } } });
  return { analysisId: analysis.id, score: result.score, recommendation: result.recommendation };
}

export interface AnalysisView {
  id: string;
  score: number;
  recommendation: Recommendation;
  criteria: CriterionResult[];
  requirements: RequirementResult[];
  reasons: { for: string[]; against: string[] };
  extraction: {
    summary: string;
    role: string;
    seniority: string;
    minYearsExperience: number;
    attention: string[];
    lowData: boolean;
    servedModels?: string[];
    costMicroUsd?: number;
    free?: boolean;
  };
  provider: string;
  model: string;
  createdAt: Date;
  /** O perfil, a vaga ou a elegibilidade mudaram depois da análise. */
  stale: boolean;
}

/** Última análise da vaga, com o aviso de desatualizada. */
export async function latestAnalysis(userId: string, matchId: string): Promise<AnalysisView | null> {
  const row = await prisma.matchAnalysis.findFirst({
    where: { matchId, profile: { userId } },
    orderBy: { createdAt: "desc" },
  });
  if (!row) return null;
  const match = await loadMatchForAi(userId, row.profileId, matchId).catch(() => null);
  let stale = false;
  if (match) {
    const profile = await loadProfileAggregate(userId, row.profileId);
    stale = analysisInputKey(analysisDigest(profile), match) !== row.inputKey;
  }
  return {
    id: row.id,
    score: row.score,
    recommendation: row.recommendation as Recommendation,
    criteria: row.criteria as unknown as CriterionResult[],
    requirements: row.requirements as unknown as RequirementResult[],
    reasons: row.reasons as unknown as { for: string[]; against: string[] },
    extraction: row.extraction as unknown as AnalysisView["extraction"],
    provider: row.provider,
    model: row.model,
    createdAt: row.createdAt,
    stale,
  };
}
