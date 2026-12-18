import { beforeEach, describe, expect, it } from "vitest";
import { Secret, TOTP } from "otpauth";
import { prisma } from "@/lib/db";
import {
  adminResetAccess,
  beginTotpEnrollment,
  changePassword,
  confirmTotpEnrollment,
  createAccount,
  loginUser,
  registerUser,
  registrationOpen,
  verifySecondFactor,
} from "@/modules/auth/service";
import { acceptPrivacyPolicy, hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { invalidateSession, sessionIdFromToken, validateSessionToken } from "@/modules/auth/session-store";
import { META, PASSWORD, makeUser, resetDatabase } from "./helpers";

beforeEach(resetDatabase);

async function login(email: string, password = PASSWORD) {
  const r = await loginUser({ email, password }, META);
  if (!r.ok) throw new Error(`login falhou: ${r.error}`);
  return r;
}

describe("criação de contas pela linha de comando", () => {
  it("a primeira conta vira administradora, com senha em Argon2id e sem consentimento em nome da pessoa", async () => {
    const r = await createAccount({ email: "Ana@Example.com", name: "Ana Teste", password: PASSWORD }, META);
    expect(r).toMatchObject({ ok: true, role: "ADMIN" });

    const user = await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain(PASSWORD);
    expect(await hasCurrentPrivacyConsent(user.id)).toBe(false);

    const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: user.id, action: "auth.register" } });
    expect(log.metadata).toMatchObject({ via: "cli", firstUser: true, role: "ADMIN" });
    expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(1);
  });

  it("as contas seguintes são comuns, a menos que se peça administrador", async () => {
    await makeUser("ana@example.com");
    expect(await createAccount({ email: "bruno@example.com", name: "Bruno Teste", password: PASSWORD }, META)).toMatchObject({
      ok: true,
      role: "USER",
    });
    expect(
      await createAccount({ email: "carla@example.com", name: "Carla Teste", password: PASSWORD, admin: true }, META),
    ).toMatchObject({ ok: true, role: "ADMIN" });
  });

  it("recusa e-mail repetido (sem diferenciar maiúsculas) e senha fraca", async () => {
    await makeUser("ana@example.com");
    const dup = await createAccount({ email: "ANA@example.com", name: "Outra Pessoa", password: PASSWORD }, META);
    expect(dup).toEqual({ ok: false, error: "Já existe uma conta com este e-mail." });

    const weak = await createAccount({ email: "bruno@example.com", name: "Bruno Teste", password: "1234567890" }, META);
    expect(weak.ok).toBe(false);
    expect(await prisma.user.count()).toBe(1);
  });
});

describe("cadastro público", () => {
  it("fica aberto só para a primeira conta quando ALLOW_REGISTRATION está desligado", async () => {
    expect(await registrationOpen()).toEqual({ open: true, firstUser: true, inviteRequired: false });
    await makeUser("ana@example.com");
    expect(await registrationOpen()).toEqual({ open: false, firstUser: false, inviteRequired: false });

    const r = await registerUser(
      { name: "Bruno Teste", email: "bruno@example.com", password: PASSWORD, acceptPrivacy: true },
      META,
    );
    expect(r).toMatchObject({ ok: false });
    expect(await prisma.user.count()).toBe(1);
  });
});

describe("login e sessões", () => {
  it("abre a sessão guardando no banco só o hash do token", async () => {
    const userId = await makeUser("ana@example.com");
    const r = await login(" ANA@example.com ");
    expect(r.twoFactorPending).toBe(false);

    const row = await prisma.session.findUniqueOrThrow({ where: { id: sessionIdFromToken(r.token) } });
    expect(row.id).not.toBe(r.token);
    expect(row).toMatchObject({ userId, ipAddress: META.ipAddress, userAgent: META.userAgent });
    expect((await validateSessionToken(r.token))?.user.id).toBe(userId);

    await invalidateSession(row.id);
    expect(await validateSessionToken(r.token)).toBeNull();
  });

  it("responde igual para e-mail inexistente e para senha errada", async () => {
    await makeUser("ana@example.com");
    const wrongPassword = await loginUser({ email: "ana@example.com", password: "senha-errada-123" }, META);
    const unknownEmail = await loginUser({ email: "ninguem@example.com", password: "senha-errada-123" }, META);
    expect(wrongPassword).toEqual(unknownEmail);
    expect(wrongPassword.ok).toBe(false);
  });

  it("bloqueia depois de 5 tentativas erradas, mesmo que a senha certa venha em seguida", async () => {
    await makeUser("ana@example.com");
    for (let i = 0; i < 5; i++) await loginUser({ email: "ana@example.com", password: `senha-errada-${i}` }, META);

    const r = await loginUser({ email: "ana@example.com", password: PASSWORD }, META);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Muitas tentativas/);
    expect(await prisma.session.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "auth.login.locked" } })).toBe(1);
  });

  it("trocar a senha encerra as outras sessões e mantém a atual", async () => {
    const userId = await makeUser("ana@example.com");
    const current = await login("ana@example.com");
    const other = await login("ana@example.com");
    const next = "Outra frase senha longa 77";

    const r = await changePassword(userId, { current: PASSWORD, next, confirm: next }, sessionIdFromToken(current.token), META);
    expect(r).toEqual({ ok: true, revoked: 1 });
    expect(await validateSessionToken(current.token)).not.toBeNull();
    expect(await validateSessionToken(other.token)).toBeNull();
    expect((await loginUser({ email: "ana@example.com", password: PASSWORD }, META)).ok).toBe(false);
    expect((await loginUser({ email: "ana@example.com", password: next }, META)).ok).toBe(true);
  });
});

