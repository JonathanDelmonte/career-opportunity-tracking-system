import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { AI_PROVIDERS, PROVIDER_INFO, type AiProvider } from "./catalog";
import { aiCredentialContext } from "./credential-context";
import type { ProviderSettings } from "./types";

/**
 * Chaves de API dos provedores de IA, por conta. Criptografadas com contexto próprio, nunca
 * devolvidas ao navegador (a tela mostra só os 4 últimos caracteres).
 */

export { aiCredentialContext };

const OPENROUTER_MODEL = /^[a-z0-9][a-z0-9._\-/:]{1,118}$/i;

export function validKey(provider: AiProvider, key: string): boolean {
  return PROVIDER_INFO[provider].keyPattern.test(key.trim());
}

export function cleanProviderSettings(provider: AiProvider, input: ProviderSettings): ProviderSettings {
  const info = PROVIDER_INFO[provider];
  const out: ProviderSettings = { plan: info.hasFreePlan && input.plan !== "paid" ? "free" : "paid" };
  if (provider === "openrouter") {
    if (input.model && OPENROUTER_MODEL.test(input.model)) out.model = input.model;
    const p = input.price;
    if (p && Number.isFinite(p.input) && Number.isFinite(p.output) && p.input >= 0 && p.output >= 0) out.price = { input: p.input, output: p.output };
    // Modelos ":free" do OpenRouter não cobram; os demais são pagos por uso.
    out.plan = out.model?.endsWith(":free") ? "free" : "paid";
  } else {
    out.model = info.models.some((m) => m.id === input.model) ? input.model : info.defaultModel;
  }
  return out;
}

export async function saveAiCredential(
  userId: string,
  provider: AiProvider,
  apiKey: string,
  settings: ProviderSettings,
  check: { status: string; error?: string | null },
) {
  const secretEnc = encryptField(apiKey.trim(), aiCredentialContext(userId, provider));
  const clean = cleanProviderSettings(provider, settings);
  const now = new Date();
  return prisma.aiCredential.upsert({
    where: { userId_provider: { userId, provider } },
    create: { userId, provider, secretEnc, settings: clean as object, lastStatus: check.status, lastError: check.error ?? null, lastCheckedAt: now },
    update: { secretEnc, settings: clean as object, lastStatus: check.status, lastError: check.error ?? null, lastCheckedAt: now },
  });
}

export async function updateAiCredentialSettings(userId: string, provider: AiProvider, settings: ProviderSettings) {
  return prisma.aiCredential.update({
    where: { userId_provider: { userId, provider } },
    data: { settings: cleanProviderSettings(provider, settings) as object },
  });
}

export async function deleteAiCredential(userId: string, provider: AiProvider): Promise<boolean> {
  const { count } = await prisma.aiCredential.deleteMany({ where: { userId, provider } });
  return count > 0;
}

export interface LoadedAiCredential {
  provider: AiProvider;
  apiKey: string;
  settings: ProviderSettings;
  lastStatus: string | null;
  createdAt: Date;
}

export async function loadAiCredentials(userId: string): Promise<LoadedAiCredential[]> {
  const rows = await prisma.aiCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  const out: LoadedAiCredential[] = [];
  for (const row of rows) {
    if (!(AI_PROVIDERS as readonly string[]).includes(row.provider)) continue;
    const provider = row.provider as AiProvider;
    out.push({
      provider,
      apiKey: decryptField(row.secretEnc, aiCredentialContext(userId, provider)),
      settings: cleanProviderSettings(provider, (row.settings ?? {}) as ProviderSettings),
      lastStatus: row.lastStatus,
      createdAt: row.createdAt,
    });
  }
  return out;
}

export async function markAiCredential(userId: string, provider: AiProvider, status: string, error?: string | null) {
  await prisma.aiCredential.updateMany({
    where: { userId, provider },
    data: { lastCheckedAt: new Date(), lastStatus: status, lastError: error?.slice(0, 300) ?? null },
  });
}

export interface AiCredentialView {
  provider: AiProvider;
  hint: string;
  settings: ProviderSettings;
  lastStatus: string | null;
  lastError: string | null;
  lastCheckedAt: Date | null;
  createdAt: Date;
}

/** Situação das chaves, sem nunca devolver a chave. */
export async function aiCredentialStatus(userId: string): Promise<AiCredentialView[]> {
  const rows = await prisma.aiCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  return rows
    .filter((row) => (AI_PROVIDERS as readonly string[]).includes(row.provider))
    .map((row) => {
      const provider = row.provider as AiProvider;
      let hint = "";
      try {
        const key = decryptField(row.secretEnc, aiCredentialContext(userId, provider));
        hint = key.length > 8 ? `…${key.slice(-4)}` : "";
      } catch {
        hint = "";
      }
      return {
        provider,
        hint,
        settings: cleanProviderSettings(provider, (row.settings ?? {}) as ProviderSettings),
        lastStatus: row.lastStatus,
        lastError: row.lastError,
        lastCheckedAt: row.lastCheckedAt,
        createdAt: row.createdAt,
      };
    });
}
