import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { randomToken, sha256Hex } from "@/lib/crypto";
import type { RequestMeta } from "@/modules/audit/audit";

/**
 * Sessões em banco (padrão recomendado para revogação imediata).
 * O cookie carrega um token aleatório de 256 bits; o banco guarda apenas seu SHA-256.
 */

const DAY = 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL = 5 * 60 * 1000;

export function sessionCookieName(): string {
  return env().NODE_ENV === "production" ? "__Host-farol_session" : "farol_session";
}

export function sessionIdFromToken(token: string): string {
  return sha256Hex(token);
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "USER";
  totpEnabled: boolean;
  activeProfileId: string | null;
}

export interface ValidSession {
  id: string;
  expiresAt: Date;
  twoFactorPending: boolean;
  user: SessionUser;
}

export async function createSession(
  userId: string,
  meta: RequestMeta,
  opts: { twoFactorPending?: boolean } = {},
): Promise<{ token: string; expiresAt: Date; sessionId: string }> {
  const token = randomToken(32);
  const sessionId = sessionIdFromToken(token);
  // Sessões aguardando 2FA expiram em 10 minutos.
  const ttl = opts.twoFactorPending ? 10 * 60 * 1000 : env().SESSION_TTL_DAYS * DAY;
  const expiresAt = new Date(Date.now() + ttl);
  await prisma.session.create({
    data: {
      id: sessionId,
      userId,
      expiresAt,
      ipAddress: meta.ipAddress ?? null,
      userAgent: meta.userAgent?.slice(0, 400) ?? null,
      twoFactorPending: opts.twoFactorPending ?? false,
    },
  });
  return { token, expiresAt, sessionId };
}

export async function validateSessionToken(token: string): Promise<ValidSession | null> {
  if (!token || token.length < 20 || token.length > 100) return null;
  const id = sessionIdFromToken(token);
  const row = await prisma.session.findUnique({
    where: { id },
    include: {
      user: {
        select: { id: true, email: true, name: true, role: true, totpEnabledAt: true, activeProfileId: true },
      },
    },
  });
  if (!row) return null;
  const now = Date.now();
  if (row.expiresAt.getTime() <= now) {
    await prisma.session.delete({ where: { id } }).catch(() => undefined);
    return null;
  }

  let expiresAt = row.expiresAt;
  const ttl = env().SESSION_TTL_DAYS * DAY;
  const data: { lastSeenAt?: Date; expiresAt?: Date } = {};
  if (!row.twoFactorPending && expiresAt.getTime() - now < ttl / 2) {
    expiresAt = new Date(now + ttl); // renovação deslizante
    data.expiresAt = expiresAt;
  }
  if (now - row.lastSeenAt.getTime() > TOUCH_INTERVAL) data.lastSeenAt = new Date(now);
  if (Object.keys(data).length) await prisma.session.update({ where: { id }, data }).catch(() => undefined);

  return {
    id: row.id,
    expiresAt,
    twoFactorPending: row.twoFactorPending,
    user: {
      id: row.user.id,
      email: row.user.email,
      name: row.user.name,
      role: row.user.role,
      totpEnabled: row.user.totpEnabledAt !== null,
      activeProfileId: row.user.activeProfileId,
    },
  };
}

export async function invalidateSession(sessionId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { id: sessionId } });
}

export async function invalidateUserSessions(userId: string, exceptSessionId?: string): Promise<number> {
  const r = await prisma.session.deleteMany({
    where: { userId, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
  });
  return r.count;
}

export async function purgeExpiredSessions(): Promise<number> {
  const r = await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return r.count;
}
