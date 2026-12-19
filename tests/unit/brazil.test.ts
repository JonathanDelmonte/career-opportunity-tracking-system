import { describe, expect, it } from "vitest";
import { BRAZIL_STATES, canonicalState, findBrazilState } from "@/lib/brazil";

describe("estados brasileiros", () => {
  it("tem as 27 unidades da federação, sem repetição", () => {
    expect(BRAZIL_STATES).toHaveLength(27);
    expect(new Set(BRAZIL_STATES.map((s) => s.code)).size).toBe(27);
  });

  it("reconhece sigla e nome, com ou sem acentos", () => {
    for (const v of ["MG", "mg", "Minas Gerais", "minas gerais ", " MINAS GERAIS"]) expect(findBrazilState(v)?.code, v).toBe("MG");
    expect(findBrazilState("sao paulo")?.code).toBe("SP");
    expect(findBrazilState("Lombardia")).toBeUndefined();
    expect(findBrazilState("")).toBeUndefined();
  });

  it("preserva textos de outros países", () => {
    expect(canonicalState("mg")).toBe("Minas Gerais");
    expect(canonicalState(" Lombardia ")).toBe("Lombardia");
    expect(canonicalState(null)).toBe("");
  });
});
