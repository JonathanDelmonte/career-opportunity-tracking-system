import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { resetEnvCache } from "@/lib/env";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { MAX_INVITE_FAILS_PER_IP } from "@/modules/auth/rate-limit";
import { registerUser, registrationOpen } from "@/modules/auth/service";
import { META, PASSWORD, makeUser, resetDatabase } from "./helpers";

/**
 * Código de convite (INVITE_CODE): protege o cadastro de uma instalação com endereço público,
 * como a Vercel, inclusive a criação da primeira conta (a administradora).
 */

const CODE = "convite-de-teste-2026";
const OTHER_IP = { ...META, ipAddress: "203.0.113.77" };

function setEnv(values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else (process.env as Record<string, string>)[name] = value;
  }
  resetEnvCache();
}

const DEFAULTS = { INVITE_CODE: undefined, ALLOW_REGISTRATION: "false", NODE_ENV: "test" };

beforeEach(async () => {
  setEnv(DEFAULTS);
  await resetDatabase();
});
afterEach(() => setEnv(DEFAULTS));

function signup(email: string, extra: Record<string, unknown> = {}, meta = META) {
  return registerUser({ name: "Pessoa Teste", email, password: PASSWORD, acceptPrivacy: true, ...extra }, meta);
}

const inviteFailures = () => prisma.auditLog.count({ where: { action: "auth.register.invite_failed" } });

describe("cadastro com código de convite", () => {
  it("exige o código de todas as contas, inclusive da primeira, que vira administradora", async () => {
    setEnv({ INVITE_CODE: CODE });
    expect(await registrationOpen()).toEqual({ open: true, firstUser: true, inviteRequired: true });

    expect(await signup("ana@example.com")).toEqual({
      ok: false,
      error: "Informe o código de convite.",
      fieldErrors: { inviteCode: ["Informe o código de convite."] },
    });
    expect(await signup("ana@example.com", { inviteCode: "codigo-errado-123" })).toEqual({
      ok: false,
      error: "Código de convite inválido.",
      fieldErrors: { inviteCode: ["Código de convite inválido."] },
    });
    expect(await prisma.user.count()).toBe(0);
    // Só o código errado conta como tentativa; o campo vazio, não.
    const failure = await prisma.auditLog.findFirstOrThrow({ where: { action: "auth.register.invite_failed" } });
    expect(await inviteFailures()).toBe(1);
    expect(failure).toMatchObject({ userId: null, ipAddress: META.ipAddress });

    const first = await signup("ana@example.com", { inviteCode: `  ${CODE} ` });
    expect(first.ok).toBe(true);
    const ana = await prisma.user.findUniqueOrThrow({ where: { email: "ana@example.com" } });
    expect(ana.role).toBe("ADMIN");
    expect(await hasCurrentPrivacyConsent(ana.id)).toBe(true);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { userId: ana.id, action: "auth.register" } });
    expect(log.metadata).toMatchObject({ firstUser: true, invite: true });

    expect(await registrationOpen()).toEqual({ open: true, firstUser: false, inviteRequired: true });
    expect((await signup("bruno@example.com", { inviteCode: CODE })).ok).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: "bruno@example.com" } })).role).toBe("USER");
  });

  it("diferencia maiúsculas e minúsculas e confere a senha só depois do código", async () => {
    setEnv({ INVITE_CODE: CODE });
    expect(await signup("ana@example.com", { inviteCode: CODE.toUpperCase() })).toMatchObject({ ok: false, error: "Código de convite inválido." });

    const weak = await signup("ana@example.com", { inviteCode: CODE, password: "1234567890" });
    expect(weak).toMatchObject({ ok: false, error: "Senha fraca." });
    expect(await inviteFailures()).toBe(1);
    expect(await prisma.user.count()).toBe(0);
  });

  it("bloqueia o IP depois de tentativas demais com código errado, mesmo que o código certo venha depois", async () => {
    setEnv({ INVITE_CODE: CODE });
    for (let i = 0; i < MAX_INVITE_FAILS_PER_IP; i++) await signup("ana@example.com", { inviteCode: `codigo-errado-${i}` });

    const blocked = await signup("ana@example.com", { inviteCode: CODE });
    expect(blocked).toMatchObject({ ok: false });
    if (!blocked.ok) expect(blocked.error).toMatch(/Muitas tentativas/);
    expect(await prisma.user.count()).toBe(0);

    // Outro endereço continua podendo se cadastrar com o código certo.
    expect((await signup("ana@example.com", { inviteCode: CODE }, OTHER_IP)).ok).toBe(true);
  });
});

describe("cadastro sem código de convite", () => {
  it("em produção, a primeira conta não pode ser criada pela página sem INVITE_CODE", async () => {
    setEnv({ NODE_ENV: "production" });
    expect(await registrationOpen()).toEqual({ open: false, firstUser: true, inviteRequired: false });
    expect(await signup("ana@example.com")).toMatchObject({ ok: false });
    expect(await prisma.user.count()).toBe(0);
  });

  it("fora de produção, só a primeira conta; com ALLOW_REGISTRATION=true, qualquer pessoa", async () => {
    expect(await registrationOpen()).toEqual({ open: true, firstUser: true, inviteRequired: false });
    expect((await signup("ana@example.com")).ok).toBe(true);
    expect(await signup("bruno@example.com")).toMatchObject({ ok: false });

    setEnv({ ALLOW_REGISTRATION: "true", NODE_ENV: "production" });
    expect(await registrationOpen()).toEqual({ open: true, firstUser: false, inviteRequired: false });
    expect((await signup("bruno@example.com")).ok).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: "bruno@example.com" } })).role).toBe("USER");
  });

  it("a conta criada pela linha de comando não depende de convite", async () => {
    setEnv({ INVITE_CODE: CODE, NODE_ENV: "production" });
    await makeUser("ana@example.com");
    expect(await prisma.user.count()).toBe(1);
  });
});
