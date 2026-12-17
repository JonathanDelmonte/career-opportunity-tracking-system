import { describe, expect, it } from "vitest";
import { parseResumeText, takeLinks, techList, toLines } from "@/modules/resumes/import/parse";
import { layoutPage, repairLetterSpacing, type PdfTextItem } from "@/modules/resumes/import/pdf-layout";

// Dados fictícios: o repositório é público e não deve conter currículos reais.

const item = (str: string, x: number, y: number, width: number, fontSize = 9): PdfTextItem => ({ str, x, y, width, fontSize });

describe("remontagem de linhas do PDF", () => {
  const items: PdfTextItem[] = [
    item("ANA EXEMPLO", 40, 800, 150, 20),
    item("D E S E N V O L V E D O R A W E B", 40, 780, 200),
    item("Desenvolvedora web com foco em acessibilidade e interfaces rápidas, atuando com equipes", 40, 760, 520),
    item("multidisciplinares.", 40, 748, 80),
    item("PROJETOS", 40, 725, 50, 10),
    item("Painel de Leitura", 40, 710, 90, 10),
    item(" ", 130, 710, 300, 10),
    item("Site", 480, 710, 15),
    item(" ", 495, 710, 2.5),
    item("·", 497.5, 710, 2),
    item(" ", 499.5, 710, 2.5),
    item("Repositório", 502, 710, 45),
    item("Primeira linha do marcador que é longa o bastante para chegar até a margem direita da", 50, 695, 510),
    item("página e continua aqui.", 50, 684, 90),
    item("Segundo marcador curto.", 50, 672, 100),
    // Marcadores desenhados no fim do fluxo, como fazem WeasyPrint e navegadores.
    item("•", 43, 695, 4),
    item("•", 43, 672, 4),
    item("3", 300, 30, 5),
  ];
  const links = [
    { url: "https://exemplo.dev/painel", x1: 480, y1: 707, x2: 495, y2: 718 },
    { url: "https://github.com/ana-exemplo/painel", x1: 502, y1: 707, x2: 547, y2: 718 },
    { url: "javascript:alert(1)", x1: 40, y1: 707, x2: 130, y2: 718 },
  ];
  const lines = repairLetterSpacing(layoutPage(items, links));

  it("devolve marcadores à linha certa e junta linhas quebradas", () => {
    expect(lines).toContain("• Primeira linha do marcador que é longa o bastante para chegar até a margem direita da página e continua aqui.");
    expect(lines).toContain("• Segundo marcador curto.");
    expect(lines).toContain(
      "Desenvolvedora web com foco em acessibilidade e interfaces rápidas, atuando com equipes multidisciplinares.",
    );
  });

  it("separa a coluna da direita e preserva links (só http, https e mailto)", () => {
    expect(lines).toContain("Painel de Leitura\tSite <https://exemplo.dev/painel> · Repositório <https://github.com/ana-exemplo/painel>");
    expect(lines.join("\n")).not.toContain("javascript:");
  });

  it("remonta letras espaçadas com o vocabulário do documento e ignora número de página", () => {
    expect(lines[1]).toBe("Desenvolvedora web");
    expect(lines).not.toContain("3");
  });

  it("não acrescenta o endereço quando ele já está escrito", () => {
    const out = layoutPage([item("linkedin.com/in/ana-exemplo", 40, 700, 120)], [
      { url: "https://www.linkedin.com/in/ana-exemplo", x1: 40, y1: 697, x2: 160, y2: 708 },
    ]);
    expect(out).toEqual(["linkedin.com/in/ana-exemplo"]);
  });

  it("junta letras de uma palavra só quando não há vocabulário", () => {
    expect(repairLetterSpacing(["R E S U M O", "Texto qualquer"])).toEqual(["RESUMO", "Texto qualquer"]);
  });
});

describe("listas de tecnologias", () => {
  it("com vírgulas, preserva agrupamentos com barra como a pessoa escreveu", () => {
    expect(techList("Next.js, React, TypeScript, Three.js / React Three Fiber")).toEqual([
      "Next.js",
      "React",
      "TypeScript",
      "Three.js / React Three Fiber",
    ]);
  });
  it("sem vírgulas, aceita barras como separador", () => {
    expect(techList("React / Node.js / PostgreSQL")).toEqual(["React", "Node.js", "PostgreSQL"]);
  });
  it("frases comuns não viram lista de tecnologias", () => {
    expect(techList("Aplicação desktop com arquitetura orientada a objetos, CRUD completo e relatórios mensais")).toBeNull();
  });
});

describe("links no texto extraído", () => {
  it("separa rótulos genéricos e mantém títulos com link", () => {
    const a = takeLinks("Painel de Leitura\tSite <https://exemplo.dev/painel> · Repositório <https://github.com/ana-exemplo/painel>");
    expect(a.text).toBe("Painel de Leitura");
    expect(a.links).toEqual([
      { label: "Site", url: "https://exemplo.dev/painel" },
      { label: "Repositório", url: "https://github.com/ana-exemplo/painel" },
    ]);
    const b = takeLinks("Meu Portfólio <https://ana.example.dev>");
    expect(b.text).toBe("Meu Portfólio");
    expect(b.links[0]!.label).toBe("Meu Portfólio");
  });

  it("descarta linhas que são só um marcador", () => {
    expect(toLines("•\nTexto\n–").map((l) => l.text)).toEqual(["Texto"]);
  });
});