describe("verificação em duas etapas (TOTP)", () => {
  it("exige o segundo fator, recusa reutilizar o código e aceita cada código de recuperação uma única vez", async () => {
    const userId = await makeUser("ana@example.com");
    const { secret } = await beginTotpEnrollment(userId);
    const code = new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 }).generate();
    const enrolled = await confirmTotpEnrollment(userId, code, META);
    if (!enrolled.ok) throw new Error(enrolled.error);
    expect(enrolled.recoveryCodes).toHaveLength(8);

    // Segredo criptografado e códigos de recuperação guardados só como hash.
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.totpSecretEnc).toBeTruthy();
    expect(user.totpSecretEnc).not.toContain(secret);
    expect(user.totpRecoveryCodes.join(" ")).not.toContain(enrolled.recoveryCodes[0]);

    // Senha correta só abre uma sessão pendente, que ainda não dá acesso.
    const pending = await login("ana@example.com");
    expect(pending.twoFactorPending).toBe(true);
    expect((await validateSessionToken(pending.token))?.twoFactorPending).toBe(true);
    const sessionId = sessionIdFromToken(pending.token);

    // O código usado na ativação não pode ser reaproveitado (proteção contra replay).
    expect(await verifySecondFactor(sessionId, code, META)).toEqual({ ok: false, error: "Código inválido." });

    const recovery = enrolled.recoveryCodes[0]!;
    expect(await verifySecondFactor(sessionId, recovery.toUpperCase(), META)).toEqual({ ok: true });
    expect((await validateSessionToken(pending.token))?.twoFactorPending).toBe(false);

    const again = await login("ana@example.com");
    expect(await verifySecondFactor(sessionIdFromToken(again.token), recovery, META)).toMatchObject({ ok: false });
  });
});

describe("política de privacidade", () => {
  it("o aceite é feito pela própria pessoa, versionado e registrado uma única vez", async () => {
    const userId = await makeUser("ana@example.com");
    expect(await hasCurrentPrivacyConsent(userId)).toBe(false);

    await acceptPrivacyPolicy(userId, META);
    await acceptPrivacyPolicy(userId, META);
    expect(await hasCurrentPrivacyConsent(userId)).toBe(true);
    expect(await prisma.consent.count({ where: { userId, kind: "privacy_policy" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { userId, action: "consent.privacy_policy.accept" } })).toBe(1);
  });
});

describe("redefinição de acesso pelo administrador", () => {
  it("troca a senha, desativa o 2FA, encerra as sessões e avisa a pessoa", async () => {
    const userId = await makeUser("ana@example.com");
    const { secret } = await beginTotpEnrollment(userId);
    const code = new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 }).generate();
    expect((await confirmTotpEnrollment(userId, code, META)).ok).toBe(true);
    const pending = await login("ana@example.com");
    expect(pending.twoFactorPending).toBe(true);

    const next = "Nova frase de acesso 55";
    const r = await adminResetAccess({ email: " ANA@example.com", password: next, disableTwoFactor: true }, META);
    expect(r).toMatchObject({ ok: true, userId, twoFactorDisabled: true, revokedSessions: 1 });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ totpEnabledAt: null, totpSecretEnc: null, totpRecoveryCodes: [] });
    expect(await validateSessionToken(pending.token)).toBeNull();
    expect((await loginUser({ email: "ana@example.com", password: PASSWORD }, META)).ok).toBe(false);
    expect(await loginUser({ email: "ana@example.com", password: next }, META)).toMatchObject({ ok: true, twoFactorPending: false });

    const log = await prisma.auditLog.findFirstOrThrow({ where: { userId, action: "auth.admin_reset" } });
    expect(log.metadata).toMatchObject({ password: true, twoFactorDisabled: true });
    expect(JSON.stringify(log.metadata)).not.toContain(next);
    expect(await prisma.notification.count({ where: { userId, title: "Acesso redefinido pelo administrador" } })).toBe(1);
  });

  it("recusa conta inexistente, senha fraca e pedido sem nenhuma ação", async () => {
    await makeUser("ana@example.com");
    expect(await adminResetAccess({ email: "ninguem@example.com", password: "Outra frase longa 99" }, META)).toMatchObject({ ok: false });
    expect(await adminResetAccess({ email: "ana@example.com", password: "1234567890" }, META)).toMatchObject({ ok: false });
    expect(await adminResetAccess({ email: "ana@example.com" }, META)).toMatchObject({ ok: false });
    expect((await loginUser({ email: "ana@example.com", password: PASSWORD }, META)).ok).toBe(true);
  });
});
