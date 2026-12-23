import { AiProviderError, type ProviderAdapter } from "../types";
import { chatMessages, createChatAdapter, explained, strictSchema, type ChatDialect, type ChatFailure, type ChatOptions } from "./chat";

/**
 * Cloudflare Workers AI. O endereço leva o Account ID da pessoa, e cada família de modelos aceita os
 * parâmetros de um jeito: o GPT-OSS não garante o formato da resposta, o Llama recebe o esquema direto e os
 * outros usam o formato da OpenAI. Por isso o esquema vai também escrito no pedido.
 */

const BASE = "https://api.cloudflare.com/client/v4";
const DAY_MS = 86_400_000;

/** A cota gratuita volta à meia-noite em UTC. */
export const untilUtcMidnight = (now = Date.now()) => DAY_MS - (now % DAY_MS);

/** Códigos próprios da Cloudflare (developers.cloudflare.com/workers-ai/platform/errors). */
function mapError(f: ChatFailure): AiProviderError | null {
  if (f.code === "3036" || /free allocation/i.test(f.message))
    return explained(f, "rate_limit", "A cota gratuita de hoje da Cloudflare acabou. Ela volta à meia-noite em UTC (21h em Brasília).", {
      retryAfterMs: untilUtcMidnight() + 60_000,
      wholeAccount: true,
    });
  if (/^70(00|03)$/.test(f.code) || /could not route/i.test(f.message))
    return explained(f, "auth", "A Cloudflare não reconheceu o Account ID. Copie de novo os 32 caracteres que aparecem no painel.", { field: "accountId" });
  switch (f.code) {
    case "5035":
      return explained(f, "model_not_found", "Este modelo só funciona no plano Workers Paid da Cloudflare. Escolha outro da lista.");
    case "5016":
      return explained(f, "model_not_found", "Este modelo pede que você aceite os termos de uso dele no painel da Cloudflare.");
    case "5007":
    case "5018":
    case "5028":
    case "3041":
    case "3042":
      return explained(f, "model_not_found", "A Cloudflare não oferece mais este modelo para a sua conta. Escolha outro da lista.");
    case "3040":
      return explained(f, "unavailable", "A Cloudflare está sem capacidade livre para este modelo agora.");
    case "3006":
      return new AiProviderError("too_large", f.message, { status: f.status });
    case "3007":
    case "3008":
      return new AiProviderError("timeout", f.message, { status: f.status });
  }
  if (/JSON Mode/i.test(f.message)) return new AiProviderError("invalid_output", f.message, { status: f.status });
  if (f.status === 401 || f.status === 403)
    return explained(f, "auth", "A Cloudflare recusou o token. Ele precisa ser desta conta e ter as permissões Workers AI: Read e Workers AI: Edit.");
  return null;
}

const dialect = (base: string): ChatDialect => ({
  name: "Cloudflare",
  baseUrl: ({ accountId }) => `${base}/accounts/${accountId ?? ""}/ai`,
  chatPath: "/v1/chat/completions",
  body: (req) => {
    const common = { model: req.model, messages: chatMessages(req, true) };
    if (req.model.includes("/gpt-oss")) return { ...common, max_tokens: req.maxOutputTokens };
    if (req.model.includes("/llama")) return { ...common, max_tokens: req.maxOutputTokens, response_format: { type: "json_schema", json_schema: req.jsonSchema } };
    return {
      ...common,
      max_completion_tokens: req.maxOutputTokens,
      response_format: strictSchema(req),
      chat_template_kwargs: { enable_thinking: req.effort !== "low" },
    };
  },
  mapError,
  verify: async (call) => void (await call("/models/search?per_page=1", { timeoutMs: 20_000 })),
});

export function createCloudflareAdapter(opts: ChatOptions = {}): ProviderAdapter {
  return createChatAdapter(dialect((opts.baseURL ?? BASE).replace(/\/+$/, "")), opts);
}
