import { describe, expect, it } from "vitest";
import { findPeriod, parseDateToken } from "@/modules/resumes/import/dates";
import { headingKey } from "@/modules/resumes/import/headings";
import { toLines } from "@/modules/resumes/import/lines";
import { parseResumeText } from "@/modules/resumes/import/parse";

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
    expect(r.warnings).toEqual([]);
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
      organization: "Acme Ltd",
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

// Dados fictícios. Cada bloco reproduz um jeito comum de diagramar o mesmo tipo de informação.
describe("formatos comuns de experiência", () => {
  const section = (title: string, body: string) => parseResumeText(`Ana Exemplo\nana@example.com\n${title}\n${body}`);

  it("cidade ao lado do período, com itens sem marcador", () => {
    const r = section(
      "EXPERIÊNCIA PROFISSIONAL",
      `Desenvolvedora Front-end — Escola Horizonte Digital
03/2024 – Atual | Belo Horizonte, MG
Refiz a área do aluno, usada por 12 mil pessoas por mês
Criei a biblioteca de componentes usada por três times
Tecnologias: React, TypeScript, Next.js
Estagiária de Desenvolvimento Web — Loja Serra Verde
02/2023 – 02/2024 | Remoto
Implementei a busca de produtos com filtros
Automatizei testes do carrinho de compras`,
    );
    expect(r.experiences).toHaveLength(2);
    expect(r.experiences[0]).toMatchObject({
      title: "Desenvolvedora Front-end",
      organization: "Escola Horizonte Digital",
      location: "Belo Horizonte, MG",
      startDate: "2024-03",
      isCurrent: true,
      description: "",
      highlights: ["Refiz a área do aluno, usada por 12 mil pessoas por mês", "Criei a biblioteca de componentes usada por três times"],
      technologies: ["React", "TypeScript", "Next.js"],
    });
    expect(r.experiences[1]).toMatchObject({ type: "INTERNSHIP", title: "Estagiária de Desenvolvimento Web", organization: "Loja Serra Verde", workMode: "REMOTE", endDate: "2024-02" });
    expect(r.experiences[1]!.highlights).toHaveLength(2);
    expect(r.unclassified).toEqual([]);
  });

  it("cargo numa linha e empresa com o período na seguinte", () => {
    const r = section(
      "EXPERIÊNCIA",
      `Auxiliar Administrativo
Clínica Boa Vista | 05/2021 – 08/2022
Atendimento telefônico e agendamento de consultas
Controle de planilhas no Excel
Vendedor
Lojas Central | 01/2019 – 04/2021
Atendimento ao cliente e fechamento de caixa`,
    );
    expect(r.experiences.map((e) => [e.title, e.organization, e.startDate])).toEqual([
      ["Auxiliar Administrativo", "Clínica Boa Vista", "2021-05"],
      ["Vendedor", "Lojas Central", "2019-01"],
    ]);
    expect(r.experiences[0]!.highlights).toEqual(["Atendimento telefônico e agendamento de consultas", "Controle de planilhas no Excel"]);
    expect(r.experiences[1]!.description).toBe("Atendimento ao cliente e fechamento de caixa");
  });

  it("empresa antes do cargo e cidade depois do período, como no PDF do LinkedIn", () => {
    const r = section(
      "Experiência",
      `Padaria do Bairro
Atendente
janeiro de 2022 - Present (2 anos 3 meses)
Contagem, Minas Gerais, Brasil
Atendimento no balcão e organização dos pedidos.
Supermercado Bom Preço
Repositor de mercadorias
março de 2020 - dezembro de 2021 (1 ano 10 meses)
Contagem, Minas Gerais, Brasil`,
    );
    expect(r.experiences).toHaveLength(2);
    expect(r.experiences[0]).toMatchObject({
      title: "Atendente",
      organization: "Padaria do Bairro",
      location: "Contagem, Minas Gerais, Brasil",
      isCurrent: true,
      description: "Atendimento no balcão e organização dos pedidos.",
    });
    expect(r.experiences[1]).toMatchObject({ title: "Repositor de mercadorias", organization: "Supermercado Bom Preço", startDate: "2020-03", endDate: "2021-12" });
  });

  it("empresa numa linha e cargo com o período na seguinte", () => {
    const r = section("EXPERIÊNCIA", "Hospital Santa Clara\nEnfermeira | 04/2021 – atual\nSupervisão da equipe da UTI\nClínica Vida\nRecepcionista | 01/2017 – 03/2021");
    expect(r.experiences.map((e) => [e.title, e.organization])).toEqual([
      ["Enfermeira", "Hospital Santa Clara"],
      ["Recepcionista", "Clínica Vida"],
    ]);
    expect(r.experiences[0]!.description).toBe("Supervisão da equipe da UTI");
  });

  it("campos com rótulo: Empresa, Cargo, Período e Atividades", () => {
    const r = section(
      "EXPERIÊNCIA PROFISSIONAL",
      `Empresa: Transportes Rápido Ltda
Cargo: Auxiliar de Logística
Período: 03/2020 a 07/2022
Atividades:
Separação de pedidos e conferência de notas fiscais
Organização do estoque
Empresa: Mercado Central
Função: Operador de caixa
Período: 01/2018 a 02/2020
Principais atividades: atendimento ao cliente e fechamento de caixa.`,
    );
    expect(r.experiences).toHaveLength(2);
    expect(r.experiences[0]).toMatchObject({ title: "Auxiliar de Logística", organization: "Transportes Rápido Ltda", startDate: "2020-03", endDate: "2022-07" });
    expect(r.experiences[0]!.highlights).toEqual(["Separação de pedidos e conferência de notas fiscais", "Organização do estoque"]);
    expect(r.experiences[1]).toMatchObject({
      title: "Operador de caixa",
      organization: "Mercado Central",
      description: "Atendimento ao cliente e fechamento de caixa.",
    });
  });

  it("tudo em uma linha, sem tomar o primeiro item por empresa", () => {
    const r = section(
      "EXPERIÊNCIA",
      `Recepcionista — Hotel Mirante | 2021 – 2023
Recebi hóspedes em português e inglês
Organizei a agenda de reservas do hotel
Garçom — Restaurante Sabor da Serra | 2019 – 2021
Atendimento de mesas em eventos de até 200 pessoas`,
    );
    expect(r.experiences.map((e) => [e.title, e.organization])).toEqual([
      ["Recepcionista", "Hotel Mirante"],
      ["Garçom", "Restaurante Sabor da Serra"],
    ]);
    expect(r.experiences[0]!.highlights).toHaveLength(2);
  });
});

