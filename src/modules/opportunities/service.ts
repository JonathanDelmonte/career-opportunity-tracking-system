import "server-only";
import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { ProfileEligibilityContext } from "@/modules/eligibility/posting";
import type { EligibilityStatus } from "@/modules/eligibility/minors";
import { NotFoundError } from "@/modules/profiles/access";
import { identifiersOf } from "@/modules/ai/digest";
import { hideOwnData } from "@/modules/ai/privacy";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { POSTING_MATCH_SELECT } from "@/modules/search/matching";
import { tidyText } from "@/modules/sources/text";
import type { MatchStatus, Prisma } from "@/generated/prisma/client";
import { withAdText } from "./ad-text";
import { jobBreakdown, postingFilter, type JobBreakdown } from "./breakdown";
import { evaluationData, evaluatorFor, refreshStaleMatches, storeEvaluations, type Evaluation } from "./evaluations";
import { homeCountry, type OpportunityFilters, type OpportunityPage, type StatusTab } from "./filters";
import { AD_TEXT_MAX, AD_TEXT_MIN } from "./labels";

export const PAGE_SIZE = 30;

export const STATUS_BY_TAB: Record<StatusTab, MatchStatus[]> = {
  new: ["NEW"],
  saved: ["SAVED"],
  discarded: ["DISCARDED"],
  all: ["NEW", "SAVED"],
};

/** O que o cartão de uma vaga mostra. */
export const CARD_SELECT = {
  ...POSTING_MATCH_SELECT,
  url: true,
  sourceUrl: true,
  ownerProfileId: true,
  employmentText: true,
  salaryText: true,
  firstSeenAt: true,
} as const;

export type CardPosting = Prisma.OpportunityGetPayload<{ select: typeof CARD_SELECT }>;

/** Candidatura da vaga: o bastante para mostrar a etapa e o link. */
export const APPLICATION_SELECT = { id: true, stage: true } as const;

/** As vagas mostradas, com o texto que a pessoa colou. Refaz a elegibilidade cuja chave não confere (perfil, vaga ou regras mudaram). */
async function refreshShown<T extends { id: string; eligibilityKey: string | null; adText: string | null; opportunity: CardPosting }>(
  stored: T[],
  ctx: ProfileEligibilityContext,
): Promise<(Omit<T, keyof Evaluation> & Evaluation)[]> {
  const evaluate = evaluatorFor(ctx);
  const rows = stored.map((row) => ({ ...row, opportunity: withAdText(row.opportunity, row.adText) }));
  const checked = rows.map((row) => ({ row, id: row.id, evaluation: evaluate(row.opportunity) }));
  await storeEvaluations(checked.filter((c) => c.row.eligibilityKey !== c.evaluation.eligibilityKey));
  return checked.map((c) => ({ ...c.row, ...c.evaluation }));
}

/** A lista com os filtros e as contagens de cada um. `at` é a página do menu, cujo filtro vale também para as abas. */
export async function listMatches(userId: string, profileId: string, filters: OpportunityFilters, at: OpportunityPage | null = null) {
  // Primeiro a avaliação atual de todos os resultados; depois as contagens e o filtro por elegibilidade.
  const ctx = await refreshStaleMatches(userId, profileId);
  const home = homeCountry(ctx?.residence ?? null);
  const ofPage = at ? postingFilter(at.fixed, home) : {};
  const base: Prisma.OpportunityMatchWhereInput = { profileId, profile: { userId }, opportunity: ofPage };
  const inTab: Prisma.OpportunityMatchWhereInput = { ...base, status: { in: STATUS_BY_TAB[filters.tab] } };
  const where: Prisma.OpportunityMatchWhereInput = {
    ...inTab,
    ...(filters.eligibility ? { eligibilityStatus: filters.eligibility } : {}),
    ...(filters.operationId ? { operationIds: { has: filters.operationId } } : {}),
    ...(filters.source ? { foundVia: { has: filters.source } } : {}),
    opportunity: { AND: [ofPage, postingFilter(filters, home)] },
  };
  const total = await prisma.opportunityMatch.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const [rows, byStatus, byEligibility, breakdown] = await Promise.all([
    prisma.opportunityMatch.findMany({
      where,
      orderBy:
        filters.sort === "score"
          ? [{ aiScore: { sort: "desc", nulls: "last" } }, { firstMatchedAt: "desc" }, { id: "asc" }]
          : [{ firstMatchedAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { opportunity: { select: CARD_SELECT }, application: { select: APPLICATION_SELECT } },
    }),
    prisma.opportunityMatch.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.opportunityMatch.groupBy({ by: ["eligibilityStatus"], where: inTab, _count: { _all: true } }),
    jobBreakdown(inTab, home),
  ]);
  const fresh = ctx ? await refreshShown(rows, ctx) : [];
  const statusCount = Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])) as Partial<Record<MatchStatus, number>>;
  const eligibilityCount = Object.fromEntries(byEligibility.map((g) => [g.eligibilityStatus ?? "UNKNOWN", g._count._all])) as Partial<Record<EligibilityStatus, number>>;
  return {
    rows: fresh,
    total,
    page,
    pages,
    statusCount,
    eligibilityCount,
    /** As vagas da aba, por tipo, área e lugar. */
    breakdown,
    home,
  };
}

/** As vagas encontradas para o perfil, ou por uma operação dele, sem as descartadas. */
export async function foundJobs(userId: string, profileId: string, operationId: string | null = null): Promise<JobBreakdown & { home: string }> {
  const personal = await prisma.personalInformation.findFirst({ where: { profileId, profile: { userId } }, select: { countryOfResidence: true } });
  const home = homeCountry(personal?.countryOfResidence ?? null);
  const found = { profileId, profile: { userId }, status: { in: STATUS_BY_TAB.all }, ...(operationId ? { operationIds: { has: operationId } } : {}) };
  return { ...(await jobBreakdown(found, home)), home };
}

