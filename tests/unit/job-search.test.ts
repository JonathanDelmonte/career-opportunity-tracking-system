import { describe, expect, it } from "vitest";
import { EMPTY_SEARCH, hasSubject, isBlank, sourceWords, type JobSearch } from "@/modules/job-search/criteria";
import { interpretJobs } from "@/modules/job-search/interpret";
import { indexedJobSearches, outboundJobSearches } from "@/modules/job-search/outbound";
import { jobSearchHref, parseJobParams } from "@/modules/job-search/params";
import { paramsOf } from "@/lib/search-params";
import { areasNamed, interleave, similarTerms, termLanguage } from "@/modules/search/vocabulary";

const HOME = "Juiz de Fora, MG";
/** Só o que a frase preencheu. */
const read = (phrase: string, home: string | null = HOME) => {
  const { criteria, ignored } = interpretJobs(phrase, { home });
  const filled = Object.entries(criteria).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(EMPTY_SEARCH[key as keyof JobSearch]));
  return { ...(Object.fromEntries(filled) as Partial<JobSearch>), ...(ignored.length ? { ignored } : {}) };
};
const NEARBY = { workModes: ["ONSITE", "HYBRID"] };

describe("pesquisa avulsa: a frase vira filtros", () => {
  it("lê o contrato, a área e o lugar", () => {
    expect(read("Estágio em marketing em Juiz de Fora")).toEqual({ areas: ["MARKETING"], contractTypes: ["INTERNSHIP"], cities: [HOME], ...NEARBY });
    expect(read("jovem aprendiz administrativo em São Paulo")).toEqual({ areas: ["MANAGEMENT"], contractTypes: ["APPRENTICESHIP"], cities: ["São Paulo, SP"], ...NEARBY });
    expect(read("vagas em TI, marketing e vendas")).toEqual({ areas: ["SOFTWARE", "DATA", "IT", "MARKETING", "SALES"] });
    expect(read("cargos de liderança em finanças")).toEqual({ areas: ["FINANCE"], seniorities: ["LEAD"] });
    expect(read("vaga efetiva de contador CLT").contractTypes).toEqual(["CLT", "PERMANENT"]);
    expect(read("programa de trainee 2027")).toEqual({ contractTypes: ["TRAINEE"], ignored: ["2027"] });
    expect(read("vaga de emprego")).toEqual({});
  });

  it("uma profissão vira palavras-chave, com o feminino e o inglês", () => {
    expect(read("enfermeiro na Alemanha")).toEqual({ keywords: ["enfermeiro", "nurse", "enfermeira"], countries: ["DE"] });
    expect(read("programador java ou python").keywords!.slice(0, 4)).toEqual(["programador java", "programador python", "java developer", "python developer"]);
    expect(read("auxiliar ou assistente administrativo").keywords!.slice(0, 2)).toEqual(["auxiliar administrativo", "assistente administrativo"]);
    expect(read("engenheiro de minas em Minas Gerais")).toEqual({ keywords: ["engenheiro de minas", "mining engineer", "engenheira de minas"], cities: ["Minas Gerais"], ...NEARBY });
    expect(read("Desenvolvedor .NET").keywords![0]).toBe("desenvolvedor .NET");
    expect(read("C++").keywords).toEqual(["C++"]);
    expect(read("Mercado Livre").keywords).toEqual(["Mercado Livre"]);
  });

  it("estágio e júnior juntos viram níveis, porque contrato e nível se somariam", () => {
    expect(read("estágio ou júnior em dados")).toEqual({ areas: ["DATA"], seniorities: ["INTERN", "JUNIOR"] });
    expect(read("trainee CLT ou júnior")).toEqual({ contractTypes: ["CLT", "TRAINEE"], seniorities: ["TRAINEE", "JUNIOR"] });
    const beginner = ["INTERN", "APPRENTICE", "TRAINEE", "JUNIOR"];
    for (const phrase of ["primeiro emprego", "sem experiência", "vagas que não exigem experiência", "vagas para jovens"]) expect(read(phrase)).toEqual({ seniorities: beginner });
    expect(read("estágio sem experiência")).toEqual({ contractTypes: ["INTERNSHIP"] });
  });

  it("menor de idade leva a aprendizagem e estágio", () => {
    expect(read("vagas para menores de 18 anos")).toEqual({ contractTypes: ["INTERNSHIP", "APPRENTICESHIP"] });
    expect(read("emprego para quem tem 16 anos em Contagem, MG")).toEqual({ contractTypes: ["INTERNSHIP", "APPRENTICESHIP"], cities: ["Contagem, MG"], ...NEARBY });
    expect(read("menor aprendiz")).toEqual({ contractTypes: ["APPRENTICESHIP"] });
  });

  it("remoto não tem cidade: vale o país dela, e a cidade aparece como não usada", () => {
    expect(read("vagas remotas em Juiz de Fora")).toEqual({ workModes: ["REMOTE"], countries: ["BR"], ignored: [HOME] });
    expect(read("designer remoto ou híbrido em Lisboa")).toMatchObject({ workModes: ["HYBRID", "REMOTE"], cities: ["Lisboa, Portugal"] });
    expect(read("vagas que não sejam remotas")).toEqual(NEARBY);
    expect(read("vagas na minha cidade")).toEqual({ cities: [HOME], ...NEARBY });
    expect(read("vagas na minha cidade", null)).toEqual({});
  });

  it("países, regiões e o que fica de fora", () => {
    expect(read("vagas em Portugal, Espanha ou Itália")).toEqual({ countries: ["PT", "ES", "IT"] });
    expect(read("vagas na Europa exceto Portugal")).toEqual({ countries: ["EUROPE"], excludedCountries: ["PT"] });
    expect(read("trabalho no exterior")).toEqual({ excludedCountries: ["BR"] });
    expect(read("vagas no Brasil e no exterior")).toEqual({});
    expect(read("vagas em Portugal e em Santos")).toEqual({ cities: ["Santos, SP"], ...NEARBY, ignored: ["Portugal"] });
    expect(read("vagas remotas de TI que aceitam brasileiros")).toEqual({ areas: ["SOFTWARE", "DATA", "IT"], workModes: ["REMOTE"], countries: ["BR"] });
    expect(read("vagas em Vigia, PA")).toEqual({ cities: ["Vigia, PA"], ...NEARBY });
    expect(read("vigia em Santos").keywords![0]).toBe("vigia");
  });

  it("palavras que a pessoa não quer", () => {
    expect(read("vagas de vendedor sem ser telemarketing").excludedKeywords).toEqual(["telemarketing", "call center"]);
    expect(read("analista de marketing menos estágio").excludedKeywords).toEqual(["estágio", "estagiário", "estagiária", "intern", "internship"]);
  });

  it("idioma do anúncio não é o mesmo que idioma da pessoa", () => {
    expect(read("vagas em inglês de marketing")).toEqual({ areas: ["MARKETING"], languages: ["en"] });
    expect(read("vagas para quem fala português na Europa")).toEqual({ keywords: ["português", "portuguese"], countries: ["EUROPE"] });
    expect(read("professor de inglês em Belo Horizonte").keywords![0]).toBe("professor de inglês");
  });

  it("data da publicação: o menor prazo do formulário que cobre o pedido", () => {
    for (const [phrase, days] of [["de hoje", 3], ["dos últimos 7 dias", 7], ["da última semana", 7], ["dos últimos 10 dias", 14], ["deste mês", 30], ["das últimas 24 horas", 3], ["dos últimos dois meses", 60]] as const)
      expect(read(`vagas de design ${phrase}`), phrase).toEqual({ areas: ["DESIGN"], maxAgeDays: days });
  });

  it("diz o que não sabe filtrar, em vez de fingir que filtrou", () => {
    const cases: [string, string][] = [
      ["vagas de TI com salário acima de 5 mil reais", "com salário acima de 5 mil reais"],
      ["vagas de TI que paguem mais de 3000 por mês", "que paguem mais de 3000 por mês"],
      ["vagas de TI com visto patrocinado", "com visto patrocinado"],
      ["vagas de TI à noite", "à noite"],
      ["vagas de TI com inglês fluente", "com inglês fluente"],
      ["vagas de TI sem exigir inglês", "sem exigir inglês"],
      ["vagas de TI para mulheres", "para mulheres"],
      ["vagas de TI 6 horas", "6 horas"],
      ["vagas de TI que aceitam brasileiros", "que aceitam brasileiros"],
      ["vagas de TI com ensino médio completo", "com ensino médio completo"],
    ];
    for (const [phrase, ignored] of cases) expect(read(phrase), phrase).toEqual({ areas: ["SOFTWARE", "DATA", "IT"], ignored: [ignored] });
    // Palavras parecidas que são assunto da vaga.
    expect(read("bolsas de estudo na França")).toMatchObject({ countries: ["FR"], keywords: expect.arrayContaining(["scholarship"]) });
    expect(read("analista de remuneração").keywords![0]).toBe("analista de remuneração");
    expect(read("gerente de pessoas").keywords![0]).toBe("gerente de pessoas");
  });

  it("meio período é assunto quando não há outro", () => {
    expect(read("vagas de meio período")).toEqual({ keywords: ["meio período", "part time", "meio expediente"] });
    expect(read("vendedor meio período")).toMatchObject({ ignored: ["meio período"] });
  });

  it("nenhuma palavra do vocabulário some ou vira uma cidade", () => {
    for (const role of ["vigia", "florestal", "recepcionista", "caixa", "motorista de caminhão", "pesquisador", "garçom", "auxiliar de cozinha", "técnico em enfermagem", "analista de BI", "ux designer", "product manager"]) {
      const { cities = [], ignored = [], keywords = [], areas = [] } = read(`vaga de ${role}`);
      expect({ cities, ignored, found: keywords.length + areas.length > 0 }, role).toEqual({ cities: [], ignored: [], found: true });
    }
  });
});

