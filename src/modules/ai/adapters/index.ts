import "server-only";
import { env } from "@/lib/env";
import { serverFetch } from "@/lib/safe-fetch";
import type { AiProvider } from "../catalog";
import type { ProviderAdapter } from "../types";
import { createAnthropicAdapter } from "./anthropic";
import { createCloudflareAdapter } from "./cloudflare";
import { createCompatibleAdapter } from "./compatible";
import { createCompatAdapter } from "./openai-compatible";
import { createVercelAdapter } from "./vercel";

/** Adaptador de cada provedor (com o endereço alternativo do ambiente, se houver). */

const overrides = new Map<AiProvider, ProviderAdapter>();

export function baseUrlFor(provider: Exclude<AiProvider, "compatible">): string | undefined {
  const e = env();
  return {
    anthropic: e.AI_ANTHROPIC_BASE_URL,
    openai: e.AI_OPENAI_BASE_URL,
    groq: e.AI_GROQ_BASE_URL,
    openrouter: e.AI_OPENROUTER_BASE_URL,
    cloudflare: e.AI_CLOUDFLARE_BASE_URL,
    vercel: e.AI_VERCEL_BASE_URL,
  }[provider];
}

/** Conexão com o servidor da pessoa: só endereços públicos com HTTPS ou os internos liberados na instalação. */
export const ownServerFetch = () => serverFetch(env().AI_LOCAL_HOSTS);

export function adapterFor(provider: AiProvider): ProviderAdapter {
  const override = overrides.get(provider);
  if (override) return override;
  if (provider === "compatible") return createCompatibleAdapter({ fetch: ownServerFetch() });
  const opts = { baseURL: baseUrlFor(provider) };
  if (provider === "anthropic") return createAnthropicAdapter(opts);
  if (provider === "cloudflare") return createCloudflareAdapter(opts);
  if (provider === "vercel") return createVercelAdapter(opts);
  return createCompatAdapter(provider, opts);
}

/** Só para testes: troca o adaptador de um provedor (nenhuma chamada real sai dos testes). */
export function setAdapterForTests(provider: AiProvider, adapter: ProviderAdapter | null): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setAdapterForTests só pode ser usado nos testes.");
  if (adapter) overrides.set(provider, adapter);
  else overrides.delete(provider);
}
