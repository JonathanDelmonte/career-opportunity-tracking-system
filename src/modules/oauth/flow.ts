import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { decryptField, encryptField, randomToken, safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import type { OAuthGrant } from "@/generated/prisma/client";
import { missingApp, oauthApp } from "./apps";
import { OAUTH_PURPOSES, PROVIDERS, returnPath, type OAuthProvider, type OAuthPurpose } from "./catalog";
import { endpoints } from "./endpoints";
import { OAuthError } from "./errors";
import { exchangeCode } from "./tokens";

/**
 * Ida e volta do login numa conta externa: código de autorização com PKCE e `state`. O que liga a volta à ida
 * fica num cookie criptografado deste navegador, preso à conta do Farol, e vale uma vez só, por dez minutos.
 */

const COOKIE = "farol_oauth";
const COOKIE_PATH = "/api/v1/integracoes";
const ATTEMPT_MS = 10 * 60_000;

/** Permissão pedida para cada uso. `required` é a que precisa vir na resposta. */
const SCOPES: Record<OAuthPurpose, Partial<Record<OAuthProvider, { scope: string; required: string }>>> = {
  calendar: {
    // Só os calendários criados pelo próprio aplicativo: o Farol não enxerga a agenda da pessoa.
    google: { scope: "https://www.googleapis.com/auth/calendar.app.created", required: "https://www.googleapis.com/auth/calendar.app.created" },
    // O Outlook não oferece permissão menor: esta alcança todos os calendários da conta.
    microsoft: { scope: "offline_access Calendars.ReadWrite", required: "Calendars.ReadWrite" },
  },
  // Só leitura. O Gmail não passa por aqui: quem lê é um script na conta da própria pessoa (ADR 0026).
  mailbox: { microsoft: { scope: "offline_access Mail.Read", required: "Mail.Read" } },
};

function scopeFor(purpose: OAuthPurpose, provider: OAuthProvider) {
  const scope = SCOPES[purpose][provider];
  if (!scope) throw new OAuthError("app", `O Farol não usa o login ${PROVIDERS[provider].of} para isso.`);
  return scope;
}

/** Uso de um pedido pela volta dele: serve só para escolher a tela quando o pedido já não vale. */
export const purposeOf = (state: string | null): OAuthPurpose => OAUTH_PURPOSES.find((p) => state?.startsWith(`${p}.`)) ?? "calendar";

interface Attempt<T> {
  provider: OAuthProvider;
  purpose: OAuthPurpose;
  profileId: string;
  state: string;
  verifier: string;
  until: number;
  /** O que a pessoa escolheu antes de ir, para valer na volta. */
  options: T;
}

const attemptContext = (userId: string) => `OAuthAttempt:${userId}`;
export const appUrl = () => env().APP_URL.replace(/\/+$/, "");
export const redirectUri = (provider: OAuthProvider) => `${appUrl()}${returnPath(provider)}`;

/** Começa o login: guarda a tentativa no navegador e devolve o endereço da página da conta. */
export async function beginAuthorization<T>(userId: string, input: { profileId: string; provider: OAuthProvider; purpose: OAuthPurpose; options: T }, now = new Date()): Promise<string> {
  const { provider, purpose } = input;
  const { scope } = scopeFor(purpose, provider);
  const app = await oauthApp(input.profileId, provider);
  if (!app) throw missingApp(provider);
  const attempt: Attempt<T> = { ...input, state: `${purpose}.${randomToken(24)}`, verifier: randomToken(48), until: now.getTime() + ATTEMPT_MS };
  (await cookies()).set(COOKIE, encryptField(JSON.stringify(attempt), attemptContext(userId)), {
    httpOnly: true,
    secure: env().NODE_ENV === "production",
    sameSite: "lax",
    path: COOKIE_PATH,
    maxAge: ATTEMPT_MS / 1000,
  });
  const params = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirectUri(provider),
    response_type: "code",
    scope,
    state: attempt.state,
    code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"),
    code_challenge_method: "S256",
    // O Google só manda o token de renovação quando a pessoa aceita de novo.
    ...(provider === "google" ? { access_type: "offline", prompt: "consent" } : { response_mode: "query", prompt: "select_account" }),
  });
  return `${endpoints(provider).authorize}?${params}`;
}

const lost = () => new OAuthError("attempt", "O pedido de conexão venceu ou foi feito em outro navegador. Comece de novo.");

/** Lê a tentativa guardada neste navegador e a descarta: cada uma vale uma volta só. */
export async function takeAttempt<T>(userId: string, provider: OAuthProvider, state: string | null, now = new Date()): Promise<Attempt<T>> {
  const store = await cookies();
  const value = store.get(COOKIE)?.value;
  store.set(COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
  if (!value || !state) throw lost();
  let attempt: Attempt<T>;
  try {
    attempt = JSON.parse(decryptField(value, attemptContext(userId))) as Attempt<T>;
  } catch {
    throw lost();
  }
  if (attempt.provider !== provider || attempt.until < now.getTime() || !safeEqual(attempt.state, state)) throw lost();
  return attempt;
}

export async function finishAuthorization(attempt: Attempt<unknown>, code: string, now = new Date()): Promise<OAuthGrant> {
  const { profileId, provider, purpose, verifier } = attempt;
  return exchangeCode({ profileId, provider, purpose }, { code, verifier, redirectUri: redirectUri(provider), ...scopeFor(purpose, provider) }, now);
}