describe("palavras parecidas", () => {
  it("traduz a profissão com o complemento, concordando o gênero", () => {
    expect(similarTerms("desenvolvedor python")).toEqual(expect.arrayContaining(["desenvolvedor python", "python developer", "desenvolvedora python"]));
    expect(similarTerms("engenheira química")).toEqual(expect.arrayContaining(["chemical engineer", "engenheiro químico"]));
    expect(similarTerms("data analyst")).toContain("analista de dados");
    expect(similarTerms("vendedor interno")).toContain("vendedora interna");
    // Sem tradução conhecida, não inventa: "atendente bilíngue" fica só em português.
    expect(similarTerms("produtor de queijo artesanal").every((t) => /queijo artesanal$/.test(t))).toBe(true);
  });

  it("junta as listas sem repetir o que uma expressão anterior já acha", () => {
    expect(interleave([["caixa", "operador de caixa"], ["cashier"]])).toEqual(["caixa", "cashier"]);
  });

  it("reconhece o idioma pelo que está nas tabelas e pela grafia", () => {
    expect(["desenvolvedor", "data analyst", "python", "soldador", "ux designer"].map(termLanguage)).toEqual(["pt", "en", null, "pt", null]);
  });

  it("nome de área não é profissão", () => {
    expect(areasNamed("tecnologia")).toEqual(["SOFTWARE", "DATA", "IT"]);
    expect(areasNamed("contador")).toBeNull();
  });
});