describe("formação e projetos: o que acompanha a data não é título", () => {
  const r = parseResumeText(`Ana Exemplo
ana@example.com
FORMAÇÃO
Bacharelado em Ciência da Computação — Universidade Federal Exemplo 02/2022 – 12/2030 | Cursando
Técnico em Administração – SENAC – Conclusão: 12/2021
PROJETOS
Mapa Acessível
2024 – Atual
Mapa colaborativo de rampas e elevadores da cidade
Tecnologias: React, TypeScript, Leaflet
Painel Financeiro
2023
Controle de gastos com metas por mês
Tecnologias: Next.js, Prisma`);

  it("a situação do curso não entra no nome da instituição", () => {
    expect(r.education).toHaveLength(2);
    expect(r.education[0]).toMatchObject({ course: "Ciência da Computação", degree: "Bacharelado", institution: "Universidade Federal Exemplo", status: "IN_PROGRESS" });
    expect(r.education[1]).toMatchObject({ level: "TECNICO", institution: "SENAC", status: "COMPLETED", endDate: "2021-12" });
  });

  it("a descrição do projeto não vira papel, e as tecnologias são reconhecidas", () => {
    expect(r.projects).toHaveLength(2);
    expect(r.projects[0]).toMatchObject({
      name: "Mapa Acessível",
      role: "",
      description: "Mapa colaborativo de rampas e elevadores da cidade",
      technologies: ["React", "TypeScript", "Leaflet"],
      isOngoing: true,
    });
    expect(r.projects[1]).toMatchObject({ name: "Painel Financeiro", technologies: ["Next.js", "Prisma"], startDate: "2023-01" });
  });
});

