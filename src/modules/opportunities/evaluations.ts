import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { evaluatePostingEligibility, evaluationKey, evaluationPrefix, type PostingEligibility, type PostingEligibilityInput, type ProfileEligibilityContext } from "@/modules/eligibility/posting";
import { ownEligibilityContext } from "@/modules/search/profile-context";
import { withAdText } from "./ad-text";

/** Elegibilidade guardada em cada resultado (OpportunityMatch): quem calcula, quem grava e quem refaz a vencida. */

export interface Evaluation {
  eligibilityStatus: PostingEligibility["status"];
  eligibility: PostingEligibility;
  eligibilityKey: string;
}

/** Avalia vagas para um perfil. Vagas com os mesmos dados têm a mesma chave e a mesma avaliação, feita uma vez só. */
export function evaluatorFor(ctx: ProfileEligibilityContext): (posting: PostingEligibilityInput) => Evaluation {
  const done = new Map<string, Evaluation>();
  return (posting) => {
    const eligibilityKey = evaluationKey(ctx, posting);
    const known = done.get(eligibilityKey);
    if (known) return known;
    const eligibility = evaluatePostingEligibility(posting, ctx);
    const evaluation = { eligibilityStatus: eligibility.status, eligibility, eligibilityKey };
    done.set(eligibilityKey, evaluation);
    return evaluation;
  };
}

/** A avaliação no formato de uma linha nova do Prisma. */
export const evaluationData = ({ eligibility, ...rest }: Evaluation) => ({ ...rest, eligibility: eligibility as unknown as Prisma.InputJsonValue });

/** Grava num comando só a avaliação de vários resultados; cada avaliação diferente viaja uma vez. */
export async function storeEvaluations(rows: { id: string; evaluation: Evaluation }[]): Promise<void> {
  if (!rows.length) return;
  const distinct = new Map(rows.map((r) => [r.evaluation.eligibilityKey, r.evaluation]));
  const evaluations = JSON.stringify([...distinct.values()].map((e) => ({ key: e.eligibilityKey, status: e.eligibilityStatus, data: e.eligibility })));
  await prisma.$executeRaw`
    UPDATE "OpportunityMatch" AS m
    SET "eligibilityStatus" = e."status", "eligibility" = e."data", "eligibilityKey" = e."key"
    FROM unnest(${rows.map((r) => r.id)}::text[], ${rows.map((r) => r.evaluation.eligibilityKey)}::text[]) AS r("id", "key")
    JOIN jsonb_to_recordset(${evaluations}::jsonb) AS e("key" text, "status" text, "data" jsonb) ON e."key" = r."key"
    WHERE m."id" = r."id"`;
}

/** Campos da vaga que a avaliação usa. */
const ELIGIBILITY_SELECT = {
  category: true,
  workMode: true,
  countryCodes: true,
  remoteScope: true,
  language: true,
  requiredLanguages: true,
  restrictions: true,
  schooling: true,
  visaSponsorship: true,
} as const satisfies Prisma.OpportunitySelect;

const BATCH = 1000;

/**
 * Refaz a elegibilidade de todos os resultados do perfil avaliados com outro perfil (idade, cidadanias,
 * idiomas...) ou com outra versão das regras, e dos que perderam a chave porque a vaga mudou na fonte.
 * Roda antes de contar, filtrar e escolher vagas: assim os números, o filtro, o painel e a automação usam a
 * avaliação atual, e não só as vagas da página aberta. Devolve o contexto do perfil (nulo se não for da conta).
 */
export async function refreshStaleMatches(userId: string, profileId: string): Promise<ProfileEligibilityContext | null> {
  const ctx = await ownEligibilityContext(userId, profileId);
  if (!ctx) return null;
  const evaluate = evaluatorFor(ctx);
  for (;;) {
    const rows = await prisma.opportunityMatch.findMany({
      where: { profileId, OR: [{ eligibilityKey: null }, { NOT: { eligibilityKey: { startsWith: evaluationPrefix(ctx) } } }] },
      select: { id: true, adText: true, opportunity: { select: ELIGIBILITY_SELECT } },
      orderBy: { id: "asc" },
      take: BATCH,
    });
    await storeEvaluations(rows.map((r) => ({ id: r.id, evaluation: evaluate(withAdText(r.opportunity, r.adText)) })));
    if (rows.length < BATCH) return ctx;
  }
}
