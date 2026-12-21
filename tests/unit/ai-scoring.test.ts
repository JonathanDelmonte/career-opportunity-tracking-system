import { describe, expect, it } from "vitest";
import { checkedNote, languageCode, normalizeAlias, scoreAnalysis } from "@/modules/ai/analysis/scoring";
import { FIDELITY, REFS, SKILLS, extraction, posting, requirement, scoringProfile } from "./fixtures/ai-profile";

const score = (reqs: Parameters<typeof extraction>[0], over: Parameters<typeof extraction>[1] = {}, post = posting()) =>
  scoreAnalysis(extraction(reqs, over), scoringProfile(), post);
const one = (r: Parameters<typeof requirement>[0]) => score([requirement(r)]).requirements[0]!;

describe("requisitos conferidos pelo código", () => {
  it("código de evidência que não existe no perfil é descartado", () => {
    const r = one({ text: "React", terms: ["React"], evidence: ["S1", "[s99]"], assessment: "met" });
    expect(r.status).toBe("met");
    expect(r.evidence.map((e) => e.alias)).toEqual(["S1"]);
    expect(r.adjustments).toContain("Evidência citada que não existe no perfil foi descartada.");
  });

  it("“atende” sem evidência vira “não atende”", () => {
    const r = one({ text: "Experiência com Kubernetes", terms: ["Kubernetes"], evidence: [], assessment: "met" });
    expect(r.status).toBe("missing");
    expect(r.evidence).toEqual([]);
  });

  it("evidência que não cita a tecnologia pedida é descartada", () => {
    const angular = one({ text: "Angular", terms: ["Angular"], evidence: ["E1"], assessment: "met" });
    expect(angular.status).toBe("missing");
    expect(angular.adjustments.join(" ")).toMatch(/não cita Angular/);

    // A IA apontou a experiência errada; o projeto que usa Node.js entra no lugar.
    const node = one({ text: "Node.js", terms: ["Node.js"], evidence: ["E2"], assessment: "met" });
    expect(node.status).toBe("met");
    expect(node.evidence.map((e) => e.alias)).toEqual(["P1"]);
  });

  it("competência em desenvolvimento nunca conta como domínio", () => {
    const python = one({ text: "Python", terms: ["Python"], evidence: ["S3"], assessment: "met" });
    expect(python.status).not.toBe("met");
    expect(python.adjustments.join(" ")).toMatch(/Python está em desenvolvimento/);

    const docker = one({ text: "Docker", terms: ["Docker"], evidence: ["S5"], assessment: "met" });
    expect(docker.status).not.toBe("met");
  });

  it("uma tecnologia pedida que o perfil não tem deixa o requisito em parte", () => {
    const r = one({ text: "React e Kubernetes", terms: ["React", "Kubernetes"], evidence: ["S1"], assessment: "met" });
    expect(r.status).toBe("partial");
    expect(r.adjustments.join(" ")).toMatch(/Kubernetes não aparece no perfil/);
  });

  it("“em estudo” diz qual tecnologia do requisito não aparece no perfil", () => {
    // Rust está em desenvolvimento e não aparece em nenhum item; Kubernetes não aparece em lugar nenhum.
    const skills = [...SKILLS, { id: "s6", name: "Rust", status: "LEARNING" as const }];
    const profile = scoringProfile({
      skills,
      refs: new Map([...REFS, ["S6", { alias: "S6", kind: "skill" as const, id: "s6", label: "Rust" }]]),
      fidelity: { ...FIDELITY, text: `${FIDELITY.text}\nRust`, skills: skills.map((s) => ({ name: s.name, status: s.status })) },
    });
    const req = requirement({ text: "Rust e Kubernetes", terms: ["Rust", "Kubernetes"], evidence: ["S6"], assessment: "met", note: "Rust e Kubernetes no dia a dia." });
    const r = scoreAnalysis(extraction([req]), profile, posting()).requirements[0]!;
    expect(r.status).toBe("learning");
    expect(r.note).toBe("");
    expect(r.adjustments.join(" ")).toMatch(/Kubernetes não aparece no perfil/);
    expect(r.adjustments.join(" ")).not.toMatch(/Rust não aparece/);
  });

  it("com alternativas, basta uma tecnologia sustentada", () => {
    expect(one({ text: "React ou Vue", terms: ["React", "Vue"], evidence: ["S1"], assessment: "met" }).status).toBe("met");
    expect(one({ text: "React/Angular", terms: ["React", "Angular"], evidence: ["S1"], assessment: "met" }).status).toBe("met");
    // "CI/CD" é um termo só, não uma alternativa.
    expect(one({ text: "React e CI/CD", terms: ["React", "CI/CD"], evidence: ["S1"], assessment: "met" }).status).toBe("partial");
  });

  it("o que a IA marcou como faltando, mas o perfil tem, conta em parte", () => {
    const r = one({ text: "TypeScript", terms: ["TypeScript"], evidence: [], assessment: "missing" });
    expect(r.status).toBe("partial");
    expect(r.evidence.map((e) => e.alias)).toEqual(["S2", "E1"]);
  });

  it("idioma é calculado pelo nível do perfil, não pela IA", () => {
    const res = score(
      [requirement({ text: "Inglês fluente", kind: "language", terms: ["en"], evidence: [], assessment: "met" })],
      { languages: [{ code: "en", level: "fluent", required: true }] },
      posting({ language: "en" }),
    );
    const r = res.requirements[0]!;
    // Perfil B1, vaga pede fluente (C1): dois níveis abaixo.
    expect(r.status).toBe("partial");
    expect(r.evidence.map((e) => e.alias)).toEqual(["L1"]);
    const languages = res.criteria.find((c) => c.key === "languages")!;
    expect(languages.credit).toBe(0.3);
    expect(languages.detail).toMatch(/cidadania não conta como domínio/);
  });

  it("formação em andamento atende num estágio", () => {
    const res = score([requirement({ text: "Cursando Computação", kind: "education", evidence: ["F1"], assessment: "met" })], {
      education: { level: "bachelor", area: "Computação", required: true },
    });
    expect(res.requirements[0]!.status).toBe("met");
    expect(res.criteria.find((c) => c.key === "education")!.credit).toBe(1);
  });

  it("nota de requisito que cita o que não está em lugar nenhum é apagada", () => {
    const jobText = "Requisitos: Kubernetes.";
    expect(checkedNote("A vaga pede Kubernetes, que o perfil não mostra.", FIDELITY, jobText)).toBe("A vaga pede Kubernetes, que o perfil não mostra.");
    expect(checkedNote("A pessoa usou Terraform no estágio.", FIDELITY, jobText)).toBe("");
  });
});