describe("projetos sem data", () => {
  it("separa um projeto do outro mesmo sem marcadores", () => {
    const r = parseResumeText(`Ana Exemplo
PROJETOS
Mapa Acessível
Mapa colaborativo de rampas e elevadores da cidade
Tecnologias: React, TypeScript, Leaflet
Painel Financeiro
Desenvolvedora
Controle de gastos com metas por mês
Next.js, Prisma`);
    expect(r.projects.map((p) => [p.name, p.role, p.technologies.join(", ")])).toEqual([
      ["Mapa Acessível", "", "React, TypeScript, Leaflet"],
      ["Painel Financeiro", "Desenvolvedora", "Next.js, Prisma"],
    ]);
    expect(r.projects[1]!.description).toBe("Controle de gastos com metas por mês");
  });
});

describe("detalhes que confundiam a leitura", () => {
  it("endereço dá a cidade, mas não vira título profissional", () => {
    const r = parseResumeText("João Exemplo\nRua das Flores, 120 - Contagem/MG\nEXPERIÊNCIA\nRepositor — Mercado Central | 2020 – 2021");
    expect(r.personal).toMatchObject({ fullName: "João Exemplo", headline: "", city: "Contagem", state: "MG" });
    expect(r.unclassified).toEqual(["Rua das Flores, 120 - Contagem/MG"]);
  });

  it("curso e faculdade separados por vírgula; o nível deduzido fica sinalizado", () => {
    const r = parseResumeText("Ana Exemplo\nEDUCAÇÃO\nPublicidade e Propaganda, Universidade Exemplo\n2015 – 2018\nUniversidade Modelo\nBacharelado, Enfermagem · (2010 - 2014)");
    expect(r.education[0]).toMatchObject({ course: "Publicidade e Propaganda", institution: "Universidade Exemplo", level: "GRADUACAO", guessedLevel: true });
    expect(r.education[1]).toMatchObject({ degree: "Bacharelado", course: "Enfermagem", institution: "Universidade Modelo", guessedLevel: false });
  });

  it("site com final incomum não é cortado", () => {
    expect(parseResumeText("Emma Example\nemma@example.com | emmaexample.design").personal.websiteUrl).toBe("emmaexample.design");
  });

  it("ensino médio completo, sem data, está concluído", () => {
    expect(parseResumeText("Ana Exemplo\nFORMAÇÃO\nEnsino médio completo").education[0]).toMatchObject({ level: "MEDIO", status: "COMPLETED", course: "" });
  });
});

