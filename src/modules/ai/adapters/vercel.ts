import { USER_AGENT } from "@/modules/sources/http";
import { AiProviderError, type ProviderAdapter } from "../types";
import { chatMessages, createChatAdapter, explained, perMillion, strictSchema, type ChatDialect, type ChatFailure, type ChatOptions } from "./chat";
import type { ListedModel } from "./openai-compatible";

/**
 * Vercel AI Gateway: uma chave dá acesso a modelos de vários fornecedores, atendidos por provedores
 * diferentes. Todo pedido exige um provedor que não treine com o conteúdo (`disallowPromptTraining`); sem
 * nenhum assim, a Vercel recusa o pedido em vez de mandar para outro.
 */

const BASE = "https://ai-gateway.vercel.sh/v1";

function mapError(f: ChatFailure): AiProviderError | null {
  if (f.status === 402) return explained(f, "no_credit", "Sem créditos na Vercel, ou o limite de gasto que você definiu lá foi atingido.");
  if (f.status === 403 && (f.code === "customer_verification_required" || /customer_verification_required|payment method/i.test(f.message)))
    return explained(f, "no_credit", "A Vercel pede uma forma de pagamento cadastrada na sua conta para liberar os créditos gratuitos.");
  if (f.status === 403 && /free.?tier/i.test(f.message))
    return explained(f, "model_not_found", "Este modelo não entra nos créditos gratuitos da Vercel. Escolha um que entre ou compre créditos.");
  if (f.status === 400 && /prompt training/i.test(f.message))
    return explained(f, "model_not_found", "Nenhum provedor deste modelo na Vercel se compromete a não treinar com o conteúdo. Escolha outro modelo.");
  return null;
}

const DIALECT: ChatDialect = {
  name: "Vercel",
  baseUrl: () => BASE,
  body: (req) => ({
    model: req.model,
    messages: chatMessages(req),
    response_format: strictSchema(req),
    max_tokens: req.maxOutputTokens,
    ...(req.model.startsWith("openai/gpt-oss") ? { reasoning: { effort: req.effort } } : {}),
    providerOptions: { gateway: { disallowPromptTraining: true } },
  }),
  mapError,
  verify: async (call) => {
    const { balance } = ((await call("/credits", { timeoutMs: 20_000 })) ?? {}) as { balance?: string | number };
    const usd = parseFloat(String(balance ?? ""));
    return Number.isFinite(usd) ? { note: `Saldo na Vercel: US$ ${usd.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` } : {};
  },
};

export function createVercelAdapter(opts: ChatOptions = {}): ProviderAdapter {
  return createChatAdapter(opts.baseURL ? { ...DIALECT, baseUrl: () => opts.baseURL! } : DIALECT, opts);
}

/** Leitura pública (sem chave) do catálogo do gateway. */
async function read<T>(path: string, opts: ChatOptions): Promise<T> {
  const res = await (opts.fetch ?? fetch)(`${(opts.baseURL ?? BASE).replace(/\/+$/, "")}${path}`, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new AiProviderError("unavailable", `A Vercel não enviou os dados do modelo (HTTP ${res.status}).`);
  return (await res.json()) as T;
}

interface GatewayModel {
  id?: string;
  name?: string;
  type?: string;
  tags?: string[];
  no_training?: string;
  pricing?: { input?: string; output?: string };
}

/** Modelos de texto com resposta estruturada e pelo menos um provedor que não treina com o conteúdo. */
export async function listVercelModels(opts: ChatOptions = {}): Promise<ListedModel[]> {
  const { data } = await read<{ data?: GatewayModel[] }>("/models", opts);
  return (data ?? [])
    .filter((m): m is GatewayModel & { id: string } => Boolean(m.id) && m.type === "language" && !/-(batch|fast)$/.test(m.id!) && (m.no_training === "all" || m.no_training === "some"))
    .map((m) => {
      const [input, output] = [perMillion(m.pricing?.input), perMillion(m.pricing?.output)];
      const known = Number.isFinite(input) && Number.isFinite(output);
      return { id: m.id, name: m.name ?? m.id, price: known ? { input, output } : null, structured: (m.tags ?? []).includes("structured-output"), free: known && input === 0 && output === 0 };
    });
}

interface GatewayEndpoint {
  has_no_training?: boolean;
  pricing?: { prompt?: string; completion?: string; peak_pricing?: { multiplier?: number | string } };
}

/**
 * Preço a reservar por um modelo: o do provedor mais caro entre os que não treinam com o conteúdo, porque a
 * Vercel escolhe qual deles atende cada pedido. null = nenhum com preço publicado.
 */
export async function vercelModelPrice(model: string, opts: ChatOptions = {}): Promise<{ input: number; output: number } | null> {
  const path = model.split("/").map(encodeURIComponent).join("/");
  const { data } = await read<{ data?: { endpoints?: GatewayEndpoint[] } }>(`/models/${path}/endpoints`, opts);
  const prices = (data?.endpoints ?? []).flatMap((e) => {
    if (!e.has_no_training) return [];
    const peak = Math.max(1, Number(e.pricing?.peak_pricing?.multiplier ?? 1) || 1);
    const price = { input: perMillion(e.pricing?.prompt) * peak, output: perMillion(e.pricing?.completion) * peak };
    return Number.isFinite(price.input) && Number.isFinite(price.output) ? [price] : [];
  });
  return prices.length ? { input: Math.max(...prices.map((p) => p.input)), output: Math.max(...prices.map((p) => p.output)) } : null;
}
