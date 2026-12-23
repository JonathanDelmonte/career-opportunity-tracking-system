import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { decryptField, encryptField, hmac } from "@/lib/crypto";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { notify } from "@/modules/notifications/service";
import { fieldErrorsFrom, type FieldErrors } from "@/lib/forms";
import { hashPassword, passwordProblem, verifyDummy, verifyPassword } from "./password";
import { createSession, invalidateUserSessions } from "./session-store";
import {
  LOCK_AFTER_CONSECUTIVE,
  LOCK_DURATION_MS,
  tooManyInviteFailures,
  tooManyLoginFailures,
  tooManySecondFactorFailures,
} from "./rate-limit";
import { consumeRecoveryCode, generateRecoveryCodes, newTotpSecret, otpauthUri, totpSecretContext, verifyTotp } from "./totp";

export { PRIVACY_POLICY_VERSION } from "./consent";
import { PRIVACY_POLICY_VERSION } from "./consent";

export type AuthResult =
  | { ok: true; userId: string; token: string; expiresAt: Date; twoFactorPending: boolean }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

const GENERIC_LOGIN_ERROR = "E-mail ou senha incorretos.";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Informe seu nome").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido").max(254),
  password: z.string(),
  acceptPrivacy: z.literal(true, { error: "É necessário aceitar a política de privacidade" }),
});

export type RegistrationState = { open: boolean; firstUser: boolean; inviteRequired: boolean };

/**
 * Quem pode criar conta pela página de cadastro:
 *  - INVITE_CODE definido: quem tiver o código, inclusive a primeira conta (que vira administradora);
 *  - ALLOW_REGISTRATION=true (sem INVITE_CODE): qualquer pessoa;
 *  - nenhum dos dois: só a primeira conta, e só fora de produção. Em produção o endereço é público
 *    e quem chegasse primeiro viraria administrador; ali a primeira conta exige INVITE_CODE ou a
 *    linha de comando (npm run user:create).
 */
export async function registrationOpen(): Promise<RegistrationState> {
  const users = await prisma.user.count();
  const { INVITE_CODE, ALLOW_REGISTRATION, NODE_ENV } = env();
  const firstUser = users === 0;
  if (INVITE_CODE) return { open: true, firstUser, inviteRequired: true };
  return { open: ALLOW_REGISTRATION || (firstUser && NODE_ENV !== "production"), firstUser, inviteRequired: false };
}

const inviteSchema = z.object({ inviteCode: z.string().max(200).optional() });

/** Compara em tempo constante (resumos SHA-256 têm sempre o mesmo tamanho). */
function inviteCodeMatches(typed: string, expected: string): boolean {
  const digest = (v: string) => createHash("sha256").update(v.normalize("NFC")).digest();
  return timingSafeEqual(digest(typed), digest(expected));
}

/** Confere o código de convite antes de qualquer outra validação. Devolve o erro, ou null se o código confere. */
async function inviteProblem(input: unknown, expected: string, meta: RequestMeta): Promise<AuthResult | null> {
  if (await tooManyInviteFailures(meta.ipAddress))
    return { ok: false, error: "Muitas tentativas com código de convite inválido. Aguarde 15 minutos e tente de novo." };
  const typed = inviteSchema.safeParse(input).data?.inviteCode?.trim() ?? "";
  if (!typed) return { ok: false, error: "Informe o código de convite.", fieldErrors: { inviteCode: ["Informe o código de convite."] } };
  if (inviteCodeMatches(typed, expected)) return null;
  await audit({ action: "auth.register.invite_failed", ...meta });
  return { ok: false, error: "Código de convite inválido.", fieldErrors: { inviteCode: ["Código de convite inválido."] } };
}

