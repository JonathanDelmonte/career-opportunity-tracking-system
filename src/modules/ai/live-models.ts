import "server-only";
import { baseUrlFor, ownServerFetch } from "./adapters";
import { listServerModels } from "./adapters/compatible";
import { listOpenRouterModels, type ListedModel } from "./adapters/openai-compatible";
import { listVercelModels, vercelModelPrice } from "./adapters/vercel";

/** Listas públicas de modelos e preços do OpenRouter e da Vercel, guardadas por 1 hora, e a do servidor da pessoa. */

export type LiveProvider = "openrouter" | "vercel";

const CACHE_MS = 3_600_000;
const lists = new Map<LiveProvider, { at: number; models: ListedModel[] }>();

export async function liveModels(provider: LiveProvider): Promise<ListedModel[]> {
  const saved = lists.get(provider);
  if (saved && Date.now() - saved.at < CACHE_MS) return saved.models;
  const opts = { baseURL: baseUrlFor(provider) };
  const models = await (provider === "openrouter" ? listOpenRouterModels(opts) : listVercelModels(opts));
  lists.set(provider, { at: Date.now(), models });
  return models;
}

/** Preço para reservar no limite do mês. Na Vercel, o do provedor mais caro que pode atender. */
export async function livePrice(provider: LiveProvider, model: string): Promise<ListedModel["price"]> {
  if (provider === "vercel") return vercelModelPrice(model, { baseURL: baseUrlFor("vercel") });
  return (await liveModels("openrouter")).find((m) => m.id === model)?.price ?? null;
}

export const ownServerModels = (baseUrl: string, apiKey: string) => listServerModels(baseUrl, apiKey, { fetch: ownServerFetch() });