describe("palavras que vão às fontes", () => {
  const words = (s: Partial<JobSearch>) => sourceWords({ ...EMPTY_SEARCH, ...s });
  it("sem palavras-chave, usa os nomes da área; com um nível, ele vai junto no mesmo idioma", () => {
    expect(words({ areas: ["MARKETING"], contractTypes: ["INTERNSHIP"] })).toEqual(["estágio marketing", "marketing intern"]);
    expect(words({ keywords: ["desenvolvedor python", "python developer"], seniorities: ["JUNIOR"] })).toEqual(["desenvolvedor python júnior", "junior python developer"]);
    expect(words({ contractTypes: ["INTERNSHIP"] })).toEqual(["estágio", "intern"]);
    expect(words({ keywords: ["python"], contractTypes: ["PJ"] })).toEqual(["python"]);
    expect(words({ areas: ["SOFTWARE"] })).toContain("software developer");
    expect(words({ workModes: ["REMOTE"] })).toEqual([]);
  });
});

describe("endereço da pesquisa", () => {
  const full: JobSearch = {
    keywords: ["analista de dados", "data analyst"],
    excludedKeywords: ["sênior"],
    searchDescription: true,
    areas: ["DATA", "HR"],
    countries: ["PT", "EUROPE"],
    excludedCountries: ["ES"],
    cities: ["Juiz de Fora, MG", "Lisboa, Portugal"],
    workModes: ["ONSITE", "REMOTE"],
    contractTypes: ["CLT", "FIXED_TERM"],
    seniorities: ["JUNIOR", "LEAD"],
    languages: ["pt", "en"],
    maxAgeDays: 14,
  };

  it("vai e volta sem perder nada", () => {
    const href = jobSearchHref({ criteria: full, phrase: "dados; ou BI & afins", uninformed: true, page: 3 });
    expect(href).toMatch(/^\/oportunidades\/pesquisa\?/);
    expect(href).not.toContain(";");
    expect(parseJobParams(paramsOf(href))).toEqual({ criteria: full, phrase: "dados; ou BI & afins", uninformed: true, page: 3 });
    expect(jobSearchHref({})).toBe("/oportunidades/pesquisa");
  });

  it("aceita só valores conhecidos", () => {
    const view = parseJobParams({ area: "dados;inventada", tipo: ["estagio", "xx"], nivel: "Junior", modo: "remoto", pais: "pt;zz;BR-MG;latam", idioma: "pt;xx", dias: "9999", p: "-2" });
    expect(view).toEqual({ criteria: { ...EMPTY_SEARCH, areas: ["DATA"], contractTypes: ["INTERNSHIP"], workModes: ["REMOTE"], countries: ["PT", "LATAM"], languages: ["pt"] }, phrase: "", uninformed: false, page: 1 });
  });

  it("sabe quando não há o que procurar", () => {
    expect([isBlank(EMPTY_SEARCH), isBlank({ ...EMPTY_SEARCH, countries: ["PT"] }), hasSubject({ ...EMPTY_SEARCH, countries: ["PT"] }), hasSubject({ ...EMPTY_SEARCH, areas: ["DATA"] })]).toEqual([true, false, false, true]);
  });
});

