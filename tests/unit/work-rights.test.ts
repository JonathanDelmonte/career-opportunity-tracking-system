import { describe, expect, it } from "vitest";
import { deriveWorkRights, workRightIn } from "@/modules/eligibility/work-rights";
import { EU_MEMBERS } from "@/lib/countries";

describe("direitos de trabalho", () => {
  const brIt = deriveWorkRights([{ countryCode: "BR" }, { countryCode: "IT" }]);

  it("cidadania italiana cobre os 27 países da UE, o EEE e a Suíça", () => {
    for (const c of EU_MEMBERS) expect(workRightIn(brIt, c)?.status).toBe("FULL");
    for (const c of ["IS", "LI", "NO", "CH"]) expect(workRightIn(brIt, c)?.status).toBe("FULL");
    expect(workRightIn(brIt, "DE")?.basis).toBe("EU_FREE_MOVEMENT");
    expect(workRightIn(brIt, "IT")?.basis).toBe("CITIZENSHIP");
  });

  it("não cobre o Reino Unido e avisa explicitamente", () => {
    expect(workRightIn(brIt, "GB")).toBeUndefined();
    expect(brIt.notCovered.map((n) => n.countryCode)).toContain("GB");
  });

  it("cidadania brasileira dá acesso condicional via Acordo de Residência do Mercosul", () => {
    const r = workRightIn(brIt, "AR");
    expect(r?.status).toBe("CONDITIONAL");
    expect(r?.basis).toBe("MERCOSUR_RESIDENCE");
  });

  it("autorizações declaradas expiradas não contam", () => {
    const s = deriveWorkRights(
      [{ countryCode: "BR" }],
      [{ countryCode: "CA", basis: "WORK_VISA", validUntil: new Date("2020-01-01"), restrictions: null }],
    );
    expect(workRightIn(s, "CA")).toBeUndefined();
    expect(s.rights.find((r) => r.countryCode === "CA")?.status).toBe("EXPIRED");
  });

  it("apenas brasileiro: sem direitos europeus", () => {
    const s = deriveWorkRights([{ countryCode: "BR" }]);
    expect(workRightIn(s, "FR")).toBeUndefined();
    expect(s.euCitizen).toBe(false);
  });
});
