import "server-only";
import { prisma } from "@/lib/db";

/** Dia UTC (as cotas das fontes renovam à meia-noite UTC). */
export function utcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Consome `amount` consultas da cota diária, de forma atômica. Devolve false (sem consumir)
 * quando a cota acabaria estourada.
 */
export async function consumeUsage(input: { scope: string; limit: number; amount?: number; userId?: string | null; now?: Date }): Promise<boolean> {
  const amount = input.amount ?? 1;
  if (amount > input.limit) return false;
  // Dia como texto + cast explícito: independe do fuso horário da sessão do banco.
  const day = utcDay(input.now).toISOString().slice(0, 10);
  const rows = await prisma.$queryRaw<{ requests: number }[]>`
    INSERT INTO "SourceUsage" ("scope", "day", "requests", "userId")
    VALUES (${input.scope}, ${day}::date, ${amount}, ${input.userId ?? null})
    ON CONFLICT ("scope", "day") DO UPDATE SET "requests" = "SourceUsage"."requests" + ${amount}
    WHERE "SourceUsage"."requests" + ${amount} <= ${input.limit}
    RETURNING "requests"`;
  return rows.length > 0;
}

/** Consultas já feitas hoje. */
export async function usageToday(scope: string, now = new Date()): Promise<number> {
  const row = await prisma.sourceUsage.findUnique({ where: { scope_day: { scope, day: utcDay(now) } } });
  return row?.requests ?? 0;
}
