import "server-only";
import { env } from "@/lib/env";
import type { AiProvider } from "../catalog";
import type { ProviderAdapter } from "../types";
import { createAnthropicAdapter } from "./anthropic";
import { createCompatAdapter } from "./openai-compatible";

/** Adaptador de cada provedor (com o endereço alternativo do ambiente, se houver). */

const overrides = new Map<AiProvider, ProviderAdapter>();

export function baseUrlFor(provider: AiProvider): string | undefined {
  const e = env();
  return { anthropic: e.AI_ANTHROPIC_BASE_URL, openai: e.AI_OPENAI_BASE_URL, groq: e.AI_GROQ_BASE_URL, openrouter: e.AI_OPENROUTER_BASE_URL }[provider];
}

export function adapterFor(provider: AiProvider): ProviderAdapter {
  const override = overrides.get(provider);
  if (override) return override;
  const baseURL = baseUrlFor(provider);
  return provider === "anthropic" ? createAnthropicAdapter({ baseURL }) : createCompatAdapter(provider, { baseURL });
}

/** Só para testes: troca o adaptador de um provedor (nenhuma chamada real sai dos testes). */
export function setAdapterForTests(provider: AiProvider, adapter: ProviderAdapter | null): void {
  if (process.env.NODE_ENV !== "test") throw new Error("setAdapterForTests só pode ser usado nos testes.");
  if (adapter) overrides.set(provider, adapter);
  else overrides.delete(provider);
}
