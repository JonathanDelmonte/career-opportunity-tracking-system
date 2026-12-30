import { describe, expect, it } from "vitest";
import { takeLinks, toLines } from "@/modules/resumes/import/lines";
import { parseResumeText, techList } from "@/modules/resumes/import/parse";
import { readingOrder } from "@/modules/resumes/import/pdf-columns";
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

  it("um número que não pode ser de página fica: a empresa 99", () => {
    const page = (number: string) => layoutPage([item("Motorista", 40, 700, 60), item("99", 40, 686, 12), item("Atendimento a passageiros.", 40, 672, 130), item(number, 300, 30, 20)]);
    for (const number of ["2", "02", "2/3", "Página 2", "45 de 60"]) expect(page(number)).toEqual(["Motorista", "99", "Atendimento a passageiros."]);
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

  it("aceita pares de letras que o PDF deixou juntos, e preserva hífen e barra", () => {
    const text = ["D E S E N V O LV E D O R A F R O N T- E N D | R E A C T", "Desenvolvedora Front-end", "Tecnologias: React"];
    expect(repairLetterSpacing(text)[0]).toBe("Desenvolvedora Front-end | React");
    expect(repairLetterSpacing(["CNH A B C D E"])).toEqual(["CNH A B C D E"]);
  });
});

/** Escreve linhas de cima para baixo, a partir de `top`, com a largura aproximada de cada texto. */
const column = (x: number, top: number, rows: string[], size = 10) => rows.map((row, i) => item(row, x, top - i * 14, row.length * size * 0.5, size));
const page = (...items: PdfTextItem[][]) => ({ items: items.flat(), links: [] });

describe("colunas lado a lado no PDF", () => {
  const SIDE = ["Contato", "ana@example.com", "(31) 98888-0000", "Idiomas", "Inglês: avançado", "Espanhol: básico"];
  const JOBS = ["Resumo", "Analista com foco em pequenas empresas.", "Experiência", "Analista — Agência Norte", "2022 - 2024"];

  it("a lateral gravada antes não se mistura, e a principal continua na página seguinte", () => {
    const first = page(column(30, 700, SIDE), column(220, 700, ["Ana Exemplo"], 24), column(220, 660, ["Analista de Marketing", ...JOBS]));
    const second = page(column(220, 740, ["Assistente — Estúdio Sul", "2020 - 2021", "Page 2 of 2"]));
    expect(readingOrder([first, second])).toEqual(["Ana Exemplo", "Analista de Marketing", ...JOBS, "Assistente — Estúdio Sul", "2020 - 2021", ...SIDE]);
  });

  it("lê de cima para baixo mesmo que as caixas tenham sido gravadas fora de ordem", () => {
    const boxes = [column(220, 630, JOBS.slice(2)), column(30, 658, SIDE.slice(3)), column(30, 700, SIDE.slice(0, 3)), column(220, 658, JOBS.slice(0, 2)), column(150, 760, ["Ana Exemplo"], 24)];
    expect(readingOrder([page(...boxes)])).toEqual(["Ana Exemplo", ...JOBS, ...SIDE]);
  });

  it("títulos de um lado e conteúdo do outro são uma coluna só", () => {
    const out = readingOrder([page(column(30, 700, ["EXPERIÊNCIA"]), column(220, 700, ["Vendedora — Loja Aurora", "2022 - 2024"]), column(30, 650, ["FORMAÇÃO"]), column(220, 650, ["Administração", "2018 - 2021"]))]);
    expect(out).toEqual(["EXPERIÊNCIA\tVendedora — Loja Aurora", "2022 - 2024", "FORMAÇÃO\tAdministração", "2018 - 2021"]);
  });

  it("numa coluna estreita, junta a frase quebrada e não os itens da lista", () => {
    const list = layoutPage(column(30, 700, ["Pacote Office", "Trabalho em equipe", "Empilhadeira", "Comunicação clara"]));
    expect(list).toHaveLength(4);
    const phrase = layoutPage(column(30, 700, ["Profissional organizado e", "com experiência em", "atendimento ao público"]));
    expect(phrase).toEqual(["Profissional organizado e com experiência em atendimento ao público"]);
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
    // O link que quebra de linha vem em pedaços, com o endereço em cada um.
    const c = takeLinks("Marketing Digital Ver <https://exemplo.dev/c/3> credencial <https://exemplo.dev/c/3>; Painel <https://exemplo.dev/p> de Leitura <https://exemplo.dev/p> do Bairro <https://exemplo.dev/p>");
    expect(c.text.split(/\s*;\s*/)).toEqual(["Marketing Digital", "Painel de Leitura do Bairro"]);
    expect(c.links).toEqual([{ label: "Ver credencial", about: "Marketing Digital", url: "https://exemplo.dev/c/3" }, { label: "Painel de Leitura do Bairro", url: "https://exemplo.dev/p" }]);
    // Dois rótulos com o mesmo endereço são dois links.
    expect(takeLinks("Site <https://exemplo.dev/p> · Repositório <https://exemplo.dev/p>").links.map((l) => l.label)).toEqual(["Site", "Repositório"]);
    const d = takeLinks("Painel de Leitura <https://exemplo.dev/p> Site <https://exemplo.dev/p>");
    expect([d.text, d.links.map((l) => l.label)]).toEqual(["Painel de Leitura", ["Painel de Leitura", "Site"]]);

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
