// Catálogo dos provedores e modelos de IA, com preços e políticas de dados verificados em
// 21/12/2026 nas páginas oficiais. É usado no servidor (custo de cada chamada, limite mensal) e na
// tela de provedores (estimativas). Preços mudam: confira a página oficial antes de contar com eles.

import type { AiTaskType } from "@/generated/prisma/client";

export const AI_PROVIDERS = ["anthropic", "openai", "groq", "openrouter"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export function isAiProvider(v: unknown): v is AiProvider {
  return (AI_PROVIDERS as readonly unknown[]).includes(v);
}

/** Tipos de tarefa, cada um com a sua rota de provedores. */
export const AI_TASK_KINDS = ["analysis", "documents", "resumes", "terms", "answers", "events", "market"] as const;
export type AiTaskKind = (typeof AI_TASK_KINDS)[number];

/** Nome de cada tipo de tarefa, para a interface e o histórico de atividades. */
export const TASK_LABELS: Record<AiTaskType, string> = {
  MATCH_ANALYSIS: "Análise de compatibilidade",
  TAILORED_RESUME: "Currículo personalizado",
  COVER_LETTER: "Carta de apresentação",
  SEARCH_TERMS: "Termos de busca",
  ANSWER_DRAFT: "Resposta do banco",
  FORM_ANSWERS: "Respostas do formulário",
  EVENT_EXTRACTION: "Leitura de página de evento",
  MARKET_REPORT: "Leitura de relatório de mercado",
};

export const TASK_INFO: Record<AiTaskKind, { label: string; description: string; typicalInput: number; typicalOutput: number }> = {
  analysis: {
    label: "Análise de compatibilidade",
    description: "Lê o anúncio, separa requisitos obrigatórios e desejáveis e aponta as evidências do perfil.",
    typicalInput: 4_000,
    typicalOutput: 3_000,
  },
  documents: {
    label: "Currículo e carta",
    description: "Currículo personalizado para a vaga e carta de apresentação, sempre verificados contra o perfil.",
    typicalInput: 7_000,
    typicalOutput: 5_000,
  },
  resumes: {
    label: "Leitura de currículo",
    description: "Lê o currículo importado e separa experiências, formação, projetos, cursos e competências para você conferir.",
    typicalInput: 3_500,
    typicalOutput: 2_500,
  },
  terms: {
    label: "Termos de busca",
    description: "Sugere nomes alternativos do cargo, em outros idiomas e países, para as operações de busca.",
    typicalInput: 1_500,
    typicalOutput: 1_500,
  },
  answers: {
    label: "Respostas de candidatura",
    description: "Rascunhos para o banco de respostas e para as perguntas dos formulários de candidatura, a partir do perfil.",
    typicalInput: 3_500,
    typicalOutput: 1_500,
  },
  events: {
    label: "Leitura de eventos na web",
    description: "Lê o texto das páginas achadas pela busca na web e separa os eventos: nome, data, local, preço. Não usa dados do perfil.",
    typicalInput: 4_000,
    typicalOutput: 1_000,
  },
  market: {
    label: "Leitura de relatórios de mercado",
    description: "Escreve os achados de um relatório só com os números dele, conferidos depois um a um. Não usa dados do perfil.",
    typicalInput: 4_500,
    typicalOutput: 1_500,
  },
};

export type Effort = "low" | "medium" | "high";

/** Esforço de raciocínio por tarefa: análises e termos são extração; documentos e relatórios pedem mais cuidado. */
export const TASK_EFFORT: Record<AiTaskKind, Effort> = { analysis: "low", documents: "medium", resumes: "low", terms: "low", answers: "low", events: "low", market: "medium" };

export interface ModelInfo {
  id: string;
  label: string;
  /** US$ por milhão de tokens. */
  input: number;
  output: number;
  note: string;
  /** Prévia do provedor (pode sair do ar sem aviso). */
  preview?: boolean;
}

export interface ProviderInfo {
  label: string;
  /** Onde criar a chave. */
  keysUrl: string;
  pricingUrl: string;
  dataPolicyUrl: string;
  /** Como o provedor trata o que é enviado pela API (resumo em português). */
  dataPolicy: string;
  /** Sobre cobrança e plano gratuito. */
  billing: string;
  keyPlaceholder: string;
  keyPattern: RegExp;
  /** Tem plano gratuito que a pessoa pode declarar (sem cobrança no Farol). */
  hasFreePlan: boolean;
  defaultModel: string;
  /** Modelos oferecidos (vazio = lista ao vivo do provedor, caso do OpenRouter). */
  models: ModelInfo[];
}

export const PROVIDER_INFO: Record<AiProvider, ProviderInfo> = {
  anthropic: {
    label: "Anthropic (Claude)",
    keysUrl: "https://platform.claude.com/settings/keys",
    pricingUrl: "https://www.anthropic.com/pricing",
    dataPolicyUrl: "https://www.anthropic.com/legal/commercial-terms",
    dataPolicy:
      "Pela API, o conteúdo não é usado para treinar modelos e é apagado em até 30 dias. Conteúdo marcado por violar a política de uso pode ser guardado por até 2 anos.",
    billing: "Pago por uso, com créditos comprados antes (a partir de US$ 5). Não há plano gratuito.",
    keyPlaceholder: "sk-ant-…",
    keyPattern: /^sk-ant-[A-Za-z0-9_-]{20,200}$/,
    hasFreePlan: false,
    defaultModel: "claude-opus-5-5",
    models: [
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", input: 4, output: 20, note: "O mais capaz da linha Opus. Melhor qualidade de escrita." },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", input: 2, output: 10, note: "Rápido e capaz, pela metade do preço do Opus." },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", input: 0.1, output: 0.5, note: "O mais barato. Bom para análises em quantidade." },
    ],
  },
  openai: {
    label: "OpenAI",
    keysUrl: "https://platform.openai.com/api-keys",
    pricingUrl: "https://openai.com/api/pricing/",
    dataPolicyUrl: "https://openai.com/enterprise-privacy/",
    dataPolicy: "Pela API, o conteúdo não é usado para treinar modelos. Registros para monitorar abuso ficam até 30 dias.",
    billing: "Pago por uso, com créditos comprados antes. Não há plano gratuito.",
    keyPlaceholder: "sk-…",
    keyPattern: /^sk-[A-Za-z0-9_-]{20,300}$/,
    hasFreePlan: false,
    defaultModel: "gpt-6.2-sol",
    models: [
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", input: 2, output: 10, note: "O modelo de uso geral recomendado pela OpenAI." },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", input: 1, output: 5, note: "Intermediário em custo e qualidade." },
      { id: "gpt-6-luna", label: "GPT-6 Luna", input: 0.1, output: 0.5, note: "O mais barato da OpenAI." },
      { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", input: 8, output: 40, note: "O mais capaz e o mais caro." },
    ],
  },
  groq: {
    label: "Groq",
    keysUrl: "https://console.groq.com/keys",
    pricingUrl: "https://console.groq.com/docs/models",
    dataPolicyUrl: "https://console.groq.com/docs/your-data",
    dataPolicy:
      "Por padrão, o Groq não guarda o conteúdo das requisições; registros de confiabilidade e abuso podem ficar até 30 dias. Dá para ligar a retenção zero em Data Controls.",
    billing:
      "Plano gratuito sem cartão, com limites por minuto e por dia (no gpt-oss-120b: 8 mil tokens por minuto e cerca de 100 pedidos por dia). No plano pago, cobra por uso.",
    keyPlaceholder: "gsk_…",
    keyPattern: /^gsk_[A-Za-z0-9]{20,200}$/,
    hasFreePlan: true,
    defaultModel: "openai/gpt-oss-120b",
    models: [
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", input: 0.33, output: 0.71, note: "Modelo aberto da OpenAI, o mais capaz do Groq." },
      { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B", input: 0.17, output: 0.36, note: "Menor e mais rápido." },
      { id: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B", input: 0.8, output: 4, note: "Prévia no Groq.", preview: true },
    ],
  },
  openrouter: {
    label: "OpenRouter",
    keysUrl: "https://openrouter.ai/settings/keys",
    pricingUrl: "https://openrouter.ai/models",
    dataPolicyUrl: "https://openrouter.ai/privacy",
    dataPolicy:
      "O Farol pede ao OpenRouter só provedores que não guardam nem usam o conteúdo para treino (data_collection: deny). Modelos sem um provedor assim não respondem.",
    billing:
      "Pago por uso, com créditos. Modelos com final :free não cobram: 20 pedidos por minuto e 50 por dia (1.000 por dia depois de comprar US$ 10 em créditos).",
    keyPlaceholder: "sk-or-v1-…",
    keyPattern: /^sk-or-[A-Za-z0-9_-]{20,200}$/,
    hasFreePlan: false,
    defaultModel: "",
    models: [],
  },
};

/** Modelos que podem aparecer na resposta da Anthropic (inclui os da alternativa automática em recusas). */
const ANTHROPIC_BILLING: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-sonnet-5": { input: 2, output: 10 },
};

/** Preço por milhão de tokens; null = desconhecido (o custo é estimado pelo mais caro do provedor). */
export function priceOf(provider: AiProvider, model: string): { input: number; output: number } | null {
  if (provider === "anthropic") {
    const base = model.replace(/-\d{8}$/, "");
    return ANTHROPIC_BILLING[base] ?? null;
  }
  const m = PROVIDER_INFO[provider].models.find((x) => x.id === model);
  return m ? { input: m.input, output: m.output } : null;
}

/** O preço mais alto conhecido do provedor (reserva conservadora quando o modelo não tem preço no catálogo). */
export function maxPriceOf(provider: AiProvider): { input: number; output: number } {
  const list = provider === "anthropic" ? Object.values(ANTHROPIC_BILLING) : PROVIDER_INFO[provider].models;
  if (!list.length) return { input: 10, output: 50 };
  return { input: Math.max(...list.map((m) => m.input)), output: Math.max(...list.map((m) => m.output)) };
}

/** Custo em micro-dólares (US$ 1 = 1.000.000) para uma quantidade de tokens. */
export function costMicroUsd(price: { input: number; output: number }, inputTokens: number, outputTokens: number): number {
  return Math.ceil(price.input * inputTokens + price.output * outputTokens);
}

/** Modelos da Anthropic que aceitam a alternativa automática do servidor em recusas. */
export function supportsRefusalFallback(model: string): boolean {
  return model === "claude-opus-5-5" || model === "claude-sonnet-5-5";
}

export function modelLabel(provider: AiProvider, model: string): string {
  return PROVIDER_INFO[provider].models.find((m) => m.id === model)?.label ?? model;
}

/** "US$ 0,0123" com casas suficientes para valores pequenos. */
export function formatUsd(micro: number): string {
  const usd = micro / 1_000_000;
  const digits = usd === 0 ? 2 : usd < 0.01 ? 4 : usd < 1 ? 3 : 2;
  return `US$ ${usd.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** Estimativa de custo de uma tarefa típica com um modelo (para a pessoa escolher). */
export function estimateTaskCost(price: { input: number; output: number } | null, kind: AiTaskKind): number | null {
  if (!price) return null;
  const t = TASK_INFO[kind];
  return costMicroUsd(price, t.typicalInput, t.typicalOutput);
}
