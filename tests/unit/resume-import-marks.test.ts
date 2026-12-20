import { describe, expect, it } from "vitest";
import { headingInfo, headingKey } from "@/modules/resumes/import/headings";
import { toLines } from "@/modules/resumes/import/lines";
import { parseResumeText } from "@/modules/resumes/import/parse";
import { layoutPage, type PdfTextItem } from "@/modules/resumes/import/pdf-layout";

// Dados fictícios: o repositório é público e não deve conter currículos reais.

const jobs = (text: string) => parseResumeText(text).experiences.map((e) => [e.title, e.organization, e.startDate, e.endDate, e.highlights.length ? e.highlights : e.description]);
const contact = (text: string) => {
  const { fullName, headline, city, state, phone, contactEmail } = parseResumeText(text).personal;
  return [fullName, headline, city, state, phone, contactEmail];
};

describe("títulos de seção do dia a dia", () => {
  it("reconhece os mais usados no Brasil", () => {
    const titles = {
      summary: ["Quem sou", "Síntese profissional", "Objetivos profissionais", "CARGO PRETENDIDO"],
      experience: ["Experiências anteriores", "Últimas experiências profissionais", "Experiência(s) Profissional(is)", "Trajetória profissional", "EXPERIÊNCIA NA ÁREA ADMINISTRATIVA"],
      education: ["Histórico escolar", "Formação acadêmica e profissional", "1. FORMAÇÃO", "Grau de instrução"],
      skills: ["Principais habilidades", "Conhecimentos em informática", "Habilidades e conhecimentos", "INFORMÁTICA", "Qualidades:"],
      languages: ["Idiomas estrangeiros", "Conhecimento de idiomas"],
      courses: ["Cursos realizados", "Cursos profissionalizantes", "Outros cursos", "Cursos de aperfeiçoamento"],
      volunteering: ["Experiência voluntária", "Trabalhos voluntários"],
    };
    for (const [key, list] of Object.entries(titles)) for (const text of list) expect([text, headingKey({ text })]).toEqual([text, key]);
  });

  it("não confunde com frases, rótulos e itens de lista", () => {
    for (const text of ["Informática", "Principais atividades", "Conhecimento em vendas externas", "Responsável pelos cursos", "Projeto de vida escolar"]) expect([text, headingKey({ text })]).toEqual([text, null]);
    expect(headingInfo({ text: "QUALIFICAÇÕES E ATIVIDADES PROFISSIONAIS" })).toMatchObject({ key: "courses", also: ["languages"] });
  });

  it("título com marcador continua sendo título; item de lista, não", () => {
    const r = parseResumeText("Ana Exemplo\n➢ EXPERIÊNCIA\nProfessora — Escola Horizonte | 03/2022 – 08/2024\n• Projetos\n• Idiomas\n➢ FORMAÇÃO\nLetras — Universidade Federal | 2018 – 2021");
    expect(r.experiences[0]).toMatchObject({ title: "Professora", highlights: ["Projetos", "Idiomas"] });
    expect(r.education[0]).toMatchObject({ course: "Letras", institution: "Universidade Federal" });
  });

  it("seção que coube numa linha", () => {
    const r = parseResumeText(
      "João Pedro Alves\nContagem - MG\nObjetivo: Repositor\nEscolaridade: Ensino médio completo\nExperiência: Repositor – Mercado Bom Preço – 2020 a 2022\nCursos: Informática básica, Excel avançado\nIdiomas: inglês básico\nExperiência em vendas: 5 anos",
    );
    expect(r.personal).toMatchObject({ fullName: "João Pedro Alves", headline: "Repositor", city: "Contagem" });
    expect(r.education).toMatchObject([{ level: "MEDIO", status: "COMPLETED" }]);
    expect(r.experiences).toMatchObject([{ title: "Repositor", organization: "Mercado Bom Preço", startDate: "2020-01", endDate: "2022-01" }]);
    expect(r.certifications.map((c) => c.name)).toEqual(["Informática básica", "Excel avançado"]);
    expect(r.languages).toMatchObject([{ language: "en", level: "A2" }]);
  });
});

