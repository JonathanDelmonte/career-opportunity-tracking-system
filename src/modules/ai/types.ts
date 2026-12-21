import type { AiProvider, Effort } from "./catalog";

/** Ajustes não secretos de um provedor (guardados em AiCredential.settings). */
export interface ProviderSettings {
  /** Plano declarado pela pessoa: no gratuito, as chamadas não contam no limite de gasto. */
  plan?: "free" | "paid";
  /** Modelo escolhido (no OpenRouter, qualquer modelo da lista ao vivo). */
  model?: string;
  /** Preço do modelo do OpenRouter na hora da escolha (US$ por milhão de tokens), para estimar a reserva. */
  price?: { input: number; output: number };
}

/** Um pedido de resposta estruturada (JSON validado por esquema). */
export interface AdapterRequest {
  provider: AiProvider;
  model: string;
  apiKey: string;
  settings: ProviderSettings;
  system: string;
  prompt: string;
  schemaName: string;
  /** Esquema JSON portátil (sem limites de tamanho, todos os campos obrigatórios). */
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
  effort: Effort;
  timeoutMs: number;
}

export interface UsageIteration {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
}

export interface AdapterResponse {
  /** Texto JSON devolvido pelo modelo. */
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** Custo informado pelo próprio provedor (OpenRouter), em micro-dólares; null = calcular pelo catálogo. */
  reportedCostMicroUsd: number | null;
  /** Modelos que de fato responderam (com a alternativa automática da Anthropic pode ser mais de um). */
  servedModels: string[];
  /** Consumo por tentativa, quando o provedor detalha (Anthropic). */
  iterations: UsageIteration[];
}

export type AiErrorKind =
  | "auth"
  | "no_credit"
  | "rate_limit"
  | "too_large"
  | "unavailable"
  | "timeout"
  | "refusal"
  | "invalid_output"
  | "model_not_found"
  | "bad_request";

/** Falhas que passam com o tempo: a tarefa volta para a fila. */
export const RETRIABLE: ReadonlySet<AiErrorKind> = new Set(["rate_limit", "unavailable", "timeout"]);

export class AiProviderError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly opts: { status?: number; retryAfterMs?: number; usage?: { inputTokens: number; outputTokens: number; servedModels: string[] } } = {},
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

export interface ProviderAdapter {
  complete(req: AdapterRequest): Promise<AdapterResponse>;
  /** Confere a chave sem gastar tokens (lista de modelos). */
  verifyKey(apiKey: string, settings: ProviderSettings): Promise<void>;
}

export const ERROR_MESSAGES: Record<AiErrorKind, string> = {
  auth: "Chave recusada pelo provedor. Confira se ela foi copiada inteira e se ainda está ativa.",
  no_credit: "Sem créditos ou cota no provedor. Compre créditos ou confira o plano na conta do provedor.",
  rate_limit: "Limite de uso por minuto ou por dia do provedor atingido.",
  too_large: "Pedido grande demais para o limite deste provedor ou modelo.",
  unavailable: "O provedor está instável ou fora do ar.",
  timeout: "O provedor demorou demais para responder.",
  refusal: "O modelo se recusou a responder a este pedido.",
  invalid_output: "A resposta veio fora do formato esperado.",
  model_not_found: "Modelo indisponível para esta chave.",
  bad_request: "O provedor recusou o pedido.",
};
