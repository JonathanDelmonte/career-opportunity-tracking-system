import "server-only";
import { cache } from "react";
import type { LanguageLevel } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { countryFacts } from "./facts";
import { occupationBySlug, OCCUPATIONS, type Occupation } from "./occupations";
import { rankCountries, readWeights, type RankedCountry, type RankingProfile, type Weights } from "./ranking";

/** O que o perfil ativo muda nas telas de mercado: idiomas, direito de trabalho, idade, pesos e profissão. */

export interface MarketContext {
  profile: { id: string; label: string };
  isMinor: boolean;
  /** Menos de 25 anos: usa o desemprego de jovens. */
  young: boolean;
  ranking: RankingProfile;
  weights: Weights;
  /** Pesos diferentes dos padrões. */
  customWeights: boolean;
  /** Profissão escolhida para as comparações; a de desenvolvimento de software enquanto não há escolha. */
  occupation: Occupation;
}

const YOUNG_UNTIL = 25;

/** Null quando o perfil não é da conta. */
export const marketContext = cache(async (userId: string, profileId: string): Promise<MarketContext | null> => {
  const profile = await prisma.profile.findFirst({ where: { id: profileId, userId }, select: { id: true, label: true, marketPreference: true } });
  if (!profile) return null;
  const { age, rights, languages, residence } = await eligibilityContextFor(profile.id);
  return {
    profile: { id: profile.id, label: profile.label },
    isMinor: age !== null && age < 18,
    young: age !== null && age < YOUNG_UNTIL,
    ranking: {
      languages: Object.entries(languages).map(([language, level]) => ({ language, level: level as LanguageLevel })),
      // Sem nacionalidade nem autorização registrada, não dá para dizer que falta direito: só que falta o dado.
      rights: rights.rights.length ? rights : null,
      residence,
    },
    weights: readWeights(profile.marketPreference?.weights),
    customWeights: Boolean(profile.marketPreference?.weights),
    occupation: occupationBySlug(profile.marketPreference?.occupation) ?? OCCUPATIONS[0]!,
  };
});

export const profileRanking = async (context: MarketContext, now: Date): Promise<RankedCountry[]> =>
  rankCountries(await countryFacts(now, { young: context.young }), context.ranking, context.weights, now);
