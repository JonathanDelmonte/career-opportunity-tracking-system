import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { Occupation } from "./occupations";
import type { Weights } from "./ranking";

/** Escolhas do perfil na inteligência de mercado: pesos do ranking e profissão das comparações. */

/** Null volta aos pesos padrão. */
export async function saveWeights(profileId: string, weights: Weights | null): Promise<void> {
  const value = weights ?? Prisma.DbNull;
  await prisma.marketPreference.upsert({ where: { profileId }, create: { profileId, weights: value }, update: { weights: value } });
}

export async function saveOccupation(profileId: string, occupation: Occupation): Promise<void> {
  await prisma.marketPreference.upsert({ where: { profileId }, create: { profileId, occupation: occupation.slug }, update: { occupation: occupation.slug } });
}
