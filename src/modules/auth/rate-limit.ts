import { prisma } from "@/lib/db";

/**
 * Limitação de tentativas de login baseada no histórico de auditoria (funciona com várias
 * instâncias, sem Redis). Janela de 15 minutos.
 */
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILS_PER_SUBJECT = 5;
export const MAX_FAILS_PER_IP = 25;
export const LOCK_AFTER_CONSECUTIVE = 10;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

export async function tooManyLoginFailures(subject: string, ip: string | null | undefined): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  const [bySubject, byIp] = await Promise.all([
    prisma.auditLog.count({ where: { subject, action: "auth.login.failed", createdAt: { gte: since } } }),
    ip ? prisma.auditLog.count({ where: { ipAddress: ip, action: "auth.login.failed", createdAt: { gte: since } } }) : 0,
  ]);
  return bySubject >= MAX_FAILS_PER_SUBJECT || byIp >= MAX_FAILS_PER_IP;
}

/** Cadastro com código de convite errado: por IP e no total, na mesma janela de 15 minutos. */
export const MAX_INVITE_FAILS_PER_IP = 10;
export const MAX_INVITE_FAILS_TOTAL = 100;

export async function tooManyInviteFailures(ip: string | null | undefined): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  const action = "auth.register.invite_failed";
  const [byIp, total] = await Promise.all([
    ip ? prisma.auditLog.count({ where: { ipAddress: ip, action, createdAt: { gte: since } } }) : 0,
    prisma.auditLog.count({ where: { action, createdAt: { gte: since } } }),
  ]);
  return byIp >= MAX_INVITE_FAILS_PER_IP || total >= MAX_INVITE_FAILS_TOTAL;
}

export async function tooManySecondFactorFailures(userId: string): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MS);
  const n = await prisma.auditLog.count({
    where: { userId, action: "auth.2fa.challenge.failed", createdAt: { gte: since } },
  });
  return n >= MAX_FAILS_PER_SUBJECT;
}
