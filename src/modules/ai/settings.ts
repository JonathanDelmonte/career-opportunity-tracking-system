import "server-only";
import { prisma } from "@/lib/db";
import { AI_TASK_KINDS, MODEL_ID, PROVIDER_INFO, isAiProvider, type AiProvider, type AiTaskKind } from "./catalog";
import type { ProviderSettings } from "./types";

export interface RouteEntry {
  provider: AiProvider;
  model: string;
}
export type Routes = Partial<Record<AiTaskKind, RouteEntry[]>>;

export const MAX_ROUTE_ENTRIES = 3;
export const DEFAULT_MONTHLY_LIMIT_MICRO = 5_000_000;
/** Teto aceito no formulário (US$ 500 por mês). */
export const MAX_MONTHLY_LIMIT_MICRO = 500_000_000;
export const MAX_AUTO_DAILY = 50;

export interface AiSettingsView {
  monthlyLimitMicroUsd: number;
  routes: Routes;
  /** Ordem de preferência dos provedores nas tarefas sem escolha própria. */
  providerOrder: AiProvider[];
  autoAnalysis: boolean;
  autoAnalysisDailyMax: number;
}

export function normalizeRoutes(raw: unknown): Routes {
  const out: Routes = {};
  if (!raw || typeof raw !== "object") return out;
  for (const kind of AI_TASK_KINDS) {
    const list = (raw as Record<string, unknown>)[kind];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const entries: RouteEntry[] = [];
    for (const e of list) {
      if (!e || typeof e !== "object") continue;
      const provider = (e as Record<string, unknown>).provider;
      const model = (e as Record<string, unknown>).model;
      if (!isAiProvider(provider) || typeof model !== "string" || !MODEL_ID.test(model)) continue;
      const key = `${provider}:${model}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ provider, model });
      if (entries.length >= MAX_ROUTE_ENTRIES) break;
    }
    if (entries.length) out[kind] = entries;
  }
  return out;
}

export const normalizeOrder = (raw: readonly string[]): AiProvider[] => [...new Set(raw.filter(isAiProvider))];

export async function getAiSettings(userId: string): Promise<AiSettingsView> {
  const row = await prisma.aiSettings.findUnique({ where: { userId } });
  return {
    monthlyLimitMicroUsd: row?.monthlyLimitMicroUsd ?? DEFAULT_MONTHLY_LIMIT_MICRO,
    routes: normalizeRoutes(row?.routes),
    providerOrder: normalizeOrder(row?.providerOrder ?? []),
    autoAnalysis: row?.autoAnalysis ?? false,
    autoAnalysisDailyMax: row?.autoAnalysisDailyMax ?? 10,
  };
}

export async function saveAiSettings(userId: string, input: Partial<AiSettingsView>): Promise<AiSettingsView> {
  const current = await getAiSettings(userId);
  const next: AiSettingsView = {
    monthlyLimitMicroUsd:
      input.monthlyLimitMicroUsd === undefined
        ? current.monthlyLimitMicroUsd
        : Math.max(0, Math.min(Math.round(input.monthlyLimitMicroUsd), MAX_MONTHLY_LIMIT_MICRO)),
    routes: input.routes === undefined ? current.routes : normalizeRoutes(input.routes),
    providerOrder: input.providerOrder === undefined ? current.providerOrder : normalizeOrder(input.providerOrder),
    autoAnalysis: input.autoAnalysis ?? current.autoAnalysis,
    autoAnalysisDailyMax:
      input.autoAnalysisDailyMax === undefined ? current.autoAnalysisDailyMax : Math.max(1, Math.min(Math.round(input.autoAnalysisDailyMax), MAX_AUTO_DAILY)),
  };
  await prisma.aiSettings.upsert({
    where: { userId },
    create: { userId, ...next, routes: next.routes as object },
    update: { ...next, routes: next.routes as object },
  });
  return next;
}

export interface ConfiguredProvider {
  provider: AiProvider;
  settings: ProviderSettings;
  lastStatus: string | null;
  disabledAt: Date | null;
  createdAt: Date;
}

/** Modelo que o provedor usa quando a rota não diz outro. */
export function providerModel(c: { provider: AiProvider; settings: ProviderSettings }): string {
  return c.settings.model || PROVIDER_INFO[c.provider].defaultModel;
}

/** Uso que não cobra e não conta no limite de gasto: o plano declarado ou, no OpenRouter, o modelo ":free". */
export function isFreeUse(c: { provider: AiProvider; settings: ProviderSettings }, model: string): boolean {
  return c.provider === "openrouter" ? model.endsWith(":free") : c.settings.plan === "free";
}

/** Na ordem escolhida pela pessoa; quem não está nela vem depois, pela data do cadastro. */
export function inOrder<T extends { provider: AiProvider; createdAt: Date }>(list: readonly T[], order: readonly AiProvider[]): T[] {
  const rank = (c: T) => (order.includes(c.provider) ? order.indexOf(c.provider) : order.length);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.createdAt.getTime() - b.createdAt.getTime());
}

/**
 * Rota efetiva de uma tarefa: a escolhida pela pessoa ou, sem escolha, todos os provedores na ordem de
 * preferência. Só entram os que têm chave e não estão pausados; os de chave recusada ficam de fora até
 * a troca.
 */
export function effectiveRoute(kind: AiTaskKind, settings: Pick<AiSettingsView, "routes" | "providerOrder">, configured: readonly ConfiguredProvider[]): RouteEntry[] {
  const usable = inOrder(
    configured.filter((c) => !c.disabledAt && c.lastStatus !== "invalid_key" && providerModel(c)),
    settings.providerOrder,
  );
  const chosen = (settings.routes[kind] ?? []).filter((e) => usable.some((c) => c.provider === e.provider));
  return chosen.length ? chosen : usable.map((c) => ({ provider: c.provider, model: providerModel(c) }));
}
