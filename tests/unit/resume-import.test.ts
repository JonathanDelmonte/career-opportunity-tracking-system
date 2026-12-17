import { describe, expect, it } from "vitest";
import { findPeriod, parseDateToken } from "@/modules/resumes/import/dates";
import { headingKey, parseResumeText, toLines } from "@/modules/resumes/import/parse";

describe("datas de currículos", () => {
  it("reconhece formatos comuns em vários idiomas", () => {
    expect(parseDateToken("03/2022")).toEqual({ year: 2022, month: 3 });
    expect(parseDateToken("março de 2022")).toEqual({ year: 2022, month: 3 });
    expect(parseDateToken("Mar. 2022")).toEqual({ year: 2022, month: 3 });
    expect(parseDateToken("März 2021")).toEqual({ year: 2021, month: 3 });
    expect(parseDateToken("févr. 2020")).toEqual({ year: 2020, month: 2 });
    expect(parseDateToken("2022-11")).toEqual({ year: 2022, month: 11 });
    expect(parseDateToken("2019")).toEqual({ year: 2019, month: null });
  });

  it("reconhece intervalos, período atual e previsão", () => {
    const a = findPeriod("Desenvolvedor Front-end  Jan 2022 – atual");
    expect(a?.start).toEqual({ year: 2022, month: 1 });
    expect(a?.current).toBe(true);
    const b = findPeriod("Ensino Médio Feb 2025 – Dec 2027 (expected)");
    expect(b?.end).toEqual({ year: 2027, month: 12 });
    expect(b?.expected).toBe(true);
    const c = findPeriod("2019 - 2021");
    expect(c?.start).toEqual({ year: 2019, month: null });
    expect(c?.end).toEqual({ year: 2021, month: null });
    const d = findPeriod("Estagiário desde março de 2024");
    expect(d?.current).toBe(true);
    expect(d?.start).toEqual({ year: 2024, month: 3 });
  });

  it("não confunde palavras com meses", () => {
    expect(findPeriod("Dataset público com 2023 registros")?.start?.month ?? null).toBeNull();
  });
});

describe("títulos de seção", () => {
  it("aceita variações, dois-pontos e letras espaçadas", () => {
    expect(headingKey({ text: "EXPERIÊNCIA PROFISSIONAL", bullet: false })).toBe("experience");
    expect(headingKey({ text: "Formação Acadêmica:", bullet: false })).toBe("education");
    expect(headingKey({ text: "F O R M AÇÃO", bullet: false })).toBe("education");
    expect(headingKey({ text: "RESU MO", bullet: false })).toBe("summary");
    expect(headingKey({ text: "Berufserfahrung", bullet: false })).toBe("experience");
    expect(headingKey({ text: "Trabalhei com vendas por dois anos", bullet: false })).toBeNull();
  });

  it("separa marcadores do texto", () => {
    const lines = toLines("• Atendimento ao cliente\n- Organização de estoque\nTexto normal");
    expect(lines.map((l) => l.bullet)).toEqual([true, true, false]);
    expect(lines[0]!.text).toBe("Atendimento ao cliente");
  });
});

const CV_PT = `MARIA DA SILVA SOUZA
Estudante de Análise e Desenvolvimento de Sistemas
Belo Horizonte - MG | (31) 98888-7777 | maria.souza@email.com | linkedin.com/in/mariasouza | github.com/mariasouza

OBJETIVO
Busco estágio em desenvolvimento de software, com interesse em aprender e contribuir com projetos web.

FORMAÇÃO ACADÊMICA
Tecnólogo em Análise e Desenvolvimento de Sistemas
Instituto Federal do Sudeste de MG
02/2024 – 12/2026 (previsão)
Ensino Médio – Escola Estadual Exemplo
2020 – 2022

EXPERIÊNCIA PROFISSIONAL
Jovem Aprendiz – Supermercado Bom Preço
03/2022 – 02/2023
• Atendimento ao cliente e organização de estoque
• Apoio no controle de validade dos produtos
Monitora de Informática
Escola Estadual Exemplo
Mar 2021 - Dez 2021
Auxílio aos alunos nas aulas de informática básica.

PROJETOS
Sistema de Biblioteca
Aplicação web para controle de empréstimos.
• Desenvolvida em JavaScript e PHP
github.com/mariasouza/biblioteca

CURSOS COMPLEMENTARES
Lógica de Programação – Fundação Bradesco (40h) – 2023
Excel Básico – SENAI – 2022

HABILIDADES
Linguagens: JavaScript, PHP, HTML e CSS
Ferramentas: Git, Excel, Figma
Em desenvolvimento: React; Node.js
Comunicação, Trabalho em equipe

IDIOMAS
Inglês – intermediário
Espanhol – básico
Italiano (A2)

HOBBIES
Xadrez e leitura`;

