import { describe, expect, it } from "vitest";
import { evaluateEligibility, priorityCategoriesForAge, type EligibilityInput } from "@/modules/eligibility/minors";

const br = (age: number | null, extra: Partial<EligibilityInput> = {}): EligibilityInput => ({
  age,
  countryCode: "BR",
  enrolled: true,
  ...extra,
});

describe("elegibilidade — Brasil", () => {
  it("sem data de nascimento → desconhecido", () => {
    expect(evaluateEligibility("EMPLOYMENT", br(null)).status).toBe("UNKNOWN");
  });

  it("aprendiz: 14 a 24 anos", () => {
    expect(evaluateEligibility("APPRENTICESHIP", br(13)).status).toBe("INELIGIBLE");
    expect(evaluateEligibility("APPRENTICESHIP", br(14)).status).toBe("CONDITIONAL");
    expect(evaluateEligibility("APPRENTICESHIP", br(24)).status).toBe("CONDITIONAL");
    expect(evaluateEligibility("APPRENTICESHIP", br(25)).status).toBe("INELIGIBLE");
  });

  it("aprendiz menor exige escola enquanto não concluir o ensino médio", () => {
    const r = evaluateEligibility("APPRENTICESHIP", br(16, { completedHighSchool: false }));
    expect(r.conditions.join(" ")).toMatch(/frequência escolar/);
    expect(r.needsGuardian).toBe(true);
  });

  it("estágio: mínimo de 16 anos e matrícula obrigatória", () => {
    expect(evaluateEligibility("INTERNSHIP", br(15)).status).toBe("INELIGIBLE");
    const r16 = evaluateEligibility("INTERNSHIP", br(16));
    expect(r16.status).toBe("CONDITIONAL");
    expect(r16.conditions.join(" ")).toMatch(/6 horas diárias e 30 semanais/);
    expect(r16.restrictions.join(" ")).toMatch(/noturno/);
    expect(evaluateEligibility("INTERNSHIP", br(20, { enrolled: false })).status).toBe("INELIGIBLE");
  });

  it("estágio na EJA/educação especial usa jornada reduzida", () => {
    const r = evaluateEligibility("INTERNSHIP", br(17, { reducedInternshipHours: true }));
    expect(r.conditions.join(" ")).toMatch(/4 horas diárias e 20 semanais/);
  });

  it("emprego comum: proibido antes dos 16, condicional até 18", () => {
    expect(evaluateEligibility("EMPLOYMENT", br(15)).status).toBe("INELIGIBLE");
    expect(evaluateEligibility("EMPLOYMENT", br(16)).status).toBe("CONDITIONAL");
    expect(evaluateEligibility("EMPLOYMENT", br(18)).status).toBe("ELIGIBLE");
  });

  it("PJ/MEI exige maioridade ou emancipação", () => {
    expect(evaluateEligibility("FREELANCE_PJ", br(17)).status).toBe("INELIGIBLE");
    expect(evaluateEligibility("FREELANCE_PJ", br(17, { emancipated: true })).status).toBe("ELIGIBLE");
  });

  it("cursos e competições são elegíveis e sinalizam autorização do responsável para menores", () => {
    const r = evaluateEligibility("COURSE_WORKSHOP", br(16));
    expect(r.status).toBe("ELIGIBLE");
    expect(r.needsGuardian).toBe(true);
  });

  it("toda decisão restritiva cita base legal", () => {
    for (const age of [13, 15, 16, 17]) {
      for (const cat of ["APPRENTICESHIP", "INTERNSHIP", "EMPLOYMENT"] as const) {
        const r = evaluateEligibility(cat, br(age));
        if (r.status !== "ELIGIBLE") expect(r.legalBasis.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("elegibilidade — fora do Brasil", () => {
  it("UE: menores de 15 não trabalham; 15–17 condicional à lei nacional", () => {
    expect(evaluateEligibility("EMPLOYMENT", { age: 14, countryCode: "IT", enrolled: true }).status).toBe("INELIGIBLE");
    const r = evaluateEligibility("EMPLOYMENT", { age: 16, countryCode: "DE", enrolled: true });
    expect(r.status).toBe("CONDITIONAL");
    expect(r.conditions.join(" ")).toMatch(/Alemanha/);
  });

  it("país sem regras cadastradas → desconhecido para menores (nunca 'elegível' por padrão)", () => {
    expect(evaluateEligibility("EMPLOYMENT", { age: 16, countryCode: "JP", enrolled: true }).status).toBe("UNKNOWN");
    expect(evaluateEligibility("EMPLOYMENT", { age: 30, countryCode: "JP", enrolled: true }).status).toBe("ELIGIBLE");
  });
});

describe("priorização para menores", () => {
  it("16 anos prioriza aprendizagem e estágio", () => {
    expect(priorityCategoriesForAge(16).slice(0, 2)).toEqual(["APPRENTICESHIP", "INTERNSHIP"]);
    expect(priorityCategoriesForAge(30)).toEqual([]);
  });
});
