import "server-only";
import { prisma } from "@/lib/db";
import { AI_TASK_KINDS, PROVIDER_INFO, isAiProvider, type AiProvider, type AiTaskKind } from "./catalog";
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
  autoAnalysis: boolean;
  autoAnalysisDailyMax: number;
}

const MODEL_ID = /^[a-z0-9][a-z0-9._\-/:]{1,118}$/i;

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

export async function getAiSettings(userId: string): Promise<AiSettingsView> {
  const row = await prisma.aiSettings.findUnique({ where: { userId } });
  return {
    monthlyLimitMicroUsd: row?.monthlyLimitMicroUsd ?? DEFAULT_MONTHLY_LIMIT_MICRO,
    routes: normalizeRoutes(row?.routes),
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
  createdAt: Date;
}

/** Modelo que o provedor usa quando a rota não diz outro. */
export function providerModel(c: { provider: AiProvider; settings: ProviderSettings }): string {
  return c.settings.model || PROVIDER_INFO[c.provider].defaultModel;
}

/**
 * Rota efetiva de uma tarefa: a escolhida pela pessoa (só com provedores que têm chave) ou, sem
 * escolha, todos os provedores com chave na ordem em que foram cadastrados. Chaves recusadas
 * ficam de fora até serem trocadas.
 */
export function effectiveRoute(kind: AiTaskKind, routes: Routes, configured: ConfiguredProvider[]): RouteEntry[] {
  const usable = configured.filter((c) => c.lastStatus !== "invalid_key" && providerModel(c));
  const byProvider = new Map(usable.map((c) => [c.provider, c]));
  const chosen = (routes[kind] ?? []).filter((e) => byProvider.has(e.provider));
  if (chosen.length) return chosen;
  return usable.map((c) => ({ provider: c.provider, model: providerModel(c) }));
}