const CV_MODERNO = `ANA EXEMPLO
Desenvolvedora Web
Belo Horizonte, MG · (31) 90000-0000 · ana.exemplo@example.com
linkedin.com/in/ana-exemplo · github.com/ana-exemplo
RESUMO
Desenvolvedora web com projetos em produção e foco em acessibilidade, atuando em equipes com metodologia ágil.
COMPETÊNCIAS TÉCNICAS
Linguagens: JavaScript, TypeScript, SQL
Front-end: React, Next.js
EXPERIÊNCIA — PROJETO DE EXTENSÃO UNIVERSITÁRIA
Desenvolvedora Front-end — Portal Comunitário\tRepositório <https://gitlab.com/exemplo/portal>
Universidade Exemplo · Cliente: Associação de Moradores · 2023 – presente · React, TypeScript, Tailwind
• Entrega das telas de cadastro e agenda, com validação de formulários.
PROJETOS
Painel de Leitura (em produção)\tSite <https://exemplo.dev/painel> · Repositório <https://github.com/ana-exemplo/painel>
Next.js, React, PostgreSQL
• Painel para acompanhar metas de leitura, entregue para cliente real.
ATIVIDADES & DIFERENCIAIS
• Hackathon Cidade 2025 (dois dias) — Maratona de inovação cívica (ABC): prototipagem de serviço digital para a prefeitura.
• Semana de Tecnologia 2024 — Evento acadêmico (UFEX). Minicurso: “Testes automatizados”.
FORMAÇÃO
Bacharelado em Sistemas de Informação — em curso
Universidade Exemplo (UEX), Belo Horizonte/MG · Cursando atualmente · início em 2023, previsão de conclusão em 2027
CERTIFICAÇÕES & IDIOMAS
• Nuvem Exemplo: Fundamentos de Nuvem; Armazenamento Básico.
• EF SET English Certificate — C1 Avançado (65/100). Ver credencial <https://cert.efset.org/exemplo>
• Idiomas: Português (nativo), Inglês (C1), Espanhol (A2).`;

describe("currículo com metadados, atividades e seções combinadas", () => {
  const r = parseResumeText(CV_MODERNO);

  it("reconhece títulos com complemento e seções combinadas", () => {
    expect(r.sectionsFound).toEqual(
      expect.arrayContaining(["summary", "skills", "experience", "projects", "activities", "education", "certifications", "languages"]),
    );
    expect(r.unclassified).toEqual([]);
    expect(r.personal.headline).toBe("Desenvolvedora Web");
  });

  it("lê título, projeto, cliente, tecnologias e link da experiência", () => {
    expect(r.experiences[0]).toMatchObject({
      type: "EXTENSION",
      title: "Desenvolvedora Front-end",
      projectName: "Portal Comunitário",
      organization: "Universidade Exemplo",
      client: "Associação de Moradores",
      technologies: ["React", "TypeScript", "Tailwind"],
      repositoryUrl: "https://gitlab.com/exemplo/portal",
      startDate: "2023-01",
      isCurrent: true,
    });
    expect(r.experiences[0]!.highlights).toHaveLength(1);
  });

  it("separa atividades de uma linha com organização e datas", () => {
    const acts = r.experiences.filter((e) => e.type === "EXTRACURRICULAR");
    expect(acts).toHaveLength(2);
    expect(acts[0]).toMatchObject({ title: "Hackathon Cidade 2025 (dois dias)", organization: "ABC", startDate: "2025-01", endDate: "2025-01" });
    expect(acts[0]!.description).toMatch(/^Maratona de inovação cívica/);
    expect(acts[1]).toMatchObject({ title: "Semana de Tecnologia 2024", organization: "UFEX" });
  });

  it("lê grau, curso, instituição, local e previsão da formação", () => {
    expect(r.education[0]).toMatchObject({
      level: "GRADUACAO",
      status: "IN_PROGRESS",
      degree: "Bacharelado",
      course: "Sistemas de Informação",
      institution: "Universidade Exemplo (UEX)",
      city: "Belo Horizonte",
      state: "MG",
      startDate: "2023-01",
      endDate: "2027-01",
    });
  });

  it("lê projeto em produção com site, repositório e tecnologias", () => {
    expect(r.projects[0]).toMatchObject({
      name: "Painel de Leitura",
      isLive: true,
      url: "https://exemplo.dev/painel",
      repositoryUrl: "https://github.com/ana-exemplo/painel",
      technologies: ["Next.js", "React", "PostgreSQL"],
      kind: "PROFESSIONAL",
    });
  });

  it("agrupa certificações por emissor, separa resultado e lê idiomas da mesma seção", () => {
    expect(r.certifications.map((c) => [c.name, c.issuer])).toEqual([
      ["Fundamentos de Nuvem", "Nuvem Exemplo"],
      ["Armazenamento Básico", "Nuvem Exemplo"],
      ["EF SET English Certificate", "EF SET"],
    ]);
    expect(r.certifications[2]).toMatchObject({ description: "C1 Avançado (65/100)", credentialUrl: "https://cert.efset.org/exemplo" });
    expect(r.languages).toEqual([
      expect.objectContaining({ language: "pt", level: "NATIVE", levelSource: "explicit" }),
      expect.objectContaining({ language: "en", level: "C1", levelSource: "explicit" }),
      expect.objectContaining({ language: "es", level: "A2", levelSource: "explicit" }),
    ]);
    expect(r.skills.find((s) => s.name === "React")!.group).toBe("Front-end");
  });
});