export async function registerUser(input: unknown, meta: RequestMeta): Promise<AuthResult> {
  const { open, firstUser, inviteRequired } = await registrationOpen();
  if (!open) return { ok: false, error: "O cadastro de novas contas está fechado nesta instalação." };
  const inviteCode = env().INVITE_CODE;
  if (inviteRequired && inviteCode) {
    const invalid = await inviteProblem(input, inviteCode, meta);
    if (invalid) return invalid;
  }

  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Revise os campos destacados.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const { name, email, password } = parsed.data;

  const problem = passwordProblem(password, { email, name });
  if (problem) return { ok: false, error: "Senha fraca.", fieldErrors: { password: [problem] } };

  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) return { ok: false, error: "Não foi possível criar a conta com este e-mail." };

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash,
      role: firstUser ? "ADMIN" : "USER",
      consents: { create: { kind: "privacy_policy", version: PRIVACY_POLICY_VERSION } },
    },
  });

  await audit({ action: "auth.register", userId: user.id, ...meta, metadata: { firstUser, invite: inviteRequired } });
  await notify({
    userId: user.id,
    kind: "system",
    title: "Bem-vindo ao Farol",
    body: "Comece criando um perfil e cadastrando suas informações. O currículo principal é montado a partir delas.",
    link: "/perfis",
  });

  const session = await createSession(user.id, meta);
  return { ok: true, userId: user.id, token: session.token, expiresAt: session.expiresAt, twoFactorPending: false };
}

const accountSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome (mínimo de 2 caracteres)").max(120),
  email: z.string().trim().toLowerCase().email("E-mail inválido").max(254),
  password: z.string(),
  admin: z.boolean().default(false),
});

export type CreateAccountResult =
  | { ok: true; userId: string; role: "ADMIN" | "USER" }
  | { ok: false; error: string };

/**
 * Cria uma conta por um canal administrativo (linha de comando), mesmo com o cadastro público
 * fechado. Não abre sessão e NÃO registra o aceite da política de privacidade: a própria pessoa
 * aceita no primeiro acesso (ver /consentimento). A primeira conta da instalação é sempre ADMIN.
 */
export async function createAccount(input: unknown, meta: RequestMeta): Promise<CreateAccountResult> {
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues.map((i) => i.message).join(" ") };
  const { name, email, password, admin } = parsed.data;

  const problem = passwordProblem(password, { email, name });
  if (problem) return { ok: false, error: `Senha fraca: ${problem}` };

  const exists = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (exists) return { ok: false, error: "Já existe uma conta com este e-mail." };

  const firstUser = (await prisma.user.count()) === 0;
  const role = admin || firstUser ? "ADMIN" : "USER";
  const user = await prisma.user.create({
    data: { name, email, passwordHash: await hashPassword(password), role },
    select: { id: true },
  });

  await audit({ action: "auth.register", userId: user.id, ...meta, metadata: { firstUser, via: "cli", role } });
  await notify({
    userId: user.id,
    kind: "system",
    title: "Bem-vindo ao Farol",
    body: "Sua conta foi criada pelo administrador desta instalação. Revise seu perfil e suas informações; o currículo principal é montado a partir delas.",
    link: "/perfis",
  });
  return { ok: true, userId: user.id, role };
}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, "Informe o e-mail").max(254),
  password: z.string().min(1, "Informe a senha").max(256),
});

export async function loginUser(input: unknown, meta: RequestMeta): Promise<AuthResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Preencha e-mail e senha.", fieldErrors: fieldErrorsFrom(parsed.error) };
  const { email, password } = parsed.data;
  const subject = hmac(`login:${email}`);

  if (await tooManyLoginFailures(subject, meta.ipAddress)) {
    await audit({ action: "auth.login.locked", subject, ...meta });
    return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos e tente novamente." };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await verifyDummy(password);
    await audit({ action: "auth.login.failed", subject, ...meta, metadata: { reason: "unknown_email" } });
    return { ok: false, error: GENERIC_LOGIN_ERROR };
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await verifyDummy(password);
    await audit({ action: "auth.login.locked", userId: user.id, subject, ...meta });
    return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos e tente novamente." };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const fails = user.failedLoginCount + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: fails,
        lockedUntil: fails >= LOCK_AFTER_CONSECUTIVE ? new Date(Date.now() + LOCK_DURATION_MS) : null,
      },
    });
    await audit({ action: "auth.login.failed", userId: user.id, subject, ...meta, metadata: { reason: "bad_password" } });
    if (fails === LOCK_AFTER_CONSECUTIVE)
      await notify({
        userId: user.id,
        kind: "security",
        title: "Login bloqueado temporariamente",
        body: "Detectamos várias tentativas de login com senha incorreta. O acesso foi bloqueado por 15 minutos.",
      });
    return { ok: false, error: GENERIC_LOGIN_ERROR };
  }

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });

  const pending = user.totpEnabledAt !== null;
  const session = await createSession(user.id, meta, { twoFactorPending: pending });
  if (!pending) await completeLogin(user.id, meta);
  return { ok: true, userId: user.id, token: session.token, expiresAt: session.expiresAt, twoFactorPending: pending };
}