describe("leitura de currículo em português", () => {
  const r = parseResumeText(CV_PT);

  it("extrai dados pessoais sem inventar", () => {
    expect(r.personal.fullName).toBe("Maria da Silva Souza");
    expect(r.personal.contactEmail).toBe("maria.souza@email.com");
    expect(r.personal.phone).toBe("(31) 98888-7777");
    expect(r.personal.linkedinUrl).toContain("linkedin.com/in/mariasouza");
    expect(r.personal.githubUrl).toContain("github.com/mariasouza");
    expect(r.personal.city).toBe("Belo Horizonte");
    expect(r.personal.state).toBe("MG");
    expect(r.personal.headline).toBe("Estudante de Análise e Desenvolvimento de Sistemas");
    expect(r.personal.summary).toContain("Busco estágio");
    expect(r.detectedLanguage).toBe("pt");
  });

  it("separa formações com nível, status e previsão", () => {
    expect(r.education).toHaveLength(2);
    const [tec, medio] = r.education;
    expect(tec!.level).toBe("TECNOLOGO");
    expect(tec!.institution).toBe("Instituto Federal do Sudeste de MG");
    expect(tec!.status).toBe("IN_PROGRESS");
    expect(tec!.endDate).toBe("2026-12");
    expect(medio!.level).toBe("MEDIO");
    expect(medio!.institution).toBe("Escola Estadual Exemplo");
    expect(medio!.approximateDates).toBe(true);
  });

  it("separa experiências com tipo, datas e marcadores", () => {
    expect(r.experiences).toHaveLength(2);
    const [aprendiz, monitora] = r.experiences;
    expect(aprendiz!.type).toBe("APPRENTICESHIP");
    expect(aprendiz!.title).toBe("Jovem Aprendiz");
    expect(aprendiz!.organization).toBe("Supermercado Bom Preço");
    expect(aprendiz!.startDate).toBe("2022-03");
    expect(aprendiz!.endDate).toBe("2023-02");
    expect(aprendiz!.highlights).toHaveLength(2);
    expect(monitora!.type).toBe("EXTRACURRICULAR");
    expect(monitora!.organization).toBe("Escola Estadual Exemplo");
    expect(monitora!.startDate).toBe("2021-03");
    expect(monitora!.description).toContain("Auxílio aos alunos");
  });

  it("lê projetos, cursos, competências e idiomas", () => {
    expect(r.projects[0]!.name).toBe("Sistema de Biblioteca");
    expect(r.projects[0]!.repositoryUrl).toContain("github.com/mariasouza/biblioteca");
    expect(r.certifications).toHaveLength(2);
    expect(r.certifications[0]).toMatchObject({ kind: "COURSE", name: "Lógica de Programação", issuer: "Fundação Bradesco", workloadHours: 40 });
    expect(r.certifications[1]).toMatchObject({ name: "Excel Básico", issuer: "SENAI" });
    const names = r.skills.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["JavaScript", "PHP", "Git", "React", "Node.js", "Comunicação"]));
    expect(r.skills.find((s) => s.name === "React")!.status).toBe("LEARNING");
    expect(r.skills.find((s) => s.name === "Git")!.category).toBe("TOOL");
    expect(r.skills.find((s) => s.name === "Comunicação")!.category).toBe("SOFT");
    expect(r.skills.every((s) => s.status !== ("PROVEN" as never))).toBe(true);
    expect(r.languages).toEqual([
      expect.objectContaining({ language: "en", level: "B1", levelSource: "estimated" }),
      expect.objectContaining({ language: "es", level: "A2", levelSource: "estimated" }),
      expect.objectContaining({ language: "it", level: "A2", levelSource: "explicit" }),
    ]);
  });

  it("não descarta o que não reconhece", () => {
    expect(r.unclassified).toContain("Xadrez e leitura");
    expect(r.warnings.some((w) => w.includes("ano"))).toBe(true);
  });
});

const CV_EN = `John Example
Junior Front-end Developer
john@example.org · +44 20 7946 0958 · johnexample.dev

PROFESSIONAL EXPERIENCE
Front-end Developer Intern | Acme Ltd — Remote
June 2023 – Present
- Built reusable React components
- Improved Lighthouse score from 62 to 91

EDUCATION
University of Example
BSc Computer Science
Sep 2021 – Jul 2024

LANGUAGES
English (native), Portuguese – fluent`;

describe("leitura de currículo em inglês", () => {
  const r = parseResumeText(CV_EN);
  it("extrai experiência, formação e idiomas", () => {
    expect(r.personal.fullName).toBe("John Example");
    expect(r.personal.websiteUrl).toContain("johnexample.dev");
    expect(r.experiences[0]).toMatchObject({
      type: "INTERNSHIP",
      title: "Front-end Developer Intern",
      organization: "Acme Ltd — Remote",
      isCurrent: true,
      startDate: "2023-06",
      workMode: "REMOTE",
    });
    expect(r.education[0]).toMatchObject({ institution: "University of Example", course: "BSc Computer Science", level: "GRADUACAO", status: "COMPLETED" });
    expect(r.languages).toEqual([
      expect.objectContaining({ language: "en", level: "NATIVE" }),
      expect.objectContaining({ language: "pt", level: "C1", levelSource: "estimated" }),
    ]);
  });
});
