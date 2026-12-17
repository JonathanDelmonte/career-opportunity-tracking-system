import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { sessionCookieName, validateSessionToken, type SessionUser, type ValidSession } from "./session-store";

/**
 * Camada de acesso (DAL): toda página, ação e rota protegida valida a sessão aqui.
 * O proxy.ts faz apenas uma checagem otimista (presença do cookie) — nunca confiar só nele.
 */

export const getSession = cache(async (): Promise<ValidSession | null> => {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (!token) return null;
  return validateSessionToken(token);
});

export async function requireSession(): Promise<ValidSession> {
  const session = await getSession();
  if (!session) redirect("/entrar");
  if (session.twoFactorPending) redirect("/entrar/verificacao");
  return session;
}

export async function requireUser(): Promise<SessionUser> {
  return (await requireSession()).user;
}

/** Para Route Handlers: retorna null em vez de redirecionar. */
export async function getAuthenticatedUser(): Promise<SessionUser | null> {
  const s = await getSession();
  return s && !s.twoFactorPending ? s.user : null;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  const store = await cookies();
  store.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: env().NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(sessionCookieName());
}
