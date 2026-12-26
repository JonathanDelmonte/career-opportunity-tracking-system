import "server-only";
import { logger } from "@/lib/logger";
import { normalizePosting } from "@/modules/sources/normalize";
import { sourceLabel } from "@/modules/sources/registry";
import { SourceError, type NormalizedPosting, type QuerySource } from "@/modules/sources/types";
import { markCredential } from "./credentials";
import type { PlannedQuery, Quota } from "./query-sources";
import { consumeUsage } from "./usage";

/** O que uma consulta respondeu. Depois de qualquer resposta que não seja `ok` ou `error`, as demais da fonte param. */
export type QueryAnswer =
  | { kind: "ok"; postings: NormalizedPosting[] }
  | { kind: "error"; message: string; error: unknown }
  /** A fonte recusou a chave. */
  | { kind: "auth"; message: string }
  /** A cota do dia acabou, e a consulta nem saiu. */
  | { kind: "quota" }
  /** A própria fonte pediu para esperar. */
  | { kind: "wait"; message: string; until: Date };

const HOUR = 60 * 60_000;

/** Faz uma consulta dentro da cota da fonte e devolve as vagas já normalizadas, sem gravar. */
export async function askSource(source: QuerySource, query: PlannedQuery, quota: Quota, ctx: { userId: string; now: Date }): Promise<QueryAnswer> {
  const { scope, limit, credential } = quota;
  if (!(await consumeUsage({ scope, limit, userId: credential ? ctx.userId : null, now: ctx.now }))) return { kind: "quota" };
  try {
    const raw = await query.run();
    return { kind: "ok", postings: raw.map((r) => normalizePosting(source, r)).filter((p): p is NormalizedPosting => p !== null) };
  } catch (error) {
    if (!(error instanceof SourceError)) {
      logger.error({ err: error, source }, "falha em fonte de consulta");
      return { kind: "error", message: `${sourceLabel(source)}: falha inesperada.`, error };
    }
    const { message, kind } = error;
    if (kind === "rate_limited") return { kind: "wait", message, until: new Date(Math.min(error.retryAt?.getTime() ?? ctx.now.getTime() + HOUR, ctx.now.getTime() + 24 * HOUR)) };
    if (kind !== "auth") return { kind: "error", message, error };
    if (credential) await markCredential(ctx.userId, credential, "error", message);
    return { kind: "auth", message };
  }
}
