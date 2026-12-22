import { describe, expect, it } from "vitest";
import { PRIVACY_POLICY_VERSION, privacyPolicyChanges } from "@/modules/auth/consent";

describe("o que mudou na política de privacidade", () => {
  it("não lista nada para quem já aceitou a versão vigente", () => {
    expect(privacyPolicyChanges([PRIVACY_POLICY_VERSION])).toEqual([]);
    expect(privacyPolicyChanges(["2026-12-21", PRIVACY_POLICY_VERSION])).toEqual([]);
  });

  it("lista só o que entrou depois da versão mais nova que a pessoa aceitou", () => {
    const since22 = privacyPolicyChanges(["2026-12-22"]);
    const since21 = privacyPolicyChanges(["2026-12-21"]);
    expect(since22.some((c) => c.includes("extensão do navegador"))).toBe(true);
    expect(since22.some((c) => c.includes("leitura de currículo com IA"))).toBe(false);
    expect(since21.some((c) => c.includes("leitura de currículo com IA"))).toBe(true);
    expect(since21.length).toBeGreaterThan(since22.length);
    // A ordem dos aceites não importa.
    expect(privacyPolicyChanges(["2026-12-21", "2026-12-22"])).toEqual(since22);
    expect(privacyPolicyChanges(["2026-12-22", "2026-12-21"])).toEqual(since22);
  });

  it("lista tudo para quem aceitou uma versão anterior ao histórico", () => {
    const all = privacyPolicyChanges(["2026-12-20"]);
    expect(all.length).toBeGreaterThan(privacyPolicyChanges(["2026-12-21"]).length);
    expect(privacyPolicyChanges([])).toEqual(all);
    expect(new Set(all).size).toBe(all.length);
  });
});