describe("quem é a pessoa", () => {
  const JOB = "\nEXPERIÊNCIA\nRepositor — Mercado Central | 2020 – 2021";
  const who = (text: string) => parseResumeText(text + JOB).personal;

  it.each(["CURRICULUM VITAE", "Currículo Profissional", "CURRÍCULO"])("o título do documento (%s) não é o nome", (title) => {
    expect(who(`${title}\nJOÃO PEDRO DA SILVA\njoao@example.com`)).toMatchObject({ fullName: "João Pedro da Silva", headline: "" });
  });

  it("título e nome na mesma linha", () => {
    expect(who("Curriculum Vitae - João Pedro Alves").fullName).toBe("João Pedro Alves");
    expect(who("Currículo de João Pedro Alves").fullName).toBe("João Pedro Alves");
    expect(who("Ana Exemplo | Analista de Marketing | ana@example.com")).toMatchObject({
      fullName: "Ana Exemplo",
      headline: "Analista de Marketing",
      contactEmail: "ana@example.com",
    });
  });

  it.each(["João Pedro do Nascimento", "Maria Casado Brasileiro", "Dra. Ana D'Ávila Sant'Anna-Costa", "João P. Alves Jr."])("%s é um nome", (name) => {
    expect(who(`${name}\nRepositor`)).toMatchObject({ fullName: name, headline: "Repositor" });
  });

  it("nome em duas linhas, de uma palavra ou com idade e pronome ao lado", () => {
    expect(who("MARINA\nSOUZA LIMA\nDesenvolvedora Front-end")).toMatchObject({ fullName: "Marina Souza Lima", headline: "Desenvolvedora Front-end" });
    expect(who("Ana\nana@example.com")).toMatchObject({ fullName: "Ana", headline: "" });
    expect(who("Ana Exemplo, 25 anos\nAnalista")).toMatchObject({ fullName: "Ana Exemplo", headline: "Analista" });
    expect(who("Ana Exemplo (ela/dela)\nAnalista")).toMatchObject({ fullName: "Ana Exemplo", headline: "Analista" });
  });

  it("vários dados na mesma linha: cada um vai para o seu lugar, e nada se perde", () => {
    expect(who("Ana Exemplo\nContagem/MG | Analista de Marketing | (31) 98888-0000")).toMatchObject({ city: "Contagem", state: "MG", headline: "Analista de Marketing" });
    expect(who("Ana Exemplo\nContagem - MG - (31) 98888-0000 - ana@example.com")).toMatchObject({ city: "Contagem", state: "MG", headline: "" });
    expect(who("Belo Horizonte - MG | (31) 98888-0000\nAna Exemplo")).toMatchObject({ fullName: "Ana Exemplo", city: "Belo Horizonte" });
    const r = parseResumeText("Ana Exemplo\nContagem/MG | Disponível para viagens" + JOB);
    expect(r.personal).toMatchObject({ city: "Contagem", headline: "" });
    expect(r.unclassified).toEqual(["Disponível para viagens"]);
  });

  it("objetivo só com o cargo é o título; uma frase é o resumo", () => {
    expect(who("Ana Exemplo\nOBJETIVO\nRepositor de mercadorias")).toMatchObject({ headline: "Repositor de mercadorias", summary: "" });
    expect(who("Ana Exemplo\nObjetivo: Atuar como repositor em uma rede de mercados")).toMatchObject({ headline: "", summary: "Atuar como repositor em uma rede de mercados" });
  });

  it("dados com rótulo, no topo ou em Dados pessoais", () => {
    const labels = "Nome: João Pedro Alves\nEndereço: Rua A, 10, Centro, Contagem - MG, 32000-000\nTelefone: (31) 98888-0000\nEstado civil: solteiro";
    const expected = { fullName: "João Pedro Alves", city: "Contagem", state: "MG", phone: "(31) 98888-0000", headline: "" };
    expect(who(labels)).toMatchObject(expected);
    expect(who(`DADOS PESSOAIS\n${labels}`)).toMatchObject(expected);
    expect(who("Nome: Ana Exemplo\nCargo pretendido: Recepcionista\nCidade: Betim")).toMatchObject({ headline: "Recepcionista", city: "Betim", state: "" });
  });

  it("estado civil e idade não viram título profissional", () => {
    const r = parseResumeText("João Pedro Alves\nBrasileiro, solteiro, 25 anos\nAuxiliar de Logística" + JOB);
    expect(r.personal).toMatchObject({ fullName: "João Pedro Alves", headline: "Auxiliar de Logística" });
    expect(r.unclassified).toEqual(["Brasileiro, solteiro, 25 anos"]);
    expect(who("Ana Exemplo\nEnfermeira com 10 anos de experiência").headline).toBe("Enfermeira com 10 anos de experiência");
  });

  it("o cargo pode vir antes do nome, e o nome em minúsculas", () => {
    expect(who("Analista de Marketing\nBeatriz Exemplo")).toMatchObject({ fullName: "Beatriz Exemplo", headline: "Analista de Marketing" });
    expect(who("joão pedro alves\njoao@example.com").fullName).toBe("João Pedro Alves");
  });

  it("um arquivo que não é currículo não vira pessoa", () => {
    const r = parseResumeText("Lista de compras do mês\narroz, feijão, macarrão e café\nligar para o encanador");
    expect(r.personal).toMatchObject({ fullName: "", headline: "" });
    expect(r.unclassified).toHaveLength(3);
    expect(parseResumeText("João Pedro Alves\nRepositor\n(31) 98888-0000").personal).toMatchObject({ fullName: "João Pedro Alves", headline: "Repositor" });
  });
});

/** O texto do PDF que o LinkedIn gera em "Salvar como PDF". */
const LINKEDIN = `Contato
marina@example.com
www.linkedin.com/in/marina- <https://www.linkedin.com/in/marina-souza-lima-1a2b?jobid=1234>
souza-lima-1a2b (LinkedIn)
Principais competências
React
Languages
Português (Native or Bilingual)
Inglês (Full Professional)
Espanhol (Limited Working)
Certifications
React Avançado
Marina Souza Lima
Desenvolvedora Front-end na Escola Horizonte | React
Contagem, Minas Gerais, Brasil
Experiência
Escola Horizonte
Desenvolvedora Front-end
março de 2024 - Present (1 ano 10 meses)
Contagem, Minas Gerais, Brasil
Refiz a área do aluno.
Loja Serra Verde
2 anos 2 meses
Assistente de Desenvolvimento
fevereiro de 2023 - fevereiro de 2024 (1 ano 1 mês)
Estagiária de Desenvolvimento
janeiro de 2022 - janeiro de 2023 (1 ano 1 mês)
Automatizei testes do carrinho de compras.
Padaria do Bairro
Atendente
fevereiro de 2020 - dezembro de 2021 (1 ano 11 meses)
Formação acadêmica
Universidade Federal de Minas Gerais
Bacharelado em Ciência da Computação, Ciência da Computação · (2022 - 2026)
Colégio Técnico
Ensino Médio Técnico, Informática · (2019 - 2021)`;