/** Efeitos de um login concluído (após senha e, se ativo, segundo fator). */
async function completeLogin(userId: string, meta: RequestMeta) {
  const seenBefore = meta.userAgent
    ? await prisma.auditLog.count({ where: { userId, action: "auth.login", userAgent: meta.userAgent.slice(0, 400) } })
    : 1;
  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  await audit({ action: "auth.login", userId, ...meta });
  const total = await prisma.auditLog.count({ where: { userId, action: "auth.login" } });
  if (seenBefore === 0 && total > 1)
    await notify({
      userId,
      kind: "security",
      title: "Novo acesso detectado",
      body: `Login a partir de um dispositivo ou navegador novo${meta.ipAddress ? ` (IP ${meta.ipAddress})` : ""}. Se não foi você, altere sua senha e encerre as sessões.`,
      link: "/configuracoes/seguranca",
    });
}

export async function verifySecondFactor(
  sessionId: string,
  code: string,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await prisma.session.findUnique({ where: { id: sessionId }, include: { user: true } });
  if (!session || !session.twoFactorPending || session.expiresAt.getTime() < Date.now())
    return { ok: false, error: "Sessão de verificação expirada. Faça login novamente." };
  const user = session.user;
  if (!user.totpSecretEnc || !user.totpEnabledAt) return { ok: false, error: "Verificação em duas etapas não está ativa." };
  if (await tooManySecondFactorFailures(user.id))
    return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos e faça login novamente." };

  const secret = decryptField(user.totpSecretEnc, totpSecretContext(user.id));
  const result = verifyTotp(secret, code, user.totpLastUsedStep);
  let usedRecovery = false;
  if (result.ok) {
    await prisma.user.update({ where: { id: user.id }, data: { totpLastUsedStep: result.step } });
  } else {
    const remaining = consumeRecoveryCode(user.totpRecoveryCodes, code);
    if (!remaining) {
      await audit({ action: "auth.2fa.challenge.failed", userId: user.id, ...meta });
      return { ok: false, error: "Código inválido." };
    }
    usedRecovery = true;
    await prisma.user.update({ where: { id: user.id }, data: { totpRecoveryCodes: remaining } });
  }

  await prisma.session.update({
    where: { id: sessionId },
    data: { twoFactorPending: false, expiresAt: new Date(Date.now() + env().SESSION_TTL_DAYS * 86_400_000) },
  });
  if (usedRecovery) {
    await audit({ action: "auth.2fa.recovery_used", userId: user.id, ...meta });
    await notify({
      userId: user.id,
      kind: "security",
      title: "Código de recuperação utilizado",
      body: `Um código de recuperação foi usado para entrar. Restam ${user.totpRecoveryCodes.length - 1}.`,
      link: "/configuracoes/seguranca",
    });
  }
  await completeLogin(user.id, meta);
  return { ok: true };
}

export async function changePassword(
  userId: string,
  input: { current: string; next: string; confirm: string },
  currentSessionId: string,
  meta: RequestMeta,
): Promise<{ ok: true; revoked: number } | { ok: false; error: string; fieldErrors?: FieldErrors }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, input.current)))
    return { ok: false, error: "Senha atual incorreta.", fieldErrors: { current: ["Senha atual incorreta."] } };
  if (input.next !== input.confirm)
    return { ok: false, error: "As senhas não conferem.", fieldErrors: { confirm: ["As senhas não conferem."] } };
  const problem = passwordProblem(input.next, { email: user.email, name: user.name });
  if (problem) return { ok: false, error: "Senha fraca.", fieldErrors: { next: [problem] } };
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(input.next) } });
  const revoked = await invalidateUserSessions(userId, currentSessionId);
  await audit({ action: "auth.password.change", userId, ...meta, metadata: { revokedSessions: revoked } });
  await notify({ userId, kind: "security", title: "Senha alterada", body: "Sua senha foi alterada e as outras sessões foram encerradas." });
  return { ok: true, revoked };
}

export type AdminResetResult =
  | { ok: true; userId: string; revokedSessions: number; twoFactorDisabled: boolean }
  | { ok: false; error: string };

/**
 * Redefinição de acesso pelo administrador da instalação (linha de comando), para quem esqueceu a
 * senha ou perdeu o autenticador e os códigos de recuperação — enquanto não há envio de e-mail.
 * Encerra todas as sessões da conta, registra na auditoria e avisa a pessoa.
 */