describe("a mesma busca em outros sites", () => {
  const search = (phrase: string, more: Partial<JobSearch> = {}): JobSearch => ({ ...interpretJobs(phrase, { home: HOME }).criteria, ...more });
  const params = (links: { label: string; href: string }[], label: string) => Object.fromEntries(new URL(links.find((l) => l.label === label)!.href).searchParams);
  const labels = (links: { label: string }[]) => links.map((l) => l.label);

  it("no Brasil, vão as palavras em português e o lugar", () => {
    const s = search("estágio em marketing em Belo Horizonte");
    const direct = outboundJobSearches(s, "BR");
    expect(labels(direct)).toEqual(["LinkedIn", "Indeed", "Gupy", "Google"]);
    expect(params(direct, "LinkedIn")).toMatchObject({ keywords: "estágio marketing", location: "Belo Horizonte, MG" });
    const indexed = indexedJobSearches(s, "BR");
    expect(labels(indexed)).toEqual(["CIEE e Nube", "Vagas.com, InfoJobs e Catho", "ProgramaThor e Trabalha Brasil"]);
    expect(params(indexed, "CIEE e Nube")).toEqual({ q: "estágio marketing Belo Horizonte site:portal.ciee.org.br OR site:nube.com.br", tbs: "qdr:d30" });
  });

  it("CIEE e Nube só para estágio e aprendizagem", () => {
    expect(labels(indexedJobSearches(search("jovem aprendiz administrativo"), "BR"))).toContain("CIEE e Nube");
    expect(labels(indexedJobSearches(search("contador CLT"), "BR"))).not.toContain("CIEE e Nube");
  });

  it("no exterior, vão o inglês e o nome do país em inglês", () => {
    const s = search("desenvolvedor remoto na Alemanha", { maxAgeDays: 7 });
    expect(params(outboundJobSearches(s, "BR"), "LinkedIn")).toMatchObject({ location: "Germany", f_WT: "2", f_TPR: "r604800" });
    const indexed = indexedJobSearches(s, "BR");
    expect(labels(indexed)).toEqual(["Glassdoor, Wellfound e Eurojobs"]);
    const { q, tbs } = params(indexed, "Glassdoor, Wellfound e Eurojobs");
    expect(q).toMatch(/developer remote Germany site:glassdoor\.com OR site:wellfound\.com OR site:eurojobs\.com$/);
    expect(tbs).toBe("qdr:d7");
  });

  it("voluntariado vai aos sites dele, com mais prazo; junto com outro contrato, vai aos dois", () => {
    const s = search("voluntariado em marketing");
    const indexed = indexedJobSearches(s, "BR");
    expect(labels(indexed)).toEqual(["Atados", "Idealist"]);
    expect(params(indexed, "Atados")).toEqual({ q: "marketing voluntário site:atados.com.br", tbs: "qdr:d365" });
    expect(params(indexed, "Idealist").q).toBe("volunteer marketing Brazil site:idealist.org");
    expect(labels(indexedJobSearches({ ...s, contractTypes: ["VOLUNTEER", "INTERNSHIP"] }, "BR"))).toEqual(["CIEE e Nube", "Vagas.com, InfoJobs e Catho", "ProgramaThor e Trabalha Brasil", "Atados", "Idealist"]);
  });

  it("sem o Brasil, os sites daqui ficam de fora; sem palavras, não há atalho", () => {
    expect(labels(indexedJobSearches(search("contador", { excludedCountries: ["BR"] }), "BR"))).toEqual(["Glassdoor, Wellfound e Eurojobs"]);
    expect(indexedJobSearches(EMPTY_SEARCH, "BR")).toEqual([]);
    expect(outboundJobSearches(EMPTY_SEARCH, "BR")).toEqual([]);
  });
});
