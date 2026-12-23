import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import type { OAuthGrant } from "@/generated/prisma/client";
import { appChanged, appRefused, missingApp, oauthApp } from "./apps";
import { PROVIDERS, type OAuthProvider, type OAuthPurpose } from "./catalog";
import { oauthTokenContext } from "./crypto-context";
import { endpoints } from "./endpoints";
import { OAuthError } from "./errors";

/** Tokens das contas externas: troca do código, renovação e devolução. Nenhum erro daqui leva um token junto. */

const TIMEOUT_MS = 15_000;
/** Renova um pouco antes de vencer, para o token não morrer no meio de um pedido. */
const MARGIN_MS = 2 * 60_000;

const TokenReply = z.object({
  access_token: z.string().min(1),
  expires_in: z.coerce.number().positive().catch(3600),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});
type TokenReply = z.infer<typeof TokenReply>;

/** Quanto esperar: o cabeçalho vem em segundos ou como data. */
export function retryAfterMs(res: Response, now = Date.now()): number | null {
  const value = res.headers.get("retry-after");
  if (!value) return null;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const notAnswering = (provider: OAuthProvider, retryAfter: number | null = null) => new OAuthError("retry", `${PROVIDERS[provider].The} não respondeu agora. O Farol tenta de novo.`, retryAfter);

/** `fetch` para um endereço oficial da conta: qualquer falha de rede vira "tente de novo". */
export async function providerFetch(provider: OAuthProvider, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw notAnswering(provider);
  }
}

async function askToken(provider: OAuthProvider, params: Record<string, string>): Promise<TokenReply> {
  const res = await providerFetch(provider, endpoints(provider).token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params).toString(),
  });
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) {
    const parsed = TokenReply.safeParse(body);
    if (parsed.success) return parsed.data;
    throw notAnswering(provider);
  }
  const code = z.object({ error: z.string() }).safeParse(body).data?.error;
  if (code === "invalid_grant" || code === "interaction_required" || code === "consent_required")
    throw new OAuthError("expired", `A autorização ${PROVIDERS[provider].at} venceu ou foi retirada. Conecte de novo.`);
  if (code === "invalid_client" || code === "unauthorized_client") throw appRefused(provider);
  if (res.status === 429 || res.status >= 500) throw notAnswering(provider, retryAfterMs(res));
  logger.warn({ provider, status: res.status, code }, "login externo recusado");
  throw new OAuthError("app", `${PROVIDERS[provider].The} recusou o pedido de acesso${code ? ` (${code.slice(0, 60)})` : ""}.`);
}

interface GrantKey {
  profileId: string;
  provider: OAuthProvider;
  purpose: OAuthPurpose;
}

/** Troca o código da volta pelos tokens e guarda a autorização, com tudo criptografado. */
export async function exchangeCode(key: GrantKey, input: { code: string; verifier: string; redirectUri: string; scope: string; required: string }, now = new Date()): Promise<OAuthGrant> {
  const { profileId, provider } = key;
  const app = await oauthApp(profileId, provider);
  if (!app) throw missingApp(provider);
  const reply = await askToken(provider, {
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
    client_id: app.clientId,
    client_secret: app.clientSecret,
    ...(provider === "microsoft" ? { scope: input.scope } : {}),
  });
  const granted = (reply.scope ?? input.scope).split(/\s+/).some((s) => s.toLowerCase().replace("https://graph.microsoft.com/", "") === input.required.toLowerCase());
  if (!granted || !reply.refresh_token) throw new OAuthError("scope", `A permissão pedida não foi dada ${PROVIDERS[provider].at}. Conecte de novo e aceite.`);
  const data = {
    clientId: app.clientId,
    scope: input.scope,
    refreshTokenEnc: encryptField(reply.refresh_token, oauthTokenContext(key, "refresh")),
    accessTokenEnc: encryptField(reply.access_token, oauthTokenContext(key, "access")),
    accessExpiresAt: new Date(now.getTime() + reply.expires_in * 1000),
    status: "ok",
    lastError: null,
  };
  return prisma.oAuthGrant.upsert({ where: { profileId_provider_purpose: key }, create: { ...key, ...data }, update: { ...data, createdAt: now } });
}

/** Marca que a pessoa precisa conectar de novo. Se ela acabou de conectar, a autorização nova não é afetada. */
export async function markExpired(grant: OAuthGrant, message: string): Promise<void> {
  await prisma.oAuthGrant.updateMany({ where: { id: grant.id, refreshTokenEnc: grant.refreshTokenEnc }, data: { status: "expired", lastError: message, accessTokenEnc: null, accessExpiresAt: null } });
}

async function expire(grant: OAuthGrant, err: OAuthError): Promise<never> {
  await markExpired(grant, err.message);
  throw err;
}

