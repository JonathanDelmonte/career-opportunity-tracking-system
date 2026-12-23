import type { AiProvider, Effort } from "./catalog";

/** Como o servidor aceita que se peça a resposta estruturada: pelo esquema, só por JSON ou só pelo texto do pedido. */
export type AnswerFormat = "schema" | "object" | "text";

/** Ajustes não secretos de um provedor (guardados em AiCredential.settings). */
export interface ProviderSettings {
  /** Plano declarado pela pessoa: no gratuito, as chamadas não contam no limite de gasto. */
  plan?: "free" | "paid";
  /** Modelo escolhido (onde a lista é ao vivo, qualquer modelo dela). */
  model?: string;
  /** Preço do modelo na hora da escolha (US$ por milhão de tokens), onde o catálogo não tem: serve para a reserva e o custo. */
  price?: { input: number; output: number };
  /** Conta da Cloudflare: faz parte do endereço da API. */
  accountId?: string;
  /** Endereço do servidor da pessoa, até o "/v1". */
  baseUrl?: string;
  /** Formato de resposta que o servidor da pessoa aceitou na conferência. */
  format?: AnswerFormat;
  /** Contexto do modelo no servidor da pessoa, em tokens (o pedido e a resposta precisam caber nele). */
  contextTokens?: number;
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
  /** Custo informado pelo próprio provedor (OpenRouter), em micro-dólares; null = calcular pelo preço. */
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

export interface AiErrorOptions {
  status?: number;
  retryAfterMs?: number;
  usage?: { inputTokens: number; outputTokens: number; servedModels: string[] };
  /** A mensagem já está em português e explica o que fazer: vai para a tela no lugar da geral. */
  explained?: boolean;
  /** A cota que acabou é de todos os modelos do provedor, e não só do que foi pedido. */
  wholeAccount?: boolean;
  /** Campo do cadastro que a pessoa precisa corrigir. */
  field?: "accountId" | "baseUrl" | "model";
}

export class AiProviderError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly opts: AiErrorOptions = {},
  ) {
    super(message);
    this.name = "AiProviderError";
  }

  /** O que mostrar à pessoa. */
  get forPerson(): string {
    return this.opts.explained ? this.message : ERROR_MESSAGES[this.kind];
  }
}

/** O que a conferência da chave descobriu: ajustes para guardar e uma observação para a pessoa. */
export interface KeyCheck {
  settings?: Partial<ProviderSettings>;
  note?: string;
}

export interface ProviderAdapter {
  complete(req: AdapterRequest): Promise<AdapterResponse>;
  /** Confere a chave sem gastar tokens (no servidor da pessoa, com um pedido curto de teste). */
  verifyKey(apiKey: string, settings: ProviderSettings): Promise<KeyCheck | void>;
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
