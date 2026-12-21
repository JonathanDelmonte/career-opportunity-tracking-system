import { Prisma } from "@/generated/prisma/client";

/**
 * Data para consultas SQL manuais comparando com colunas TIMESTAMP(3) do Prisma (UTC, sem fuso):
 * o valor vai como texto ISO e é convertido explicitamente, independentemente do fuso da sessão.
 */
export function utcTimestamp(date: Date): Prisma.Sql {
  return Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
}
