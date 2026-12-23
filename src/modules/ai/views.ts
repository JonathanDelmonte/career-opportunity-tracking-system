import "server-only";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { minorWithoutGuardian } from "@/modules/operations/consent";
import { env } from "@/lib/env";
import type { AiConsentView } from "@/components/ai/consent-form";
import type { AiProviderView } from "@/components/ai/provider-form";
import type { AiSettingsFormView, RouteOptionView } from "@/components/ai/settings-form";
import { AI_TASK_KINDS, PROVIDER_INFO, TASK_INFO, estimateTaskCost, formatUsd, modelLabel, modelTitle, priceOf, type AiProvider } from "./catalog";
import { AI_DATA_NEVER_SENT, AI_DATA_SENT, AI_PROCESSING_KIND, AI_PROCESSING_VERSION } from "./consent";
import { aiCredentialStatus, type AiCredentialView } from "./credentials";
import { quotaUse, type QuotaUse } from "./quotas";
import { MAX_ROUTE_ENTRIES, effectiveRoute, getAiSettings, inOrder, isFreeUse, providerModel, type AiSettingsView, type RouteEntry } from "./settings";

/** Dados prontos para as telas de IA (nada de segredo sai daqui). */

/** Ordem na lista de cadastro: primeiro os caminhos gratuitos. */
export const PROVIDER_ORDER: AiProvider[] = ["groq", "cloudflare", "openrouter", "vercel", "compatible", "anthropic", "openai"];

const HIGHLIGHT: Record<AiProvider, string> = {
  groq: "O mais simples para começar: gratuito e sem cartão",
  cloudflare: "Cota gratuita que se renova todo dia, boa para currículos e cartas",
  openrouter: "Um cadastro para modelos de vários fornecedores, gratuitos e pagos",
  vercel: "US$ 5 por mês em créditos gratuitos e modelos de vários fornecedores",
  compatible: "Ollama, LM Studio ou outro serviço com a API no formato da OpenAI",
  anthropic: "Claude, pago por uso: a melhor escrita de currículos e cartas",
  openai: "Modelos GPT, pagos por uso",
};

const EXTRA: Partial<Record<AiProvider, string>> = {
  groq:
    "No plano gratuito do GPT-OSS 120B cabem 8 mil tokens por minuto: análises, termos, respostas e a leitura de um currículo curto cabem; currículos longos ou personalizados e cartas costumam passar disso e seguem para o próximo provedor.",
  cloudflare:
    "O token precisa das permissões Workers AI: Read e Workers AI: Edit. O Account ID aparece na mesma página em que você cria o token.",
  vercel:
    "Quem hospeda o próprio Farol na Vercel já tem a conta. Os créditos gratuitos valem para parte dos modelos; a página de preços tem o filtro “Free tier”.",
  anthropic:
    "Modelo padrão: Claude Opus 5.6, o de melhor qualidade. Sonnet 5.6 e Haiku 5.5 custam menos; a escolha é sua. Com os modelos Opus e Sonnet fica ligada a alternativa automática em recusas: se o filtro de segurança da Anthropic recusar um pedido, ela mesma tenta com outro modelo, e o custo segue o modelo que respondeu.",
  openrouter:
    "Um só cadastro dá acesso a modelos de vários fornecedores (inclusive os Gemini, do Google). O Farol só aceita modelos que devolvem resposta estruturada.",
  compatible:
    "Escolha um modelo de 7 bilhões de parâmetros ou mais: os menores costumam errar o formato da resposta. Análises e currículos pedem um contexto de uns 16 mil tokens, e o padrão do Ollama é 4 mil na maioria dos computadores.",
};

const nameOf = (e: RouteEntry) => modelTitle(e.provider, e.model);

/** O que o servidor próprio alcança nesta instalação. */
function ownServerHint(): string {
  const { AI_LOCAL_HOSTS: hosts, ON_VERCEL } = env();
  if (hosts.length) return `Nesta instalação, o Farol alcança ${hosts.join(", ")} e endereços públicos com https://.`;
  return ON_VERCEL
    ? "Este Farol está publicado na internet e só chega a endereços públicos com https://. Para um modelo no seu computador, rode o Farol nele também ou abra um túnel protegido por chave."
    : "Esta instalação só chega a endereços públicos com https://. Para um modelo na mesma máquina ou rede, quem a administra libera o endereço em AI_LOCAL_HOSTS (ex.: localhost:11434).";
}

