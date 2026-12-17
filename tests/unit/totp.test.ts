import { describe, expect, it } from "vitest";
import { Secret, TOTP } from "otpauth";
import { consumeRecoveryCode, generateRecoveryCodes, isLegacyRecoveryHash, newTotpSecret, verifyTotp } from "@/modules/auth/totp";

describe("códigos de recuperação", () => {
  it("gera 8 códigos distintos no formato xxxx-xxxx-xxxx-xxxx, sem caracteres ambíguos", () => {
    const { codes, hashes } = generateRecoveryCodes();
    expect(codes).toHaveLength(8);
    expect(new Set(codes).size).toBe(8);
    for (const c of codes) expect(c).toMatch(/^[a-hj-km-np-z2-9]{4}(-[a-hj-km-np-z2-9]{4}){3}$/);
    expect(hashes.join(" ")).not.toContain(codes[0]!.replaceAll("-", ""));
  });

  it("cada código vale uma única vez, ignorando maiúsculas, espaços e hífen", () => {
    const { codes, hashes } = generateRecoveryCodes();
    const code = codes[2]!;
    const remaining = consumeRecoveryCode(hashes, ` ${code.toUpperCase().replace("-", " ")} `);
    expect(remaining).toHaveLength(7);
    expect(consumeRecoveryCode(remaining!, code)).toBeNull();
    expect(consumeRecoveryCode(hashes, "aaaaa-aaaaa")).toBeNull();
  });
});

describe("TOTP", () => {
  const secret = newTotpSecret();
  const totp = new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 });

  it("aceita o código atual e o da janela vizinha, e recusa os demais", () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 10);
    expect(verifyTotp(secret, totp.generate({ timestamp: now }), null, now).ok).toBe(true);
    expect(verifyTotp(secret, totp.generate({ timestamp: now - 30_000 }), null, now).ok).toBe(true);
    expect(verifyTotp(secret, totp.generate({ timestamp: now - 120_000 }), null, now).ok).toBe(false);
    expect(verifyTotp(secret, "12a456", null, now).ok).toBe(false);
  });

  it("recusa reutilizar um passo já usado (replay)", () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 10);
    const first = verifyTotp(secret, totp.generate({ timestamp: now }), null, now);
    if (!first.ok) throw new Error("código deveria valer");
    expect(verifyTotp(secret, totp.generate({ timestamp: now }), first.step, now).ok).toBe(false);
    expect(verifyTotp(secret, totp.generate({ timestamp: now + 30_000 }), first.step, now + 30_000).ok).toBe(true);
  });
});

describe("rotação da MASTER_KEY", () => {
  async function withKeys(current: string, previous: string | undefined, fn: () => void) {
    const { resetEnvCache } = await import("@/lib/env");
    const { resetKeyCache } = await import("@/lib/crypto");
    const original = process.env.MASTER_KEY!;
    process.env.MASTER_KEY = current;
    if (previous) process.env.MASTER_KEY_PREVIOUS = previous;
    else delete process.env.MASTER_KEY_PREVIOUS;
    resetEnvCache();
    resetKeyCache();
    try {
      fn();
    } finally {
      process.env.MASTER_KEY = original;
      delete process.env.MASTER_KEY_PREVIOUS;
      resetEnvCache();
      resetKeyCache();
    }
  }
  const NEW_KEY = Buffer.alloc(32, 7).toString("base64");

  it("os códigos atuais não dependem da chave mestra", async () => {
    const { codes, hashes } = generateRecoveryCodes();
    await withKeys(NEW_KEY, undefined, () => {
      expect(consumeRecoveryCode(hashes, codes[0]!)).toHaveLength(7);
    });
  });

  it("códigos no formato antigo (HMAC) valem durante a rotação e deixam de valer sem a chave anterior", async () => {
    const { hmac } = await import("@/lib/crypto");
    const original = process.env.MASTER_KEY!;
    const legacyCode = "abcde-fghjk";
    const legacy = [hmac("recovery:abcdefghjk")];
    expect(isLegacyRecoveryHash(legacy[0]!)).toBe(true);
    expect(consumeRecoveryCode(legacy, legacyCode)).toEqual([]);
    await withKeys(NEW_KEY, original, () => {
      expect(consumeRecoveryCode(legacy, legacyCode)).toEqual([]);
    });
    await withKeys(NEW_KEY, undefined, () => {
      expect(consumeRecoveryCode(legacy, legacyCode)).toBeNull();
    });
  });
});
