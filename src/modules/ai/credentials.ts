import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { MODEL_ID, PROVIDER_INFO, isAiProvider, type AiProvider } from "./catalog";
import { aiCredentialContext } from "./credential-context";
import type { ProviderSettings } from "./types";
import type { AiCredential } from "@/generated/prisma/client";

/**
 * Chaves de API dos provedores de IA, por conta. Criptografadas com contexto próprio, nunca
 * devolvidas ao navegador (a tela mostra só os 4 últimos caracteres).
 */

export { aiCredentialContext };

export const ACCOUNT_ID = /^[0-9a-f]{32}$/;
/** Contexto informado pela pessoa: de 1 mil a 2 milhões de tokens. */
export const validContext = (n: number | undefined): n is number => n !== undefined && Number.isInteger(n) && n >= 1_000 && n <= 2_000_000;

export function validKey(provider: AiProvider, key: string): boolean {
  return PROVIDER_INFO[provider].keyPattern.test(key.trim());
}

export function cleanProviderSettings(provider: AiProvider, input: ProviderSettings): ProviderSettings {
  const info = PROVIDER_INFO[provider];
  const out: ProviderSettings = { plan: info.plans && input.plan !== "paid" ? "free" : "paid" };
  if (info.models.length) {
    out.model = info.models.some((m) => m.id === input.model) ? input.model : info.defaultModel;
  } else {
    out.model = input.model && MODEL_ID.test(input.model) ? input.model : info.defaultModel || undefined;
    const p = input.price;
    if (p && Number.isFinite(p.input) && Number.isFinite(p.output) && p.input >= 0 && p.output >= 0) out.price = { input: p.input, output: p.output };
  }
  // Modelos ":free" do OpenRouter não cobram; os demais são pagos por uso.
  if (provider === "openrouter") out.plan = out.model?.endsWith(":free") ? "free" : "paid";
  if (provider === "cloudflare" && input.accountId && ACCOUNT_ID.test(input.accountId)) out.accountId = input.accountId;
  if (provider === "compatible") {
    if (input.baseUrl) out.baseUrl = input.baseUrl;
    if (input.format) out.format = input.format;
    if (validContext(input.contextTokens)) out.contextTokens = input.contextTokens;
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
  const data = {
    secretEnc: encryptField(apiKey.trim(), aiCredentialContext(userId, provider)),
    settings: cleanProviderSettings(provider, settings) as object,
    lastStatus: check.status,
    lastError: check.error ?? null,
    lastCheckedAt: new Date(),
  };
  // Chave ou ajuste novo: a cota esgotada de antes não vale mais.
  return prisma.aiCredential.upsert({
    where: { userId_provider: { userId, provider } },
    create: { userId, provider, ...data },
    update: { ...data, cooldownUntil: null, cooldownModel: null },
  });
}

/** Pausa ou volta a usar um provedor, sem mexer na chave. Falso se nada mudou. */
export async function setAiProviderPaused(userId: string, provider: AiProvider, paused: boolean): Promise<boolean> {
  const { count } = await prisma.aiCredential.updateMany({
    where: { userId, provider, disabledAt: paused ? null : { not: null } },
    data: { disabledAt: paused ? new Date() : null },
  });
  return count > 0;
}

/** Cota esgotada: até lá, as tarefas passam direto para o próximo provedor da rota. */
export async function coolDownAiCredential(userId: string, provider: AiProvider, until: Date, model: string | null) {
  await prisma.aiCredential.updateMany({ where: { userId, provider }, data: { cooldownUntil: until, cooldownModel: model } });
}

export async function deleteAiCredential(userId: string, provider: AiProvider): Promise<boolean> {
  const { count } = await prisma.aiCredential.deleteMany({ where: { userId, provider } });
  return count > 0;
}

/** O que se sabe de um provedor cadastrado, sem o segredo. */
interface CredentialState extends Pick<AiCredential, "lastStatus" | "disabledAt" | "cooldownUntil" | "cooldownModel" | "createdAt"> {
  provider: AiProvider;
  settings: ProviderSettings;
}

export interface LoadedAiCredential extends CredentialState {
  apiKey: string;
}

export interface AiCredentialView extends CredentialState, Pick<AiCredential, "lastError" | "lastCheckedAt"> {
  hint: string;
}

const readCredentials = (userId: string) => prisma.aiCredential.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });

/** null = provedor que esta versão do Farol não conhece. */
function stateOf(row: AiCredential): CredentialState | null {
  if (!isAiProvider(row.provider)) return null;
  const { lastStatus, disabledAt, cooldownUntil, cooldownModel, createdAt, provider } = row;
  return { provider, settings: cleanProviderSettings(provider, (row.settings ?? {}) as ProviderSettings), lastStatus, disabledAt, cooldownUntil, cooldownModel, createdAt };
}

export async function loadAiCredentials(userId: string): Promise<LoadedAiCredential[]> {
  return (await readCredentials(userId)).flatMap((row) => {
    const state = stateOf(row);
    return state ? [{ ...state, apiKey: decryptField(row.secretEnc, aiCredentialContext(userId, row.provider)) }] : [];
  });
}

export async function markAiCredential(userId: string, provider: AiProvider, status: string, error?: string | null) {
  await prisma.aiCredential.updateMany({
    where: { userId, provider },
    data: { lastCheckedAt: new Date(), lastStatus: status, lastError: error?.slice(0, 300) ?? null },
  });
}

/** Os 4 últimos caracteres; "" = sem chave (servidor da pessoa) ou curta demais para mostrar um pedaço. */
function keyHint(row: AiCredential): string {
  try {
    const key = decryptField(row.secretEnc, aiCredentialContext(row.userId, row.provider));
    return key.length > 8 ? `…${key.slice(-4)}` : "";
  } catch {
    return "";
  }
}

/** Situação das chaves, sem nunca devolver a chave. */
export async function aiCredentialStatus(userId: string): Promise<AiCredentialView[]> {
  return (await readCredentials(userId)).flatMap((row) => {
    const state = stateOf(row);
    return state ? [{ ...state, hint: keyHint(row), lastError: row.lastError, lastCheckedAt: row.lastCheckedAt }] : [];
  });
}