/** Token de acesso em dia. `renew` pede outro mesmo que o atual pareça valer (o serviço acabou de recusar). */
export async function accessToken(grant: OAuthGrant, opts: { renew?: boolean; now?: Date } = {}): Promise<string> {
  const now = opts.now ?? new Date();
  const key = { profileId: grant.profileId, provider: grant.provider as OAuthProvider, purpose: grant.purpose as OAuthPurpose };
  if (!opts.renew && grant.accessTokenEnc && grant.accessExpiresAt && grant.accessExpiresAt.getTime() - MARGIN_MS > now.getTime()) return decryptField(grant.accessTokenEnc, oauthTokenContext(key, "access"));
  const app = await oauthApp(key.profileId, key.provider);
  if (!app || app.clientId !== grant.clientId) return expire(grant, app ? appChanged() : missingApp(key.provider));
  let reply: TokenReply;
  try {
    reply = await askToken(key.provider, {
      grant_type: "refresh_token",
      refresh_token: decryptField(grant.refreshTokenEnc, oauthTokenContext(key, "refresh")),
      client_id: app.clientId,
      client_secret: app.clientSecret,
      ...(key.provider === "microsoft" ? { scope: grant.scope } : {}),
    });
  } catch (err) {
    if (err instanceof OAuthError && err.kind !== "retry") return expire(grant, err);
    throw err;
  }
  // A Microsoft troca o token de renovação a cada uso: vale sempre o último.
  const data = {
    accessTokenEnc: encryptField(reply.access_token, oauthTokenContext(key, "access")),
    accessExpiresAt: new Date(now.getTime() + reply.expires_in * 1000),
    ...(reply.refresh_token ? { refreshTokenEnc: encryptField(reply.refresh_token, oauthTokenContext(key, "refresh")) } : {}),
  };
  // Se outra renovação ou uma nova conexão gravou antes, fica a dela; este acesso serve só para esta rodada.
  const { count } = await prisma.oAuthGrant.updateMany({ where: { id: grant.id, refreshTokenEnc: grant.refreshTokenEnc }, data });
  if (!count && !(await prisma.oAuthGrant.count({ where: { id: grant.id } }))) throw new OAuthError("expired", "A conta foi desconectada.");
  Object.assign(grant, data);
  return reply.access_token;
}

export type AccountCall = (path: string, init?: { method?: string; json?: unknown; headers?: Record<string, string> }) => Promise<Response>;

/** Chamadas à API com a conta da pessoa: renova o acesso quando vence e uma vez mais se o serviço recusar. */
export function accountCall(grant: OAuthGrant): AccountCall {
  const provider = grant.provider as OAuthProvider;
  // Pedidos ao mesmo tempo dividem a mesma renovação: com o token trocado a cada uso, uma derrubaria a outra.
  let asking: Promise<string> | null = null;
  const token = (renew: boolean) => (asking ??= accessToken(grant, { renew }).finally(() => (asking = null)));
  return async (path, init = {}) => {
    const send = async (renew: boolean) =>
      providerFetch(provider, `${endpoints(provider).api}${path}`, {
        method: init.method ?? "GET",
        headers: { Authorization: `Bearer ${await token(renew)}`, Accept: "application/json", ...(init.json === undefined ? {} : { "Content-Type": "application/json" }), ...init.headers },
        body: init.json === undefined ? undefined : JSON.stringify(init.json),
      });
    let res = await send(false);
    if (res.status === 401) res = await send(true);
    if (res.status === 401) return expire(grant, new OAuthError("expired", `${PROVIDERS[provider].The} deixou de aceitar a autorização. Conecte de novo.`));
    return res;
  };
}

/**
 * Devolve a autorização ao Google, que oferece isso por programa (na Microsoft, só a pessoa retira, no site
 * dela). Devolver derruba tudo o que o aplicativo tem naquela conta: só quando nada mais aqui usa o mesmo.
 */
export async function giveBack(grants: OAuthGrant[]): Promise<void> {
  const ids = grants.map((g) => g.id);
  await Promise.all(
    grants.map(async (g) => {
      const { revoke } = endpoints(g.provider as OAuthProvider);
      if (!revoke || g.status !== "ok") return;
      if (await prisma.oAuthGrant.count({ where: { id: { notIn: ids }, provider: g.provider, clientId: g.clientId, status: "ok" } })) return;
      try {
        const token = decryptField(g.refreshTokenEnc, oauthTokenContext(g, "refresh"));
        await fetch(revoke, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }).toString(), redirect: "error", signal: AbortSignal.timeout(5_000) });
      } catch (err) {
        logger.warn({ provider: g.provider, err: err instanceof Error ? err.name : "erro" }, "não deu para devolver a autorização");
      }
    }),
  );
}

/** Antes de excluir um perfil ou a conta. */
export async function giveBackAll(where: { profileId: string } | { profile: { userId: string } }): Promise<void> {
  await giveBack(await prisma.oAuthGrant.findMany({ where }));
}