describe("currículo exportado pelo LinkedIn", () => {
  const r = parseResumeText(LINKEDIN);

  it("acha o nome depois da barra lateral e completa o link cortado", () => {
    expect(r.personal).toMatchObject({
      fullName: "Marina Souza Lima",
      headline: "Desenvolvedora Front-end na Escola Horizonte | React",
      city: "Contagem",
      state: "MG",
      linkedinUrl: "https://www.linkedin.com/in/marina-souza-lima-1a2b",
    });
    expect(r.certifications.map((c) => c.name)).toEqual(["React Avançado"]);
  });

  it("repete a empresa em cada cargo, sem misturar com a seguinte", () => {
    expect(r.experiences.map((e) => [e.title, e.organization, e.startDate, e.endDate])).toEqual([
      ["Desenvolvedora Front-end", "Escola Horizonte", "2024-03", ""],
      ["Assistente de Desenvolvimento", "Loja Serra Verde", "2023-02", "2024-02"],
      ["Estagiária de Desenvolvimento", "Loja Serra Verde", "2022-01", "2023-01"],
      ["Atendente", "Padaria do Bairro", "2020-02", "2021-12"],
    ]);
  });

  it("separa o título da área e entende os níveis de idioma", () => {
    expect(r.education.map((e) => [e.level, e.degree, e.course])).toEqual([
      ["GRADUACAO", "Bacharelado", "Ciência da Computação"],
      ["TECNICO", "Ensino Médio Técnico", "Informática"],
    ]);
    expect(r.languages.map((l) => [l.language, l.level, l.levelSource])).toEqual([
      ["pt", "NATIVE", "estimated"],
      ["en", "C1", "estimated"],
      ["es", "B1", "estimated"],
    ]);
  });

  it("uma referência no fim do arquivo não é a pessoa do currículo", () => {
    const text = "EXPERIÊNCIA\nRepositor — Mercado Central | 2020 – 2021\nREFERÊNCIAS\nCarlos Souza\nGerente de loja\n(31) 97777-0000\nIDIOMAS\nInglês: básico";
    expect(parseResumeText(text).personal.fullName).toBe("");
  });
});

describe("modelos com tabela ou colunas", () => {
  it("título à esquerda e conteúdo ao lado", () => {
    const r = parseResumeText("Ana Exemplo\nEXPERIÊNCIA\tVendedora\nLoja Aurora | 03/2022 - 08/2024\nIDIOMAS\tInglês: intermediário");
    expect(r.experiences).toMatchObject([{ title: "Vendedora", organization: "Loja Aurora" }]);
    expect(r.languages).toMatchObject([{ language: "en", level: "B1" }]);
  });

  it("tabela com o rótulo na primeira coluna", () => {
    const r = parseResumeText("Ana Exemplo\nEXPERIÊNCIA\nEmpresa\tLoja Aurora\nCargo\tVendedora\nPeríodo\t03/2022 - 08/2024\nAtividades\tAtendimento ao público");
    expect(r.experiences).toMatchObject([{ title: "Vendedora", organization: "Loja Aurora", startDate: "2022-03", description: "Atendimento ao público" }]);
  });

  it("emissor ou instituição na linha de baixo fica com o item de cima", () => {
    const r = parseResumeText(
      "FORMAÇÃO\nAdministração\tjan. 2022 – dez. 2025\nUniversidade Federal\nTécnico em Logística\tjan. 2019 – dez. 2020\nSENAI\nCERTIFICAÇÕES\nAcessibilidade na Web\tjan. 2024\nW3C Brasil\nReact Avançado\tago. 2023\nAlura\n40 h",
    );
    expect(r.education.map((e) => [e.course, e.institution])).toEqual([
      ["Administração", "Universidade Federal"],
      ["Logística", "SENAI"],
    ]);
    expect(r.certifications).toMatchObject([
      { name: "Acessibilidade na Web", issuer: "W3C Brasil", issueDate: "2024-01", workloadHours: null },
      { name: "React Avançado", issuer: "Alura", issueDate: "2023-08", workloadHours: 40 },
    ]);
  });
});