/** Vaga encontrada para o perfil, com as outras fontes em que ela aparece. Marca como vista. */
export async function getMatch(userId: string, matchId: string) {
  if (!matchId || typeof matchId !== "string") throw new NotFoundError("Vaga não encontrada");
  const match = await prisma.opportunityMatch.findFirst({
    where: { id: matchId, profile: { userId } },
    include: {
      opportunity: { select: { ...CARD_SELECT, description: true, lastSeenAt: true, closedAt: true, expiresAt: true } },
      profile: { select: { id: true, label: true } },
      application: { select: APPLICATION_SELECT },
    },
  });
  if (!match || (match.opportunity.ownerProfileId && match.opportunity.ownerProfileId !== match.profileId)) throw new NotFoundError("Vaga não encontrada");
  const profileId = match.profileId;

  const [duplicates, operations, ctx] = await Promise.all([
    // A mesma vaga em outras fontes: as públicas e as que chegaram pelos canais privados deste perfil.
    prisma.opportunity.findMany({
      where: { canonicalId: match.opportunityId, OR: [{ ownerProfileId: null }, { ownerProfileId: profileId }] },
      select: { id: true, source: true, url: true, sourceUrl: true, title: true, company: true, closedAt: true, firstSeenAt: true },
      orderBy: { firstSeenAt: "asc" },
    }),
    match.operationIds.length
      ? prisma.searchOperation.findMany({ where: { id: { in: match.operationIds }, profileId }, select: { id: true, name: true } })
      : Promise.resolve([]),
    eligibilityContextFor(profileId),
  ]);
  const [fresh] = await refreshShown([match], ctx);
  if (!match.seenAt) await prisma.opportunityMatch.update({ where: { id: match.id }, data: { seenAt: new Date() } });
  return { ...fresh!, duplicates, operations };
}

export async function setMatchStatus(userId: string, profileId: string, matchId: string, status: MatchStatus, meta: RequestMeta) {
  const match = await prisma.opportunityMatch.findFirst({ where: { id: matchId, profileId, profile: { userId } }, select: { id: true, status: true } });
  if (!match) throw new NotFoundError("Vaga não encontrada");
  if (match.status === status) return;
  await prisma.opportunityMatch.update({ where: { id: match.id }, data: { status, statusChangedAt: new Date(), seenAt: new Date() } });
  await audit({ action: "opportunity.status", userId, profileId, entityType: "opportunity", entityId: match.id, metadata: { from: match.status, to: status }, ...meta });
}

/** Erro mostrado à pessoa no formulário do texto da vaga. */
export class AdTextError extends Error {}

/** Guarda o texto do anúncio que a pessoa colou, só para este perfil. Nulo volta ao que a fonte mandou. */
export async function setAdText(userId: string, profileId: string, matchId: string, pasted: string | null, meta: RequestMeta): Promise<void> {
  const [match, user] = await Promise.all([
    prisma.opportunityMatch.findFirst({
      where: { id: matchId, profileId, profile: { userId } },
      select: { id: true, opportunity: { select: { ...POSTING_MATCH_SELECT, description: true } } },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
  ]);
  if (!match) throw new NotFoundError("Vaga não encontrada");
  let adText: string | null = null;
  if (pasted !== null) {
    // Quem copia a página inteira traz junto o próprio nome e o próprio contato, que nunca vão para a IA.
    adText = hideOwnData(tidyText(pasted).slice(0, AD_TEXT_MAX), identifiersOf(await loadProfileAggregate(userId, profileId)), [user?.email]);
    if (adText.length < AD_TEXT_MIN) throw new AdTextError("Cole o texto da vaga, com pelo menos uma frase.");
  }
  const o = withAdText(match.opportunity, adText);
  const evaluation = evaluatorFor(await eligibilityContextFor(profileId))(o);
  await prisma.$transaction([
    prisma.opportunityMatch.update({ where: { id: match.id }, data: { adText, adTextAt: adText ? new Date() : null, ...evaluationData(evaluation) } }),
    // A candidatura tem a própria cópia do anúncio, de onde saem o e-mail da empresa e o idioma.
    prisma.application.updateMany({ where: { matchId: match.id }, data: { description: o.description, language: o.language } }),
  ]);
  await audit({ action: adText ? "opportunity.ad_text.save" : "opportunity.ad_text.remove", userId, profileId, entityType: "opportunity", entityId: match.id, ...meta });
}

/** Marca como vistas as vagas novas listadas (ex.: ao abrir pelo aviso). */
export async function markSeen(userId: string, profileId: string, ids: string[]) {
  if (!ids.length) return;
  await prisma.opportunityMatch.updateMany({ where: { id: { in: ids }, profileId, profile: { userId }, seenAt: null }, data: { seenAt: new Date() } });
}

/** Números do perfil para o painel. */
export async function opportunitySummary(userId: string, profileId: string) {
  await refreshStaleMatches(userId, profileId);
  const base = { profileId, profile: { userId } };
  const [unseen, saved, eligibleNew] = await Promise.all([
    prisma.opportunityMatch.count({ where: { ...base, status: "NEW", seenAt: null } }),
    prisma.opportunityMatch.count({ where: { ...base, status: "SAVED" } }),
    prisma.opportunityMatch.count({ where: { ...base, status: "NEW", seenAt: null, eligibilityStatus: { in: ["ELIGIBLE", "CONDITIONAL"] } } }),
  ]);
  return { unseen, saved, eligibleNew };
}