export function providerViews(creds: AiCredentialView[], quotas: QuotaUse[] = [], now = new Date()): AiProviderView[] {
  return PROVIDER_ORDER.map((provider) => {
    const { label, keysUrl, pricingUrl, dataPolicyUrl, dataPolicy, billing, keyPlaceholder, keyHint, plans, defaultModel, models } = PROVIDER_INFO[provider];
    const c = creds.find((x) => x.provider === provider);
    const quota = quotas.find((q) => q.provider === provider);
    const outOfQuota = c?.cooldownUntil && c.cooldownUntil > now ? c.cooldownUntil : null;
    return {
      provider,
      label,
      keysUrl,
      pricingUrl,
      dataPolicyUrl,
      dataPolicy,
      billing,
      keyPlaceholder,
      keyHint,
      plans,
      defaultModel,
      models,
      highlight: HIGHLIGHT[provider],
      extra: EXTRA[provider],
      addressHint: provider === "compatible" ? ownServerHint() : undefined,
      status: c
        ? {
            hint: c.hint,
            plan: c.settings.plan === "free" ? "free" : "paid",
            free: isFreeUse(c, providerModel(c)),
            model: providerModel(c),
            modelLabel: modelLabel(provider, providerModel(c)),
            price: c.settings.price ?? null,
            accountId: c.settings.accountId ?? "",
            baseUrl: c.settings.baseUrl ?? "",
            contextTokens: c.settings.contextTokens ?? null,
            lastStatus: c.lastStatus,
            lastError: c.lastError,
            paused: Boolean(c.disabledAt),
            quotaBack: outOfQuota ? `${formatDateTime(outOfQuota)}${c.cooldownModel ? ` (${modelLabel(provider, c.cooldownModel)})` : ""}` : null,
            today: quota ? { used: quota.used, max: quota.max, unit: quota.unit, model: quota.model ? modelLabel(provider, quota.model) : null } : null,
          }
        : null,
    };
  });
}

/** "Cloudflare · GPT-OSS 120B, depois Groq e Vercel": quem faz a tarefa e quem assume se ele falhar. */
function chain([first, ...others]: RouteEntry[]): string {
  const next = new Intl.ListFormat("pt-BR").format(others.map((e) => PROVIDER_INFO[e.provider].short));
  return `${nameOf(first!)}${next ? `, depois ${next}` : ""}`;
}

export function routeOptions(creds: AiCredentialView[]): RouteOptionView[] {
  const out: RouteOptionView[] = [];
  for (const provider of PROVIDER_ORDER) {
    const c = creds.find((x) => x.provider === provider && x.lastStatus !== "invalid_key");
    if (!c) continue;
    const listed = PROVIDER_INFO[provider].models.map((m) => m.id);
    for (const model of listed.length ? listed : [providerModel(c)].filter(Boolean)) {
      const free = isFreeUse(c, model);
      const price = priceOf(provider, model) ?? c.settings.price ?? null;
      const estimate: Record<string, string> = {};
      const warning: Record<string, string> = {};
      for (const kind of AI_TASK_KINDS) {
        const cost = estimateTaskCost(price, kind);
        estimate[kind] = free ? "grátis" : cost === null ? "preço variável" : `≈ ${formatUsd(cost)}`;
      }
      if (provider === "groq" && free)
        warning.documents = "No plano gratuito do Groq, currículos e cartas costumam passar de 8 mil tokens por minuto: a tarefa segue para a próxima opção.";
      out.push({ value: `${provider}:${model}`, label: `${nameOf({ provider, model })}${c.disabledAt ? " (pausado)" : ""}`, estimate, warning });
    }
  }
  return out;
}

export function settingsFormView(settings: AiSettingsView, creds: AiCredentialView[]): AiSettingsFormView {
  const options = routeOptions(creds);
  // Uma escolha que saiu de uso (chave removida, modelo trocado) continua à vista até a pessoa mudar.
  for (const e of Object.values(settings.routes).flat()) {
    const value = `${e.provider}:${e.model}`;
    if (!options.some((o) => o.value === value)) options.push({ value, label: `${nameOf(e)} (fora de uso)`, estimate: {} });
  }
  return {
    monthlyLimitUsd: (settings.monthlyLimitMicroUsd / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 2 }),
    autoAnalysis: settings.autoAnalysis,
    autoAnalysisDailyMax: settings.autoAnalysisDailyMax,
    maxRouteEntries: MAX_ROUTE_ENTRIES,
    options,
    kinds: AI_TASK_KINDS.map((kind) => {
      const auto = effectiveRoute(kind, { ...settings, routes: {} }, creds);
      return {
        kind,
        label: TASK_INFO[kind].label,
        description: TASK_INFO[kind].description,
        chosen: (settings.routes[kind] ?? []).map((e) => `${e.provider}:${e.model}`),
        automatic: auto.length ? chain(auto) : "nenhum provedor em uso",
      };
    }),
  };
}

export async function aiProviderPageData(userId: string) {
  const [saved, settings] = await Promise.all([aiCredentialStatus(userId), getAiSettings(userId)]);
  const creds = inOrder(saved, settings.providerOrder);
  const views = providerViews(creds, await quotaUse(userId, creds));
  return {
    /** Os cadastrados, na ordem de preferência. */
    configured: creds.map((c) => views.find((v) => v.provider === c.provider)!),
    available: views.filter((v) => !v.status),
    form: settingsFormView(settings, creds),
    monthlyLimitMicroUsd: settings.monthlyLimitMicroUsd,
  };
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