describe("a linha embaixo do cargo", () => {
  const jobs = (lines: string) =>
    parseResumeText(`Ana Beatriz Teste\nana@example.com\nEXPERIÊNCIA PROFISSIONAL\n${lines}`).experiences.map((e) => ({ title: e.title, organization: e.organization, projectName: e.projectName, client: e.client, location: e.location, technologies: e.technologies.join(", ") }));
  const job = { projectName: "", client: "", location: "", technologies: "" };

  it.each([
    ["a cidade, mesmo sem o estado", "Enfermeira — Clínica Vida Plena\nContagem · jan. 2020 – mar. 2022", { title: "Enfermeira", organization: "Clínica Vida Plena", location: "Contagem" }],
    ["o bairro, a cidade e o estado", "Enfermeira — Clínica Vida Plena\nZona Leste, São Paulo - SP · jan. 2020 – mar. 2022", { title: "Enfermeira", organization: "Clínica Vida Plena", location: "Zona Leste, São Paulo - SP" }],
    ["a empresa, quando em cima está o projeto", "Vendedora — Campanha de Natal\nLoja Aurora · jan. 2020 – mar. 2022", { title: "Vendedora", organization: "Loja Aurora", projectName: "Campanha de Natal" }],
    ["o cliente de quem trabalha por conta própria", "Fotógrafa — Nova identidade visual\nAutônoma · Cliente: Pousada Modelo · Recife · jan. 2020 – mar. 2022", { title: "Fotógrafa", organization: "Autônoma", projectName: "Nova identidade visual", client: "Pousada Modelo", location: "Recife" }],
    ["o programa usado, mesmo desconhecido", "Conferente — Fazenda Santa Rita\njan. 2020 – mar. 2022 · Agrosis Colheita", { title: "Conferente", organization: "Fazenda Santa Rita", technologies: "Agrosis Colheita" }],
    ["o período, quando o nome do projeto tem um ano", "Designer — Reforma da marca 2024\nStartup Verde · Betim · mar. 2022 – jan. 2023", { title: "Designer", organization: "Startup Verde", projectName: "Reforma da marca 2024", location: "Betim" }],
    ["a empresa que termina em abreviação", "Engenheira Civil\tjan. 2020 – mar. 2022\nConstrutora Horizonte S.A.", { title: "Engenheira Civil", organization: "Construtora Horizonte S.A." }],
    ["a empresa que começa em minúscula", "Entregador\tjan. 2020 – mar. 2022\niFood · Belo Horizonte/MG", { title: "Entregador", organization: "iFood", location: "Belo Horizonte/MG" }],
  ])("%s", (_, lines, expected) => {
    expect(jobs(lines)).toEqual([{ ...job, ...expected }]);
  });

  it("o cargo ao lado da data não toma a empresa do anterior", () => {
    expect(jobs("Loja Aurora\nGerente · 2022 – 2024\nPadaria Modelo\nVendedora · 2020 – 2021").map((e) => [e.title, e.organization])).toEqual([["Gerente", "Loja Aurora"], ["Vendedora", "Padaria Modelo"]]);
  });
});

