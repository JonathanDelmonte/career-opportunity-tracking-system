import "server-only";
import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { evaluatePostingEligibility, evaluationKey, evaluationPrefix, type PostingEligibility, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import type { EligibilityStatus } from "@/modules/eligibility/minors";
import { NotFoundError } from "@/modules/profiles/access";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { POSTING_MATCH_SELECT } from "@/modules/search/matching";
import type { MatchStatus, Prisma } from "@/generated/prisma/client";

export const PAGE_SIZE = 30;

export type StatusTab = "new" | "saved" | "discarded" | "all";
export const STATUS_TABS: { value: StatusTab; label: string }[] = [
  { value: "new", label: "Novas" },
  { value: "saved", label: "Salvas" },
  { value: "all", label: "Todas" },
  { value: "discarded", label: "Descartadas" },
];

export interface OpportunityFilters {
  tab: StatusTab;
  eligibility: EligibilityStatus | null;
  operationId: string | null;
  source: string | null;
  q: string | null;
  /** "recent" (padrão) ou "score": maior nota da análise de IA primeiro (sem nota no fim). */
  sort: "recent" | "score";
  page: number;
}

const ELIGIBILITY = new Set(["ELIGIBLE", "CONDITIONAL", "UNKNOWN", "INELIGIBLE"]);

/** Lê os filtros da URL, ignorando o que não for válido. */
export function parseFilters(params: Record<string, string | string[] | undefined>): OpportunityFilters {
  const one = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  const tab = one("aba");
  const eligibility = one("elegibilidade");
  const page = Number(one("pagina") ?? "1");
  return {
    tab: tab === "saved" || tab === "discarded" || tab === "all" ? tab : "new",
    eligibility: eligibility && ELIGIBILITY.has(eligibility) ? (eligibility as EligibilityStatus) : null,
    operationId: one("operacao"),
    source: one("fonte"),
    q: one("q")?.slice(0, 80) ?? null,
    sort: one("ordem") === "nota" ? "score" : "recent",
    page: Number.isInteger(page) && page > 0 && page < 1000 ? page : 1,
  };
}

const STATUS_BY_TAB: Record<StatusTab, MatchStatus[]> = {
  new: ["NEW"],
  saved: ["SAVED"],
  discarded: ["DISCARDED"],
  all: ["NEW", "SAVED"],
};

const CARD_SELECT = {
  ...POSTING_MATCH_SELECT,
  url: true,
  sourceUrl: true,
  ownerProfileId: true,
  employmentText: true,
  salaryText: true,
  firstSeenAt: true,
} as const;

type CardPosting = Prisma.OpportunityGetPayload<{ select: typeof CARD_SELECT }>;

/** Candidatura da vaga: o bastante para mostrar a etapa e o link. */
const APPLICATION_SELECT = { id: true, stage: true } as const;

/** Campos da vaga que a avaliação de elegibilidade usa. */
const ELIGIBILITY_SELECT = {
  category: true,
  workMode: true,
  countryCodes: true,
  remoteScope: true,
  language: true,
  requiredLanguages: true,
  restrictions: true,
  visaSponsorship: true,
} as const;

const REFRESH_BATCH = 200;

/**
 * Refaz a elegibilidade de todos os resultados do perfil avaliados com outro perfil (idade, cidadanias,
 * idiomas...) ou com outra versão das regras, e dos que perderam a chave porque a vaga mudou na fonte.
 * Roda antes de contar e filtrar: assim os números por elegibilidade, o filtro e o painel usam a
 * avaliação atual, e não só as vagas da página aberta. Devolve o contexto do perfil (null se não for da conta).
 */
export async function refreshStaleMatches(userId: string, profileId: string): Promise<ProfileEligibilityContext | null> {
  const owned = await prisma.profile.count({ where: { id: profileId, userId } });
  if (!owned) return null;
  const ctx = await eligibilityContextFor(profileId);
  const prefix = evaluationPrefix(ctx);
  for (;;) {
    const rows = await prisma.opportunityMatch.findMany({
      where: { profileId, OR: [{ eligibilityKey: null }, { NOT: { eligibilityKey: { startsWith: prefix } } }] },
      select: { id: true, opportunity: { select: ELIGIBILITY_SELECT } },
      take: REFRESH_BATCH,
    });
    if (!rows.length) break;
    await prisma.$transaction(
      rows.map((r) => {
        const e = evaluatePostingEligibility(r.opportunity, ctx);
        return prisma.opportunityMatch.update({
          where: { id: r.id },
          data: { eligibilityStatus: e.status, eligibility: e as unknown as Prisma.InputJsonValue, eligibilityKey: evaluationKey(ctx, r.opportunity) },
        });
      }),
    );
    if (rows.length < REFRESH_BATCH) break;
  }
  return ctx;
}

/** Refaz a elegibilidade das vagas mostradas cuja chave não confere (perfil, vaga ou regras mudaram). */
async function refreshEligibility<T extends { id: string; eligibilityKey: string | null; eligibility: unknown; eligibilityStatus: string | null; opportunity: CardPosting }>(
  rows: T[],
  ctx: ProfileEligibilityContext,
): Promise<T[]> {
  const keys = new Map(rows.map((r) => [r.id, evaluationKey(ctx, r.opportunity)]));
  const stale = rows.filter((r) => r.eligibilityKey !== keys.get(r.id));
  if (!stale.length) return rows;
  const updated = new Map<string, PostingEligibility>();
  for (const r of stale) updated.set(r.id, evaluatePostingEligibility(r.opportunity, ctx));
  await prisma.$transaction(
    [...updated].map(([id, e]) =>
      prisma.opportunityMatch.update({
        where: { id },
        data: { eligibilityStatus: e.status, eligibility: e as unknown as Prisma.InputJsonValue, eligibilityKey: keys.get(id)! },
      }),
    ),
  );
  return rows.map((r) => {
    const e = updated.get(r.id);
    return e ? { ...r, eligibility: e, eligibilityStatus: e.status, eligibilityKey: keys.get(r.id)! } : r;
  });
}

export async function listMatches(userId: string, profileId: string, filters: OpportunityFilters) {
  // Primeiro a avaliação atual de todos os resultados; depois as contagens e o filtro por elegibilidade.
  const ctx = await refreshStaleMatches(userId, profileId);
  const base: Prisma.OpportunityMatchWhereInput = { profileId, profile: { userId } };
  const where: Prisma.OpportunityMatchWhereInput = {
    ...base,
    status: { in: STATUS_BY_TAB[filters.tab] },
    ...(filters.eligibility ? { eligibilityStatus: filters.eligibility } : {}),
    ...(filters.operationId ? { operationIds: { has: filters.operationId } } : {}),
    ...(filters.source ? { foundVia: { has: filters.source } } : {}),
    ...(filters.q
      ? {
          opportunity: {
            OR: [{ title: { contains: filters.q, mode: "insensitive" } }, { company: { contains: filters.q, mode: "insensitive" } }],
          },
        }
      : {}),
  };
  const [rows, total, byStatus, byEligibility] = await Promise.all([
    prisma.opportunityMatch.findMany({
      where,
      orderBy:
        filters.sort === "score"
          ? [{ aiScore: { sort: "desc", nulls: "last" } }, { firstMatchedAt: "desc" }, { id: "asc" }]
          : [{ firstMatchedAt: "desc" }, { id: "asc" }],
      skip: (filters.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { opportunity: { select: CARD_SELECT }, application: { select: APPLICATION_SELECT } },
    }),
    prisma.opportunityMatch.count({ where }),
    prisma.opportunityMatch.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.opportunityMatch.groupBy({ by: ["eligibilityStatus"], where: { ...base, status: { in: STATUS_BY_TAB[filters.tab] } }, _count: { _all: true } }),
  ]);
  const fresh = ctx && rows.length ? await refreshEligibility(rows, ctx) : rows;
  const statusCount = Object.fromEntries(byStatus.map((g) => [g.status, g._count._all])) as Partial<Record<MatchStatus, number>>;
  const eligibilityCount = Object.fromEntries(byEligibility.map((g) => [g.eligibilityStatus ?? "UNKNOWN", g._count._all])) as Partial<Record<EligibilityStatus, number>>;
  return {
    rows: fresh.map((r) => ({ ...r, eligibility: r.eligibility as PostingEligibility | null })),
    total,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    statusCount,
    eligibilityCount,
  };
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
  const [fresh] = await refreshEligibility([match], ctx);
  if (!match.seenAt) await prisma.opportunityMatch.update({ where: { id: match.id }, data: { seenAt: new Date() } });
  return { ...fresh!, eligibility: fresh!.eligibility as PostingEligibility | null, duplicates, operations };
}

export async function setMatchStatus(userId: string, profileId: string, matchId: string, status: MatchStatus, meta: RequestMeta) {
  const match = await prisma.opportunityMatch.findFirst({ where: { id: matchId, profileId, profile: { userId } }, select: { id: true, status: true } });
  if (!match) throw new NotFoundError("Vaga não encontrada");
  if (match.status === status) return;
  await prisma.opportunityMatch.update({ where: { id: match.id }, data: { status, statusChangedAt: new Date(), seenAt: new Date() } });
  await audit({ action: "opportunity.status", userId, profileId, entityType: "opportunity", entityId: match.id, metadata: { from: match.status, to: status }, ...meta });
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