describe("ícones, marcadores e caracteres que não aparecem", () => {
  it("ícones separam os contatos e somem do texto", () => {
    const expected = ["Ana Exemplo", "Analista de Marketing", "Contagem", "MG", "(31) 98888-0000", "ana@example.com"];
    expect(contact("Ana Exemplo\nAnalista de Marketing\n📍 Contagem - MG 📞 (31) 98888-0000 ✉️ ana@example.com\n💼 EXPERIÊNCIA\nVendedora — Loja Aurora | 2022 – 2024")).toEqual(expected);
    // Os mesmos, nas fontes de ícones, que usam códigos próprios.
    expect(contact("Ana Exemplo\nAnalista de Marketing\n\uf3c5 Contagem - MG \uf095 (31) 98888-0000 \uf0e0 ana@example.com\nEXPERIÊNCIA\nVendedora — Loja Aurora | 2022 – 2024")).toEqual(expected);
  });

  it("os marcadores do Word são letras de fontes de símbolos", () => {
    expect(toLines("\uf0b7 Excel\n\uf0d8 Word\nü Canva\n\uf0fc Figma").map((l) => [l.bullet, l.text])).toEqual(["Excel", "Word", "Canva", "Figma"].map((t) => [true, t]));
    expect(toLines("–5 °C na câmara fria\nC&A® e Java™\nde júnior → pleno").map((l) => [l.bullet, l.text])).toEqual(["–5 °C na câmara fria", "C&A® e Java™", "de júnior → pleno"].map((t) => [false, t]));
  });

  it("caracteres invisíveis, letras coladas e acentos soltos", () => {
    const [line] = toLines("O\ufb01cial de lo\u00adgís\u200btica\u0000 na organiza¸c˜ao P´ublica");
    expect(line!.text).toBe("Oficial de logística na organização Pública");
  });

  it("notas em bolinhas, porcentagens e números não entram no nome", () => {
    const r = parseResumeText("Ana Exemplo\nCOMPETÊNCIAS\nExcel ●●●○○ Word ●●○○○\nPower BI 80%\nPhotoshop (4/5)\nIDIOMAS\nInglês ●●●●○\nEspanhol\nBásico");
    expect(r.skills.map((s) => s.name)).toEqual(["Excel", "Word", "Power BI", "Photoshop"]);
    expect(r.languages).toMatchObject([{ language: "en", level: "" }, { language: "es", level: "A2" }]);
  });

  it("número de página não vira título profissional", () => {
    expect(contact("Página 1 de 2\nAna Exemplo\nAnalista de Marketing\nEXPERIÊNCIA\nVendedora — Loja Aurora | 2022 – 2024").slice(0, 2)).toEqual(["Ana Exemplo", "Analista de Marketing"]);
  });
});

