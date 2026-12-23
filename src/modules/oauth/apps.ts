import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { env } from "@/lib/env";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { PROVIDERS, type OAuthProvider } from "./catalog";
import { oauthAppContext } from "./crypto-context";
import { OAuthError } from "./errors";

/**
 * Aplicativo de login usado por um perfil: o que a própria pessoa cadastrou no Google ou na Microsoft ou, sem
 * ele, o da instalação (variáveis de ambiente). A chave secreta nunca volta para a tela.
 */

export interface OAuthAppView {
  /** O ID é público: aparece no endereço da página de login. */
  clientId: string;
  own: boolean;
}

function installationApp(provider: OAuthProvider): { clientId: string; clientSecret: string } | null {
  const e = env();
  const [clientId, clientSecret] = provider === "google" ? [e.GOOGLE_CLIENT_ID, e.GOOGLE_CLIENT_SECRET] : [e.MICROSOFT_CLIENT_ID, e.MICROSOFT_CLIENT_SECRET];
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export async function oauthApp(profileId: string, provider: OAuthProvider): Promise<{ clientId: string; clientSecret: string } | null> {
  const own = await prisma.oAuthApp.findUnique({ where: { profileId_provider: { profileId, provider } } });
  return own ? { clientId: own.clientId, clientSecret: decryptField(own.secretEnc, oauthAppContext(profileId, provider)) } : installationApp(provider);
}

export async function oauthAppView(profileId: string, provider: OAuthProvider): Promise<OAuthAppView | null> {
  const own = await prisma.oAuthApp.findUnique({ where: { profileId_provider: { profileId, provider } }, select: { clientId: true } });
  if (own) return { clientId: own.clientId, own: true };
  const shared = installationApp(provider);
  return shared && { clientId: shared.clientId, own: false };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Confere o formato do que foi colado e diz qual campo a pessoa provavelmente trocou. */
export function appProblem(provider: OAuthProvider, clientId: string, clientSecret: string): { field: "clientId" | "clientSecret"; message: string } | null {
  if (provider === "google") {
    if (!/^[\w-]{10,150}\.apps\.googleusercontent\.com$/.test(clientId)) return { field: "clientId", message: "O ID do cliente do Google termina em .apps.googleusercontent.com." };
    if (/\.apps\.googleusercontent\.com$/.test(clientSecret)) return { field: "clientSecret", message: "Este é o ID do cliente. Aqui vai a chave secreta." };
  } else {
    if (!UUID.test(clientId)) return { field: "clientId", message: "O ID do aplicativo tem este formato: 00000000-0000-0000-0000-000000000000." };
    if (UUID.test(clientSecret)) return { field: "clientSecret", message: "Este é o ID do segredo. Copie o campo “Valor”, que só aparece logo depois de criar." };
  }
  return /^\S{12,200}$/.test(clientSecret) ? null : { field: "clientSecret", message: "Cole a chave secreta inteira, sem espaços." };
}

export async function saveOAuthApp(userId: string, profileId: string, provider: OAuthProvider, input: { clientId: string; clientSecret: string }, meta: RequestMeta): Promise<void> {
  const data = { clientId: input.clientId, secretEnc: encryptField(input.clientSecret, oauthAppContext(profileId, provider)) };
  await prisma.oAuthApp.upsert({ where: { profileId_provider: { profileId, provider } }, create: { profileId, provider, ...data }, update: data });
  await expireOtherApps(profileId, provider, input.clientId);
  await audit({ action: "oauth.app.save", userId, profileId, entityType: "oauthApp", entityId: provider, ...meta });
}

export async function removeOAuthApp(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  const { count } = await prisma.oAuthApp.deleteMany({ where: { profileId, provider, profile: { userId } } });
  if (!count) return;
  await expireOtherApps(profileId, provider, installationApp(provider)?.clientId ?? null);
  await audit({ action: "oauth.app.remove", userId, profileId, entityType: "oauthApp", entityId: provider, ...meta });
}

const APP_CHANGED = "O aplicativo de login mudou. Conecte de novo.";

/** Uma autorização só vale com o aplicativo que a recebeu. */
const expireOtherApps = (profileId: string, provider: OAuthProvider, clientId: string | null) =>
  prisma.oAuthGrant.updateMany({ where: { profileId, provider, status: "ok", ...(clientId ? { clientId: { not: clientId } } : {}) }, data: { status: "expired", lastError: APP_CHANGED, accessTokenEnc: null, accessExpiresAt: null } });

export const appChanged = () => new OAuthError("expired", APP_CHANGED);
export const missingApp = (provider: OAuthProvider) => new OAuthError("app", `Antes de conectar, cadastre um aplicativo ${PROVIDERS[provider].at} e cole aqui o ID e a chave secreta dele.`);
export const appRefused = (provider: OAuthProvider) => new OAuthError("app", `${PROVIDERS[provider].The} não reconheceu o ID ou a chave secreta do aplicativo. Confira os dois e conecte de novo.`);