describe("nota ponderada e explicada", () => {
  const solid = [
    requirement({ text: "React", terms: ["React"], evidence: ["S1", "E1"] }),
    requirement({ text: "TypeScript", terms: ["TypeScript"], evidence: ["S2"] }),
    requirement({ text: "Comunicação", terms: ["Comunicação"], evidence: ["S4"], importance: "preferred" }),
  ];

  it("os pesos dos critérios com dados somam 100 e explicam a nota", () => {
    const res = score(solid);
    const used = res.criteria.filter((c) => c.credit !== null);
    expect(used.reduce((n, c) => n + c.effectiveWeight, 0)).toBeCloseTo(100, 0);
    expect(res.criteria.filter((c) => c.credit === null).every((c) => c.effectiveWeight === 0 && c.points === 0)).toBe(true);
    expect(Math.abs(used.reduce((n, c) => n + c.points, 0) - res.score)).toBeLessThanOrEqual(1);
    expect(res.reasons.for.join(" ")).toMatch(/Atende 2 de 2 requisitos obrigatórios/);
  });

  it("formação e idiomas pedidos contam nos critérios próprios, e o detalhe diz isso", () => {
    const degree = requirement({ text: "Graduação em Computação", kind: "education", evidence: ["F1"] });
    const res = score([...solid, degree]);
    const required = res.criteria.find((c) => c.key === "required")!;
    expect(required.detail).toBe("2 de 2 atendidos. Formação e idiomas contam nos critérios próprios.");
    const onlyDegree = score([degree]).criteria.find((c) => c.key === "required")!;
    expect(onlyDegree.credit).toBeNull();
    expect(onlyDegree.detail).toBe("Só formação ou idiomas, que contam nos critérios próprios.");
  });

  it("perfil que atende bem uma vaga de estágio recebe nota alta", () => {
    const res = score(solid);
    expect(res.score).toBeGreaterThanOrEqual(75);
    expect(res.recommendation).toBe("STRONG");
    expect(res.lowData).toBe(false);
  });

  it("impedimento de elegibilidade nunca é recomendado, mesmo com nota alta", () => {
    const res = score(solid, {}, posting({ eligibilityStatus: "INELIGIBLE", eligibilitySummary: "Idade mínima de 18 anos" }));
    expect(res.recommendation).toBe("NOT_RECOMMENDED");
    expect(res.reasons.against[0]).toMatch(/Idade mínima de 18 anos/);
  });

  it("anúncio com poucos requisitos não recebe recomendação forte", () => {
    const res = score([requirement({ text: "React", terms: ["React"], evidence: ["S1"] })]);
    expect(res.lowData).toBe(true);
    expect(["PARTIAL", "WEAK"]).toContain(res.recommendation);
    expect(res.reasons.against.join(" ")).toMatch(/poucos requisitos claros/);
  });

  it("experiência pedida acima do que o perfil tem pesa contra", () => {
    const res = score(solid, { seniority: "senior", minYearsExperience: 5 });
    const exp = res.criteria.find((c) => c.key === "experience")!;
    expect(exp.credit).toBe(0.3);
    expect(res.reasons.against.join(" ")).toMatch(/5 anos de experiência; o perfil soma 1 ano e 6 meses/);
  });

  it("preferências: modalidade e país", () => {
    const res = score(solid, {}, posting({ workMode: "ONSITE", countryCodes: ["PT"] }));
    const pref = res.criteria.find((c) => c.key === "preferences")!;
    // Modalidade fora (0), contrato aceito (1), país sem mudança (0).
    expect(pref.credit).toBe(0.33);
    expect(res.reasons.against).toEqual(expect.arrayContaining(["Modalidade presencial, fora das suas preferências", "Fora do seu país, e você não marcou mudança para lá"]));
  });
});

describe("auxiliares", () => {
  it("normaliza códigos e idiomas", () => {
    expect(normalizeAlias(" [e1] ")).toBe("E1");
    expect(languageCode("EN")).toBe("en");
    expect(languageCode("pt-BR")).toBe("pt");
    expect(languageCode("Inglês")).toBe("en");
    expect(languageCode("klingon")).toBeNull();
  });
});
