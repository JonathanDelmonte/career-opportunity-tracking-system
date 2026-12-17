import { describe, expect, it, beforeEach } from "vitest";
import {
  DecryptionError,
  decryptBuffer,
  decryptField,
  encryptBuffer,
  encryptField,
  hmac,
  resetKeyCache,
} from "@/lib/crypto";
import { resetEnvCache } from "@/lib/env";

describe("criptografia de campos", () => {
  beforeEach(() => {
    resetEnvCache();
    resetKeyCache();
  });

  it("cifra e decifra com o mesmo contexto", () => {
    const c = encryptField("+55 32 99999-0000", "PersonalInformation.phone:p1");
    expect(c.startsWith("v1.")).toBe(true);
    expect(c).not.toContain("99999");
    expect(decryptField(c, "PersonalInformation.phone:p1")).toBe("+55 32 99999-0000");
  });

  it("gera IVs distintos a cada cifragem", () => {
    expect(encryptField("x", "ctx")).not.toBe(encryptField("x", "ctx"));
  });

  it("rejeita contexto diferente (impede trocar cifras entre registros)", () => {
    const c = encryptField("segredo", "PersonalInformation.phone:p1");
    expect(() => decryptField(c, "PersonalInformation.phone:p2")).toThrow(DecryptionError);
  });

  it("detecta adulteração", () => {
    const c = encryptField("segredo", "ctx");
    const parts = c.split(".");
    parts[4] = Buffer.from("adulterado").toString("base64url");
    expect(() => decryptField(parts.join("."), "ctx")).toThrow(DecryptionError);
  });

  it("aceita a chave anterior durante rotação", () => {
    const old = encryptField("dado antigo", "ctx");
    const oldKey = process.env.MASTER_KEY!;
    process.env.MASTER_KEY = Buffer.alloc(32, 7).toString("base64");
    process.env.MASTER_KEY_PREVIOUS = oldKey;
    resetEnvCache();
    resetKeyCache();
    expect(decryptField(old, "ctx")).toBe("dado antigo");
    process.env.MASTER_KEY = oldKey;
    delete process.env.MASTER_KEY_PREVIOUS;
  });

  it("cifra arquivos", () => {
    const data = Buffer.from("%PDF-1.7 conteúdo");
    const blob = encryptBuffer(data, "doc:k1");
    expect(blob.includes(data)).toBe(false);
    expect(decryptBuffer(blob, "doc:k1").equals(data)).toBe(true);
    expect(() => decryptBuffer(blob, "doc:k2")).toThrow(DecryptionError);
  });

  it("HMAC é determinístico", () => {
    expect(hmac("a@b.com")).toBe(hmac("a@b.com"));
    expect(hmac("a@b.com")).not.toBe(hmac("c@b.com"));
  });
});
