import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { JOOBLE_DEFAULT_HOST, isValidJoobleHost } from "@/modules/sources/connectors/jooble";
import { EVENT_SOURCE_INFO } from "@/modules/events/registry";
import { SOURCE_INFO } from "@/modules/sources/registry";
import type { KeyedSource } from "@/modules/sources/types";
import { releaseSource } from "./asked";
import { credentialContext } from "./credential-context";

/**
 * Chaves de API das fontes, por conta. Guardadas criptografadas (AES-256-GCM com contexto próprio),
 * nunca exibidas de volta — a tela mostra só os últimos caracteres para identificação.
 */

export { credentialContext };

const secretSchemas = {
  adzuna: z.object({ appId: z.string().trim().min(4).max(64), appKey: z.string().trim().min(8).max(128) }),
  jooble: z.object({ apiKey: z.string().trim().min(8).max(128) }),
  himalayas: z.object({ apiKey: z.string().trim().min(8).max(256) }),
  tavily: z.object({ apiKey: z.string().trim().regex(/^tvly-[\w-]{10,200}$/) }),
} as const;

export type SecretFor<S extends KeyedSource> = z.infer<(typeof secretSchemas)[S]>;

export interface CredentialSettings {
  /** Teto diário de consultas definido pela pessoa (respeitando o limite da fonte). */
  dailyLimit?: number;
  /** Domínio do Jooble em que a chave foi criada. */
  host?: string;
}

export function parseSecret<S extends KeyedSource>(source: S, value: unknown): SecretFor<S> {
  return secretSchemas[source].parse(value) as SecretFor<S>;
}

/** Nome e limite de cada serviço com chave. */
export function keyedInfo(source: KeyedSource): { label: string; dailyLimit: number } {
  return source === "tavily" ? { label: "Tavily", dailyLimit: EVENT_SOURCE_INFO.web.dailyLimit! } : { label: SOURCE_INFO[source].label, dailyLimit: SOURCE_INFO[source].dailyLimit ?? 100 };
}

export function defaultDailyLimit(source: KeyedSource): number {
  return keyedInfo(source).dailyLimit;
}

/** Limites máximos aceitos (os das vagas não deixam passar do plano gratuito de cada fonte). */
export const MAX_DAILY_LIMIT: Record<KeyedSource, number> = { adzuna: 250, jooble: 100, himalayas: 10_000, tavily: 500 };

export function cleanSettings(source: KeyedSource, input: CredentialSettings): CredentialSettings {
  const out: CredentialSettings = {};
  if (input.dailyLimit && Number.isFinite(input.dailyLimit))
    out.dailyLimit = Math.max(1, Math.min(Math.round(input.dailyLimit), MAX_DAILY_LIMIT[source]));
  if (source === "jooble") out.host = input.host && isValidJoobleHost(input.host) ? input.host.toLowerCase() : JOOBLE_DEFAULT_HOST;
  return out;
}

export async function saveCredential<S extends KeyedSource>(userId: string, source: S, secret: SecretFor<S>, settings: CredentialSettings) {
  const secretEnc = encryptField(JSON.stringify(secret), credentialContext(userId, source));
  const clean = cleanSettings(source, settings);
  await prisma.sourceCredential.upsert({
    where: { userId_source: { userId, source } },
    create: { userId, source, secretEnc, settings: clean as object, lastStatus: null, lastError: null },
    update: { secretEnc, settings: clean as object, lastStatus: null, lastError: null, lastCheckedAt: null },
  });
  await releaseSource(`${source}:${userId}`);
}

export async function updateCredentialSettings(userId: string, source: KeyedSource, settings: CredentialSettings) {
  await prisma.sourceCredential.update({
    where: { userId_source: { userId, source } },
    data: { settings: cleanSettings(source, settings) as object },
  });
  await releaseSource(`${source}:${userId}`);
}

export async function deleteCredential(userId: string, source: KeyedSource): Promise<boolean> {
  const { count } = await prisma.sourceCredential.deleteMany({ where: { userId, source } });
  return count > 0;
}

export interface LoadedCredential<S extends KeyedSource> {
  secret: SecretFor<S>;
  settings: CredentialSettings;
  dailyLimit: number;
}

export async function loadCredential<S extends KeyedSource>(userId: string, source: S): Promise<LoadedCredential<S> | null> {
  const row = await prisma.sourceCredential.findUnique({ where: { userId_source: { userId, source } } });
  if (!row) return null;
  const secret = parseSecret(source, JSON.parse(decryptField(row.secretEnc, credentialContext(userId, source))));
  const settings = cleanSettings(source, (row.settings ?? {}) as CredentialSettings);
  return { secret, settings, dailyLimit: settings.dailyLimit ?? defaultDailyLimit(source) };
}

export async function markCredential(userId: string, source: KeyedSource, status: "ok" | "error", error?: string) {
  await prisma.sourceCredential.updateMany({
    where: { userId, source },
    data: { lastCheckedAt: new Date(), lastStatus: status, lastError: error?.slice(0, 300) ?? null },
  });
}

/** Situação de cada fonte com chave, sem nunca devolver a chave. */
export async function credentialStatus(userId: string) {
  const rows = await prisma.sourceCredential.findMany({ where: { userId } });
  return Object.fromEntries(
    rows.map((row) => {
      let hint = "";
      try {
        const secret = JSON.parse(decryptField(row.secretEnc, credentialContext(userId, row.source))) as Record<string, string>;
        const value = secret.appKey ?? secret.apiKey ?? "";
        hint = value.length > 4 ? `…${value.slice(-4)}` : "";
      } catch {
        hint = "";
      }
      const settings = cleanSettings(row.source as KeyedSource, (row.settings ?? {}) as CredentialSettings);
      return [
        row.source,
        {
          configured: true,
          hint,
          settings,
          dailyLimit: settings.dailyLimit ?? defaultDailyLimit(row.source as KeyedSource),
          lastStatus: row.lastStatus,
          lastError: row.lastError,
          lastCheckedAt: row.lastCheckedAt,
          updatedAt: row.updatedAt,
        },
      ];
    }),
  ) as Record<string, { configured: true; hint: string; settings: CredentialSettings; dailyLimit: number; lastStatus: string | null; lastError: string | null; lastCheckedAt: Date | null; updatedAt: Date }>;
}
