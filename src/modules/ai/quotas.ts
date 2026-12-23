import "server-only";
import { prisma } from "@/lib/db";
import { PROVIDER_INFO, neuronsOf, type AiProvider, type DailyQuota } from "./catalog";
import { isFreeUse, providerModel, type ConfiguredProvider } from "./settings";

export interface QuotaUse extends DailyQuota {
  provider: AiProvider;
  used: number;
}

export function utcDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * Quanto das cotas gratuitas diárias conhecidas o Farol já usou hoje (dia em UTC). É uma estimativa: o que a
 * pessoa usar da mesma chave fora do Farol não aparece aqui, e o provedor pode mudar o limite.
 */
export async function quotaUse(userId: string, configured: readonly ConfiguredProvider[], now = new Date()): Promise<QuotaUse[]> {
  const free = configured.filter((c) => PROVIDER_INFO[c.provider].dailyQuota && isFreeUse(c, providerModel(c)));
  if (!free.length) return [];
  const rows = await prisma.aiCall.groupBy({
    by: ["provider", "model"],
    where: {
      userId,
      free: true,
      provider: { in: free.map((c) => c.provider) },
      createdAt: { gte: utcDayStart(now) },
      // Pedido recusado por falta de cota não gasta cota.
      OR: [{ errorKind: null }, { errorKind: { not: "rate_limit" } }],
    },
    _count: { _all: true },
    _sum: { inputTokens: true, outputTokens: true },
  });
  return free.map(({ provider }) => {
    const quota = PROVIDER_INFO[provider].dailyQuota!;
    const used = rows
      .filter((r) => r.provider === provider && (!quota.model || r.model === quota.model))
      .reduce((sum, r) => sum + (quota.unit === "requests" ? r._count._all : (neuronsOf(r.model, r._sum.inputTokens ?? 0, r._sum.outputTokens ?? 0) ?? 0)), 0);
    return { ...quota, provider, used: Math.round(used) };
  });
}
