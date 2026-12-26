import { describe, expect, it } from "vitest";
import { hideOwnData } from "@/modules/ai/privacy";
import { lacksAdText, withAdText } from "@/modules/opportunities/ad-text";

const POSTING = { title: "Backend Developer", description: "Berlin", language: null as string | null, requiredLanguages: ["fr:PREFERRED"], restrictions: ["DRIVING"], visaSponsorship: null as boolean | null };
const PASTED = `About the role
We are looking for a backend developer to join our team in Berlin and work with Node.js and PostgreSQL.
Fluent German is required. You must be at least 18, and we are not able to sponsor visas.`;

describe("texto da vaga colado pela pessoa", () => {
  it("troca a descrição e acrescenta os idiomas, as exigências e o visto, sem perder o que a fonte já dizia", () => {
    expect(withAdText(POSTING, null)).toBe(POSTING);
    const full = withAdText(POSTING, PASTED);
    expect(full).toMatchObject({ title: "Backend Developer", description: PASTED, language: "en", visaSponsorship: false });
    expect(full.requiredLanguages).toEqual(["fr:PREFERRED", "de:FLUENT"]);
    expect(full.restrictions).toEqual(["DRIVING", "ADULT_ONLY"]);
    // O que a fonte informa num campo próprio vale mais do que o texto.
    expect(withAdText({ ...POSTING, visaSponsorship: true }, PASTED).visaSponsorship).toBe(true);
  });

  it("pede o texto quando a fonte só manda o título ou um resumo", () => {
    expect(lacksAdText({ source: "remotive", description: "Texto completo da vaga" })).toBe(false);
    expect(lacksAdText({ source: "link", description: null })).toBe(true);
    for (const source of ["email", "un", "adzuna", "jooble"]) expect(lacksAdText({ source, description: "Só o começo…" })).toBe(true);
  });

  it("sai o que é da pessoa; ficam o contato da empresa e a idade mínima", () => {
    const own = { fullName: "Ana Beatriz de Souza", contactEmail: "ana@example.com", phone: "(31) 99999-0000", birthDate: new Date("2009-05-04T00:00:00Z"), urls: ["https://www.linkedin.com/in/ana-exemplo"] };
    const page = "Ana Souza\nlinkedin.com/in/ana-exemplo\nVaga de estágio a partir de 16 anos. Fale com vagas@empresa.example ou (11) 3333-4444.\nEnviar como ANA@example.com, login@example.com, +55 31 99999-0000";
    expect(hideOwnData(page, own, ["login@example.com"])).toBe("[nome]\n[link]\nVaga de estágio a partir de 16 anos. Fale com vagas@empresa.example ou (11) 3333-4444.\nEnviar como [e-mail], [e-mail], [telefone]");
    expect(hideOwnData("Fale com a Ana, (11) 3333-4444", {})).toBe("Fale com a Ana, (11) 3333-4444");
    // Um apelido que também é palavra comum.
    expect(hideOwnData("Olá, Clara! CLARA SOUZA\nBuscamos alguém com comunicação clara.", { fullName: "Clara Souza", preferredName: "clara" })).toBe("Olá, [nome]! [nome]\nBuscamos alguém com comunicação clara.");
  });
});
