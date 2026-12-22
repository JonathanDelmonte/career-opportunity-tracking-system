import "server-only";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { minorWithoutGuardian } from "@/modules/operations/consent";
import type { AiConsentView } from "@/components/ai/consent-form";
import type { AiProviderView } from "@/components/ai/provider-card";
import type { AiSettingsFormView, RouteOptionView } from "@/components/ai/settings-form";
import { AI_TASK_KINDS, PROVIDER_INFO, TASK_INFO, estimateTaskCost, formatUsd, modelLabel, priceOf, type AiProvider } from "./catalog";
import { AI_DATA_NEVER_SENT, AI_DATA_SENT, AI_PROCESSING_KIND, AI_PROCESSING_VERSION } from "./consent";
import { aiCredentialStatus, type AiCredentialView } from "./credentials";
import { MAX_ROUTE_ENTRIES, effectiveRoute, getAiSettings, providerModel, type AiSettingsView } from "./settings";

/** Dados prontos para as telas de IA (nada de segredo sai daqui). */

/** Ordem na tela: primeiro o caminho gratuito. */
export const PROVIDER_ORDER: AiProvider[] = ["groq", "openrouter", "anthropic", "openai"];

const SHORT: Record<AiProvider, string> = { anthropic: "Anthropic", openai: "OpenAI", groq: "Groq", openrouter: "OpenRouter" };

const HIGHLIGHT: Partial<Record<AiProvider, string>> = { groq: "Para começar grátis", openrouter: "Modelos gratuitos e pagos" };

const EXTRA: Partial<Record<AiProvider, string>> = {
  groq:
    "No plano gratuito do GPT-OSS 120B cabem 8 mil tokens por minuto: análises, termos, respostas e a leitura de um currículo curto cabem; currículos longos ou personalizados e cartas costumam passar disso e seguem para a próxima opção da rota.",
  anthropic:
    "Modelo padrão: Claude Opus 5.5, o de melhor qualidade. Sonnet 5.5 e Haiku 5.5 custam menos; a escolha é sua. Com Opus 5.5 e Sonnet 5.5 fica ligada a alternativa automática em recusas: se o filtro de segurança da Anthropic recusar um pedido, ela mesma tenta com outro modelo, e o custo segue o modelo que respondeu.",
  openrouter:
    "Um só cadastro dá acesso a modelos de vários fornecedores (inclusive os Gemini, do Google). O Farol só aceita modelos que devolvem resposta estruturada.",
};

export function providerViews(creds: AiCredentialView[]): AiProviderView[] {
  const byProvider = new Map(creds.map((c) => [c.provider, c]));
  return PROVIDER_ORDER.map((provider) => {
    const info = PROVIDER_INFO[provider];
    const c = byProvider.get(provider);
    return {
      provider,
      label: info.label,
      keysUrl: info.keysUrl,
      pricingUrl: info.pricingUrl,
      dataPolicyUrl: info.dataPolicyUrl,
      dataPolicy: info.dataPolicy,
      billing: info.billing,
      keyPlaceholder: info.keyPlaceholder,
      hasFreePlan: info.hasFreePlan,
      defaultModel: info.defaultModel,
      models: info.models,
      highlight: HIGHLIGHT[provider],
      extra: EXTRA[provider],
      status: c
        ? {
            hint: c.hint,
            plan: c.settings.plan === "free" ? "free" : "paid",
            model: providerModel(c),
            price: c.settings.price ?? null,
            lastStatus: c.lastStatus,
            lastError: c.lastError,
            checkedAt: c.lastCheckedAt?.toISOString() ?? null,
          }
        : null,
    };
  });
}

function isFree(c: AiCredentialView, model: string): boolean {
  if (c.provider === "openrouter") return model.endsWith(":free");
  return c.settings.plan === "free" && PROVIDER_INFO[c.provider].hasFreePlan;
}

export function routeOptions(creds: AiCredentialView[]): RouteOptionView[] {
  const usable = creds.filter((c) => c.lastStatus !== "invalid_key");
  const out: RouteOptionView[] = [];
  for (const provider of PROVIDER_ORDER) {
    const c = usable.find((x) => x.provider === provider);
    if (!c) continue;
    const models = provider === "openrouter" ? (c.settings.model ? [c.settings.model] : []) : PROVIDER_INFO[provider].models.map((m) => m.id);
    for (const model of models) {
      const free = isFree(c, model);
      const price = provider === "openrouter" ? (c.settings.price ?? null) : priceOf(provider, model);
      const estimate: Record<string, string> = {};
      const warning: Record<string, string> = {};
      for (const kind of AI_TASK_KINDS) {
        const cost = estimateTaskCost(price, kind);
        estimate[kind] = free ? "grátis" : cost === null ? "preço variável" : `≈ ${formatUsd(cost)}`;
      }
      if (provider === "groq" && free)
        warning.documents = "No plano gratuito do Groq, currículos e cartas costumam passar de 8 mil tokens por minuto: a tarefa segue para a próxima opção.";
      out.push({ value: `${provider}:${model}`, label: `${SHORT[provider]} · ${modelLabel(provider, model)}`, estimate, warning });
    }
  }
  return out;
}

export function settingsFormView(settings: AiSettingsView, creds: AiCredentialView[]): AiSettingsFormView {
  const configured = creds.map((c) => ({ provider: c.provider, settings: c.settings, lastStatus: c.lastStatus, createdAt: c.createdAt }));
  return {
    monthlyLimitUsd: (settings.monthlyLimitMicroUsd / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 }),
    autoAnalysis: settings.autoAnalysis,
    autoAnalysisDailyMax: settings.autoAnalysisDailyMax,
    maxRouteEntries: MAX_ROUTE_ENTRIES,
    options: routeOptions(creds),
    kinds: AI_TASK_KINDS.map((kind) => {
      const auto = effectiveRoute(kind, {}, configured);
      return {
        kind,
        label: TASK_INFO[kind].label,
        description: TASK_INFO[kind].description,
        chosen: (settings.routes[kind] ?? []).map((e) => `${e.provider}:${e.model}`),
        automatic: auto.length ? auto.map((e) => `${SHORT[e.provider]} · ${modelLabel(e.provider, e.model)}`).join(" → ") : "nenhum provedor com chave",
      };
    }),
  };
}

export async function aiProviderPageData(userId: string) {
  const [creds, settings] = await Promise.all([aiCredentialStatus(userId), getAiSettings(userId)]);
  return { creds, settings, providers: providerViews(creds), form: settingsFormView(settings, creds) };
}

/** Autorização de IA de cada perfil da conta. */
export async function aiConsentViews(userId: string, profileId?: string): Promise<AiConsentView[]> {
  const profiles = await prisma.profile.findMany({
    where: { userId, ...(profileId ? { id: profileId } : {}) },
    select: { id: true, label: true },
    orderBy: { createdAt: "asc" },
  });
  const consents = await prisma.consent.findMany({
    where: { userId, kind: AI_PROCESSING_KIND, version: AI_PROCESSING_VERSION, revokedAt: null, profileId: { in: profiles.map((p) => p.id) } },
    select: { profileId: true, grantedAt: true },
  });
  const granted = new Map(consents.map((c) => [c.profileId, c.grantedAt]));
  return Promise.all(
    profiles.map(async (p) => ({
      profileId: p.id,
      profileLabel: p.label,
      grantedAt: granted.get(p.id) ? formatDateTime(granted.get(p.id)!) : null,
      blockedByGuardian: await minorWithoutGuardian(p.id),
      sent: AI_DATA_SENT,
      neverSent: AI_DATA_NEVER_SENT,
    })),
  );
}