describe("marcador no próprio emprego ou curso", () => {
  const two = [
    ["Vendedora", "Loja Aurora", "2022-03", "2024-08"],
    ["Caixa", "Mercado Central", "2020-01", "2022-02"],
  ];
  const named = (text: string) => jobs(`Ana Exemplo\nEXPERIÊNCIA\n${text}`).map((j) => j.slice(0, 4));

  it("um marcador por emprego, em vários modelos", () => {
    expect(named("• Loja Aurora – Vendedora – 03/2022 a 08/2024\n• Mercado Central – Caixa – 01/2020 a 02/2022")).toEqual(two);
    expect(named("➢ Loja Aurora\nVendedora\n03/2022 a 08/2024\n- Atendimento ao público\n➢ Mercado Central\nCaixa\n01/2020 a 02/2022")).toEqual(two);
    expect(named("• Loja Aurora – Vendedora\nPeríodo: 03/2022 a 08/2024\nAtendimento ao público.\n• Mercado Central – Caixa\nPeríodo: 01/2020 a 02/2022")).toEqual(two);
    expect(named("• Empresa: Loja Aurora\n• Cargo: Vendedora\n• Período: 03/2022 a 08/2024\n• Empresa: Mercado Central\n• Cargo: Caixa\n• Período: 01/2020 a 02/2022")).toEqual(two);
  });

  it("o desenho do marcador diz o nível", () => {
    expect(
      jobs("Ana Exemplo\nEXPERIÊNCIA\n• Loja Aurora\n◦ Vendedora\n◦ 03/2022 a 08/2024\n▪ Atendimento ao público\n▪ Fechamento de caixa\n• Mercado Central\n◦ Caixa\n◦ 01/2020 a 02/2022\n▪ Registro das compras"),
    ).toEqual([
      [...two[0]!, ["Atendimento ao público", "Fechamento de caixa"]],
      [...two[1]!, ["Registro das compras"]],
    ]);
    // O mesmo marcador em tudo: a data diz qual é o emprego, e o resto é tarefa.
    expect(jobs("Ana Exemplo\nEXPERIÊNCIA\n• Loja Aurora – Vendedora – 03/2022 a 08/2024\n• Atendimento ao público\n• Organização do estoque")).toEqual([
      [...two[0]!, ["Atendimento ao público", "Organização do estoque"]],
    ]);
  });

  it("o modelo mais copiado no Brasil", () => {
    const r = parseResumeText(`João Pedro Alves
Brasileiro, solteiro, 29 anos
Centro – Contagem – MG
OBJETIVO
Cargo de Analista Financeiro
FORMAÇÃO
• Pós-graduado em Gestão Empresarial. IBMEC, conclusão em 2016.
• Graduado em Administração de Empresas. UFRJ, conclusão em 2013.
EXPERIÊNCIA PROFISSIONAL
• 2014-2018 – Loja Aurora
Cargo: Analista Financeiro.
Principais atividades: Análise de custos e relatórios mensais.
• 2011-2013 – Mercado Central
Cargo: Assistente Financeiro
Principais atividades: Contas a pagar e a receber.
QUALIFICAÇÕES E ATIVIDADES PROFISSIONAIS
• Inglês – Fluente (8 anos de curso).
• Curso Complementar em Direito Empresarial (2017).
INFORMAÇÕES ADICIONAIS
• Disponibilidade para mudança de cidade.`);
    expect(r.personal).toMatchObject({ fullName: "João Pedro Alves", headline: "Analista Financeiro", city: "Contagem", state: "MG" });
    expect(r.education).toMatchObject([
      { level: "POS_GRADUACAO", degree: "Pós-graduado", course: "Gestão Empresarial", institution: "IBMEC", endDate: "2016-01", status: "COMPLETED" },
      { level: "GRADUACAO", degree: "Graduado", course: "Administração de Empresas", institution: "UFRJ", endDate: "2013-01", status: "COMPLETED" },
    ]);
    expect(r.experiences).toMatchObject([
      { title: "Analista Financeiro", organization: "Loja Aurora", startDate: "2014-01", endDate: "2018-01", description: "Análise de custos e relatórios mensais." },
      { title: "Assistente Financeiro", organization: "Mercado Central", startDate: "2011-01", endDate: "2013-01", description: "Contas a pagar e a receber." },
    ]);
    expect(r.languages).toMatchObject([{ language: "en", level: "C1" }]);
    expect(r.certifications).toMatchObject([{ name: "Curso Complementar em Direito Empresarial", issueDate: "2017-01" }]);
    expect(r.unclassified).toEqual(["Brasileiro, solteiro, 29 anos", "Centro – Contagem – MG", "Disponibilidade para mudança de cidade."]);
  });

  it("sem datas, um item por linha; o curso que não diz se terminou pede conferência", () => {
    const r = parseResumeText("Ana Exemplo\nEXPERIÊNCIA\n• Vendedora na Loja Aurora\n• Caixa no Mercado Central\nFORMAÇÃO\n• Ensino médio completo\n• Técnico em Informática – SENAI");
    expect(r.experiences).toMatchObject([{ title: "Vendedora", organization: "Loja Aurora" }, { title: "Caixa", organization: "Mercado Central" }]);
    expect(r.education).toMatchObject([
      { level: "MEDIO", status: "COMPLETED", guessedStatus: false },
      { level: "TECNICO", course: "Informática", institution: "SENAI", status: "COMPLETED", guessedStatus: true },
    ]);
  });

  it("um projeto por linha, com a descrição ao lado do nome", () => {
    const r = parseResumeText("Ana Exemplo\nPROJETOS\n• Painel de Leitura – site para registrar livros lidos (2024)\n• Agenda Escolar: aplicativo para organizar provas e trabalhos");
    expect(r.projects).toMatchObject([
      { name: "Painel de Leitura", description: "Site para registrar livros lidos", startDate: "2024-01" },
      { name: "Agenda Escolar", description: "Aplicativo para organizar provas e trabalhos" },
    ]);
  });
});

describe("listas do Word no PDF", () => {
  const item = (str: string, x: number, y: number, width: number, fontSize = 11): PdfTextItem => ({ str, x, y, width, fontSize });

  it("o “o” do segundo nível é marcador só quando está afastado do texto", () => {
    expect(
      layoutPage(
        [item("\uf0b7", 54, 700, 5), item("Loja Aurora", 72, 700, 60), item("o", 90, 685, 6), item("Vendedora", 108, 685, 52), item("\uf0a7", 126, 670, 5), item("Atendimento ao público", 144, 670, 110), item("o", 54, 640, 6), item("que fiz no estágio", 63, 640, 90)],
        [],
      ),
    ).toEqual(["\uf0b7 Loja Aurora", "◦ Vendedora", "\uf0a7 Atendimento ao público", "o que fiz no estágio"]);
  });

  it("o período cortado no traço volta a ser um só", () => {
    expect(layoutPage([item("Bacharelado em Ciência da Computação · (2022", 40, 700, 270), item("- 2026)", 40, 686, 40), item("Colégio Horizonte", 40, 660, 90)], [])[0]).toBe("Bacharelado em Ciência da Computação · (2022 - 2026)");
  });
});