describe("cursos com emissor, horas e endereço em linhas próprias", () => {
  const courses = (lines: string) => parseResumeText(`Ana Beatriz Teste\nana@example.com\nCERTIFICAÇÕES & IDIOMAS\n${lines}`);

  it("cada bloco é um curso, mesmo sem a data ou sem o emissor", () => {
    const r = courses("Excel Avançado\tset. 2022\nUdemy\n40 h · escola.example.com/c/1\nFotografia de Produtos\nInstituto Nuvem\nNR-10\tjun. 2024\nIdiomas: Português (Nativo)");
    expect(r.certifications.map((c) => [c.name, c.issuer, c.issueDate, c.workloadHours])).toEqual([["Excel Avançado", "Udemy", "2022-09", 40], ["Fotografia de Produtos", "Instituto Nuvem", "", null], ["NR-10", "", "2024-06", null]]);
    expect(r.unclassified).toEqual([]);
  });

  it("curso com nome de loja ou de idioma continua sendo curso", () => {
    const r = courses("Photoshop do Zero\tjun. 2020\nConfeitaria Artesanal\nFundação Exemplo\nLibras Básico\nIdiomas: Português (Nativo)");
    expect(r.certifications.map((c) => [c.name, c.issuer])).toEqual([["Photoshop do Zero", ""], ["Confeitaria Artesanal", "Fundação Exemplo"], ["Libras Básico", ""]]);
    expect(r.languages.map((l) => l.language)).toEqual(["pt"]);
  });

  it.each(["Atendimento ao Cliente", "Espanhol Básico", "Scrum Fundamentals Certified", "Curso de Confeitaria"])("%s, embaixo de outro sem emissor, é um curso", (name) => {
    const r = courses(`Marketing Digital\tfev. 2025\n${name}\nSaúde Mental no Trabalho\tmai. 2020\nOrganização Mundial da Saúde\nIdiomas: Português (Nativo)`);
    expect(r.certifications.map((c) => [c.name, c.issuer])).toEqual([["Marketing Digital", ""], [name, ""], ["Saúde Mental no Trabalho", "Organização Mundial da Saúde"]]);
  });

  it("o endereço do certificado não é o nome de uma escola", () => {
    const r = courses("Automação de Marketing\tfev. 2025\nHubSpot\nacademy.example.com/c/3\nRedação Oficial\tmai. 2020\nDescomplica\nescola.example.com/c/4\nIdiomas: Português (Nativo)");
    expect(r.certifications.map((c) => [c.name, c.issuer, c.credentialUrl])).toEqual([["Automação de Marketing", "HubSpot", "academy.example.com/c/3"], ["Redação Oficial", "Descomplica", "escola.example.com/c/4"]]);
  });
});

describe("atividade numa linha", () => {
  it("o traço dentro dos parênteses não separa nada, e um parêntese solto não atrapalha", () => {
    const r = parseResumeText(
      "Ana Beatriz Teste\nana@example.com\nATIVIDADES EXTRACURRICULARES\n• 1) Semana de Tecnologia 2023 — organização do evento (UFMG)\n• Clube de Robótica (fev. 2024 – dez. 2024) — montagem do robô\n• Olimpíada (fase regional — organização",
    );
    expect(r.experiences.map((e) => [e.title, e.description])).toEqual([
      ["1) Semana de Tecnologia 2023", "organização do evento (UFMG)"],
      ["Clube de Robótica", "montagem do robô"],
      ["Olimpíada (fase regional", "organização"],
    ]);
  });
});

describe("formação sem data", () => {
  it("a situação do curso já separa um do outro", () => {
    const r = parseResumeText("Ana Beatriz Teste\nana@example.com\nFORMAÇÃO\nBacharelado em Enfermagem — em curso\nUniversidade Exemplo, Contagem/MG · Cursando atualmente (2º período)\nTécnico em Informática\nEscola Técnica Modelo · concluído em dez. 2022");
    expect(r.education.map((e) => [e.degree, e.course, e.institution, e.city, e.status, e.currentPeriod, e.endDate])).toEqual([
      ["Bacharelado", "Enfermagem", "Universidade Exemplo", "Contagem", "IN_PROGRESS", "2º período", ""],
      ["Técnico", "Informática", "Escola Técnica Modelo", "", "COMPLETED", "", "2022-12"],
    ]);
  });
});

describe("arquivo feito para travar a leitura", () => {
  it.each([
    ["uma palavra de 59 mil letras", "a".repeat(59_000)],
    ["milhares de espaços", `a${" ".repeat(59_000)}b`],
    ["um endereço sem fim", "a.".repeat(29_500)],
  ])("%s", (_, text) => {
    const started = performance.now();
    parseResumeText(text);
    expect(performance.now() - started).toBeLessThan(6_000);
  });

  it("uma linha longa de verdade continua inteira", () => {
    const summary = Array.from({ length: 400 }, (_, i) => `palavra${i}`).join(" ");
    expect(parseResumeText(`Ana Exemplo\nRESUMO\n${summary}\nIDIOMAS\nInglês: básico`).personal.summary).toBe(summary.slice(0, 2500));
  });
});