export async function adminResetAccess(
  input: { email: string; password?: string; disableTwoFactor?: boolean },
  meta: RequestMeta,
): Promise<AdminResetResult> {
  if (!input.password && !input.disableTwoFactor) return { ok: false, error: "Nada a fazer: informe uma nova senha e/ou a desativação do 2FA." };
  const user = await prisma.user.findUnique({ where: { email: normalizeEmail(input.email) } });
  if (!user) return { ok: false, error: "Nenhuma conta com este e-mail." };

  let passwordHash: string | undefined;
  if (input.password) {
    const problem = passwordProblem(input.password, { email: user.email, name: user.name });
    if (problem) return { ok: false, error: `Senha fraca: ${problem}` };
    passwordHash = await hashPassword(input.password);
  }
  const twoFactorDisabled = Boolean(input.disableTwoFactor && user.totpEnabledAt);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginCount: 0,
      lockedUntil: null,
      ...(passwordHash ? { passwordHash } : {}),
      ...(input.disableTwoFactor ? { totpEnabledAt: null, totpSecretEnc: null, totpLastUsedStep: null, totpRecoveryCodes: [] } : {}),
    },
  });
  const revokedSessions = await invalidateUserSessions(user.id);
  await audit({
    action: "auth.admin_reset",
    userId: user.id,
    ...meta,
    metadata: { password: Boolean(passwordHash), twoFactorDisabled, revokedSessions },
  });
  const summary =
    passwordHash && twoFactorDisabled
      ? "A senha foi trocada e a verificação em duas etapas foi desativada."
      : passwordHash
        ? "A senha foi trocada."
        : twoFactorDisabled
          ? "A verificação em duas etapas foi desativada."
          : "O bloqueio por tentativas de login foi removido.";
  await notify({
    userId: user.id,
    kind: "security",
    title: "Acesso redefinido pelo administrador",
    body: `${summary} Todas as sessões foram encerradas. Se não foi você quem pediu, fale com o administrador.`,
    link: "/configuracoes/seguranca",
  });
  return { ok: true, userId: user.id, revokedSessions, twoFactorDisabled };
}

// ───── 2FA (TOTP) ─────

export async function beginTotpEnrollment(userId: string): Promise<{ secret: string; uri: string; qrDataUrl: string }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.totpEnabledAt) throw new Error("2FA já está ativo");
  const secret = newTotpSecret();
  await prisma.user.update({ where: { id: userId }, data: { totpSecretEnc: encryptField(secret, totpSecretContext(userId)) } });
  const uri = otpauthUri(secret, user.email);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: "#0b0d10", light: "#ffffff" } });
  return { secret, uri, qrDataUrl };
}

export async function confirmTotpEnrollment(
  userId: string,
  code: string,
  meta: RequestMeta,
): Promise<{ ok: true; recoveryCodes: string[] } | { ok: false; error: string }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.totpSecretEnc || user.totpEnabledAt) return { ok: false, error: "Inicie a configuração novamente." };
  const secret = decryptField(user.totpSecretEnc, totpSecretContext(userId));
  const r = verifyTotp(secret, code, null);
  if (!r.ok) return { ok: false, error: "Código inválido. Confira o horário do seu celular e tente novamente." };
  const { codes, hashes } = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: { totpEnabledAt: new Date(), totpLastUsedStep: r.step, totpRecoveryCodes: hashes },
  });
  await audit({ action: "auth.2fa.enable", userId, ...meta });
  await notify({ userId, kind: "security", title: "Verificação em duas etapas ativada", body: "Sua conta agora exige um código do aplicativo autenticador ao entrar." });
  return { ok: true, recoveryCodes: codes };
}

export async function disableTotp(
  userId: string,
  password: string,
  meta: RequestMeta,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!(await verifyPassword(user.passwordHash, password))) return { ok: false, error: "Senha incorreta." };
  await prisma.user.update({
    where: { id: userId },
    data: { totpEnabledAt: null, totpSecretEnc: null, totpLastUsedStep: null, totpRecoveryCodes: [] },
  });
  await audit({ action: "auth.2fa.disable", userId, ...meta });
  await notify({ userId, kind: "security", title: "Verificação em duas etapas desativada", body: "Se não foi você, altere sua senha imediatamente." });
  return { ok: true };
}
