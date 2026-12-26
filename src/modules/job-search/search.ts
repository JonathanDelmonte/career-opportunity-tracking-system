import "server-only";
import { prisma } from "@/lib/db";
import type { MatchStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { withAdText } from "@/modules/opportunities/ad-text";
import { evaluationData, evaluatorFor, type Evaluation } from "@/modules/opportunities/evaluations";
import { APPLICATION_SELECT, CARD_SELECT, setMatchStatus, type CardPosting } from "@/modules/opportunities/service";
import { NotFoundError } from "@/modules/profiles/access";
import { classifyPending, postingWhere } from "@/modules/search/filter";
import { POSTING_MATCH_SELECT, prepareCriteria } from "@/modules/search/matching";
import { placesOf } from "@/modules/search/places";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { expandScope } from "@/modules/sources/location";
import { toCriteria, type JobSearch } from "./criteria";

/**
 * Pesquisa avulsa nas vagas públicas que o Farol já tem: as das listas, as dos quadros de empresas que alguém
 * acompanha e as que as fontes devolveram. Nada fica guardado no perfil, a não ser o que a pessoa salvar.
 */

export const JOBS_PER_PAGE = 30;
/** Com menos vagas do que isto, vale mostrar o que há em volta da pesquisa. */
const FEW = 10;

export interface FoundJob {
  posting: CardPosting;
  evaluation: Evaluation;
  /** Já está nas Oportunidades do perfil. */
  match: { id: string; status: MatchStatus; application: Prisma.ApplicationGetPayload<{ select: typeof APPLICATION_SELECT }> | null } | null;
}

/** Uma pesquisa parecida com esta que acha mais vagas. */
export interface NearbyJobs {
  kind: "description" | "remote" | "country" | "anywhere" | "mode" | "level" | "area" | "date";
  count: number;
  /** País de "country" e "remote", quando há. */
  country: string | null;
  criteria: JobSearch;
}

export interface JobSearchResult {
  items: FoundJob[];
  total: number;
  page: number;
  pages: number;
  /** Vagas que combinam, mas não dizem o contrato, o nível ou a área pedidos. */
  uninformed: number;
  /** Sem lugar na pesquisa: quantas servem a quem mora no país da pessoa. */
  atHome: { country: string; count: number } | null;
  nearby: NearbyJobs[];
}

/** A pesquisa pede algo que muitos anúncios não informam. */
const asksDetails = (s: JobSearch) => s.areas.length + s.contractTypes.length + s.seniorities.length > 0;
const hasPlace = (s: JobSearch) => s.countries.length + s.cities.length + s.excludedCountries.length > 0;

function whereOf(search: JobSearch, now: Date, uninformed: boolean): Prisma.OpportunityWhereInput {
  const matches = postingWhere(prepareCriteria(toCriteria(search)), now, { explicit: !uninformed });
  // A mesma vaga em duas fontes aparece uma vez: a cópia só entra quando a primeira não serve à pesquisa.
  return { ownerProfileId: null, AND: [matches, { OR: [{ canonicalId: null }, { canonical: { is: { NOT: matches } } }] }] };
}

/** Pesquisas em volta desta, cada uma sem uma das condições. */
function around(s: JobSearch, residence: string | null): Omit<NearbyJobs, "count">[] {
  const out: Omit<NearbyJobs, "count">[] = [];
  const add = (kind: NearbyJobs["kind"], change: Partial<JobSearch>, country: string | null = null) => void out.push({ kind, country, criteria: { ...s, ...change } });
  const lands = [...new Set(placesOf(s.cities).flatMap((p) => p.country ?? []))];
  if (s.keywords.length && !s.searchDescription) add("description", { searchDescription: true });
  if (s.cities.length && lands.length === 1) add("country", { cities: [], countries: lands }, lands[0]);
  if (s.workModes.length && !s.workModes.includes("REMOTE")) {
    const country = residence && !expandScope(s.excludedCountries).has(residence) ? residence : null;
    add("remote", { cities: [], countries: country ? [country] : [], workModes: ["REMOTE"] }, country);
  }
  if (hasPlace(s)) add("anywhere", { cities: [], countries: [], excludedCountries: [] });
  if (s.workModes.length === 1 && s.workModes[0] === "REMOTE") add("mode", { workModes: [] });
  if (s.contractTypes.length + s.seniorities.length && s.keywords.length + s.areas.length) add("level", { contractTypes: [], seniorities: [] });
  if (s.areas.length && s.keywords.length) add("area", { areas: [] });
  if (s.maxAgeDays) add("date", { maxAgeDays: null });
  return out;
}

export async function searchJobs(
  profileId: string,
  { criteria, uninformed, page }: { criteria: JobSearch; uninformed: boolean; page: number },
  { ctx, now }: { ctx: ProfileEligibilityContext; now: Date },
): Promise<JobSearchResult> {
  await classifyPending();
  const where = whereOf(criteria, now, uninformed);
  const countOf = (search: JobSearch, all = uninformed) => prisma.opportunity.count({ where: whereOf(search, now, all) });
  const home = ctx.residence;
  const [total, withUninformed, homeCount] = await Promise.all([
    prisma.opportunity.count({ where }),
    !uninformed && asksDetails(criteria) ? countOf(criteria, true) : null,
    home && !hasPlace(criteria) ? countOf({ ...criteria, countries: [home] }) : null,
  ]);
  const pages = Math.max(1, Math.ceil(total / JOBS_PER_PAGE));
  const shown = Math.min(page, pages);
  const [rows, nearby] = await Promise.all([
    prisma.opportunity.findMany({
      where,
      select: CARD_SELECT,
      orderBy: [{ postedAt: { sort: "desc", nulls: "last" } }, { firstSeenAt: "desc" }, { id: "asc" }],
      skip: (shown - 1) * JOBS_PER_PAGE,
      take: JOBS_PER_PAGE,
    }),
    total < FEW ? Promise.all(around(criteria, home).map(async (n) => ({ ...n, count: await countOf(n.criteria) }))) : [],
  ]);
  const matches = await prisma.opportunityMatch.findMany({
    where: { profileId, opportunityId: { in: rows.flatMap((r) => [r.id, ...(r.canonicalId ? [r.canonicalId] : [])]) } },
    select: { id: true, status: true, opportunityId: true, adText: true, application: { select: APPLICATION_SELECT } },
  });
  const byPosting = new Map(matches.map((m) => [m.opportunityId, m]));
  const evaluate = evaluatorFor(ctx);
  return {
    items: rows.map((row) => {
      const match = byPosting.get(row.id) ?? byPosting.get(row.canonicalId ?? "") ?? null;
      const posting = withAdText(row, match?.adText ?? null);
      return { posting, evaluation: evaluate(posting), match: match && { id: match.id, status: match.status, application: match.application } };
    }),
    total,
    page: shown,
    pages,
    uninformed: withUninformed === null ? 0 : withUninformed - total,
    atHome: homeCount !== null && homeCount < total ? { country: home!, count: homeCount } : null,
    // O que é parte desta mesma lista não ajuda: só o que acha vagas a mais.
    nearby: nearby.filter((n) => n.count > (n.kind === "remote" ? 0 : total)),
  };
}

/** Guarda nas Oportunidades do perfil uma vaga achada na pesquisa. */
export async function saveFoundJob(userId: string, profileId: string, opportunityId: string, meta: RequestMeta): Promise<{ matchId: string }> {
  const found = await prisma.opportunity.findFirst({ where: { id: opportunityId, ownerProfileId: null }, select: { ...POSTING_MATCH_SELECT, canonical: { select: POSTING_MATCH_SELECT } } });
  if (!found) throw new NotFoundError("Vaga não encontrada");
  // A vaga de referência das cópias, a mesma que as operações guardam, enquanto estiver aberta.
  const posting = found.canonical && !found.canonical.closedAt ? found.canonical : found;
  const key = { profileId_opportunityId: { profileId, opportunityId: posting.id } };
  const now = new Date();
  const known = await prisma.opportunityMatch.findUnique({ where: key, select: { id: true } });
  if (!known) {
    const { count } = await prisma.opportunityMatch.createMany({
      data: [
        {
          profileId,
          opportunityId: posting.id,
          status: "SAVED",
          statusChangedAt: now,
          seenAt: now,
          operationIds: [],
          foundVia: [...new Set([posting.source, found.source])],
          ...evaluationData(evaluatorFor(await eligibilityContextFor(profileId))(posting)),
          firstMatchedAt: now,
          lastMatchedAt: now,
        },
      ],
      // Dois cliques ou uma operação ao mesmo tempo: vale a linha que chegou primeiro.
      skipDuplicates: true,
    });
    if (count) {
      const { id } = await prisma.opportunityMatch.findUniqueOrThrow({ where: key, select: { id: true } });
      await audit({ action: "opportunity.status", userId, profileId, entityType: "opportunity", entityId: id, metadata: { from: null, to: "SAVED" }, ...meta });
      return { matchId: id };
    }
  }
  const { id } = known ?? (await prisma.opportunityMatch.findUniqueOrThrow({ where: key, select: { id: true } }));
  await setMatchStatus(userId, profileId, id, "SAVED", meta);
  return { matchId: id };
}
