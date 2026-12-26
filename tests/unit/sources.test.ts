import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAdzuna, searchAdzuna } from "@/modules/sources/connectors/adzuna";
import { fetchArbeitnow, parseArbeitnow } from "@/modules/sources/connectors/arbeitnow";
import { parseAshby } from "@/modules/sources/connectors/ashby";
import { parseGreenhouse } from "@/modules/sources/connectors/greenhouse";
import { parseHimalayas } from "@/modules/sources/connectors/himalayas";
import { parseJooble, searchJooble } from "@/modules/sources/connectors/jooble";
import { parseLever } from "@/modules/sources/connectors/lever";
import { parseRemotive } from "@/modules/sources/connectors/remotive";
import { detectContract, detectLanguage, detectRequiredLanguages, detectRestrictions, detectSeniority, detectVisaSponsorship } from "@/modules/sources/classify";
import { USER_AGENT } from "@/modules/sources/http";
import { parseLocation } from "@/modules/sources/location";
import { dedupKeyFor, normalizePosting } from "@/modules/sources/normalize";
import { parseSalaryText } from "@/modules/sources/salary";
import { decodeEntities, htmlToText } from "@/modules/sources/text";
import { SourceError, type RawPosting, type SourceKey } from "@/modules/sources/types";

/**
 * As fixtures de tests/fixtures/sources são respostas reais das APIs públicas, reduzidas a poucos
 * itens, com textos cortados e sem contatos. Adzuna e Jooble exigem chave: os exemplos abaixo
 * seguem o formato documentado, com dados fictícios.
 */
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(import.meta.dirname, "../fixtures/sources", name), "utf8"));
const norm = (source: SourceKey, raw: RawPosting) => {
  const p = normalizePosting(source, raw);
  if (!p) throw new Error("vaga descartada");
  return p;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("conectores com respostas gravadas", () => {
  it("Remotive: vaga remota com restrição de países, salário em texto e atribuição", () => {
    const raws = parseRemotive(fixture("remotive.json"));
    expect(raws).toHaveLength(3);
    const lead = norm("remotive", raws[0]!);
    expect(lead).toMatchObject({
      title: "Tech Lead Full-Stack Rails Engineer",
      workMode: "REMOTE",
      remoteScope: ["CA", "US"],
      seniority: "LEAD",
      salaryMin: 170000,
      salaryMax: 200000,
      salaryCurrency: "USD",
      salaryPeriod: "YEAR",
    });
    // A Remotive exige o link para a página da vaga no site dela.
    expect(lead.sourceUrl).toMatch(/^https:\/\/remotive\.com\/remote-jobs\//);

    const worldwide = norm("remotive", raws[1]!);
    expect(worldwide).toMatchObject({ remoteScope: ["WORLDWIDE"], contractType: "FREELANCE", category: "FREELANCE_PJ", salaryPeriod: "MONTH", salaryMin: 3500, salaryMax: 5000 });

    // "German-speaking" no título: alemão exigido, mesmo com o anúncio escrito em inglês.
    const german = norm("remotive", raws[2]!);
    expect(german.remoteScope).toEqual(["EMEA", "EUROPE", "DE"]);
    expect(german.requiredLanguages).toEqual(["de:FLUENT"]);
  });

  it("Arbeitnow: contrato, estágio (Praktikum) e local na Alemanha", () => {
    const { postings, hasNext } = parseArbeitnow(fixture("arbeitnow.json"));
    expect(hasNext).toBe(false);
    const [junior, onsite, intern] = postings.map((r) => norm("arbeitnow", r));
    expect(junior).toMatchObject({ seniority: "JUNIOR", contractType: "PERMANENT", workMode: "REMOTE", countryCodes: ["DE"], language: "de" });
    expect(onsite).toMatchObject({ workMode: null, countryCodes: ["DE"], locationText: "Nuremberg" });
    expect(intern).toMatchObject({ seniority: "INTERN", contractType: "INTERNSHIP", category: "INTERNSHIP" });
  });

  it("Himalayas: salário estruturado, lista de países e vaga em português", () => {
    const [us, multi, br] = parseHimalayas(fixture("himalayas.json")).map((r) => norm("himalayas", r));
    expect(us).toMatchObject({ remoteScope: ["US"], salaryMin: 80000, salaryMax: 105000, salaryCurrency: "USD", seniority: "MID" });
    expect(multi!.remoteScope).toContain("BR");
    expect(multi!.remoteScope).toHaveLength(16);
    expect(br).toMatchObject({ remoteScope: ["BR"], language: "pt", seniority: "JUNIOR" });
  });

  it("Greenhouse, Lever e Ashby: quadros oficiais das empresas", () => {
    const gh = parseGreenhouse(fixture("greenhouse.json"), "GitLab").map((r) => norm("greenhouse", r));
    expect(gh.map((p) => [p.company, p.workMode, p.countryCodes])).toEqual([
      ["GitLab", "REMOTE", ["NL"]],
      ["GitLab", "REMOTE", ["GB"]],
    ]);
    expect(gh[0]!.url).toBe("https://job-boards.greenhouse.io/gitlab/jobs/8985068002");

    const lever = parseLever(fixture("lever.json"), "Palantir").map((r) => norm("lever", r));
    expect(lever.map((p) => [p.workMode, p.countryCodes, p.contractType])).toEqual([
      ["HYBRID", ["SG"], null],
      ["HYBRID", ["GB"], "FIXED_TERM"],
    ]);

    const ashby = parseAshby(fixture("ashby.json"), "Ramp").map((r) => norm("ashby", r));
    expect(ashby[0]).toMatchObject({ workMode: "REMOTE", remoteScope: ["CA"], salaryCurrency: "CAD", salaryMin: 161000 });
    expect(ashby[1]).toMatchObject({ workMode: "HYBRID", countryCodes: ["CA", "US"], title: "Software Engineer, Security, Cloud" });
  });

  it("Adzuna: país da consulta, salário real e salário estimado descartado", () => {
    const json = {
      count: 2,
      results: [
        {
          id: 4100000001,
          title: "<strong>Desenvolvedor</strong> Python Júnior",
          description: "Vaga fictícia para teste do conector.",
          redirect_url: "https://www.adzuna.com.br/land/ad/4100000001?se=x",
          created: "2026-12-18T10:00:00Z",
          company: { display_name: "Empresa Fictícia" },
          location: { display_name: "Belo Horizonte, Minas Gerais", area: ["Brasil", "Minas Gerais", "Belo Horizonte"] },
          salary_min: 48000,
          salary_max: 60000,
          salary_is_predicted: "0",
          contract_type: "permanent",
          contract_time: "full_time",
          category: { label: "Vagas de TI" },
        },
        {
          id: 4100000002,
          title: "Analista de Dados",
          redirect_url: "https://www.adzuna.com.br/land/ad/4100000002",
          salary_min: 70000,
          salary_is_predicted: "1",
        },
      ],
    };
    const [real, predicted] = parseAdzuna(json, "br").map((r) => norm("adzuna", r));
    expect(real).toMatchObject({
      externalId: "br:4100000001",
      title: "Desenvolvedor Python Júnior",
      countryCodes: ["BR"],
      contractType: "CLT",
      salaryMin: 48000,
      salaryCurrency: "BRL",
      salaryPeriod: "YEAR",
    });
    expect(predicted!.salaryMin).toBeNull();
    expect(() => parseAdzuna({ error: "x" }, "br")).toThrow(SourceError);
  });

  it("Adzuna e Jooble: consulta sem dados pessoais, identificação genérica e erros de chave traduzidos", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url.includes("jooble")) return new Response("forbidden", { status: 403 });
        return Response.json({ results: [] });
      }),
    );
    await expect(searchAdzuna({ country: "br", keyword: "desenvolvedor", where: "Belo Horizonte", maxDaysOld: 7 }, { appId: "id-teste", appKey: "chave-teste" })).resolves.toEqual([]);
    const adzuna = new URL(calls[0]!.url);
    expect(adzuna.pathname).toBe("/v1/api/jobs/br/search/1");
    expect(Object.fromEntries(adzuna.searchParams)).toMatchObject({ what: "desenvolvedor", where: "Belo Horizonte", max_days_old: "7" });
    expect((calls[0]!.init.headers as Record<string, string>)["user-agent"]).toBe(USER_AGENT);

    const err = await searchJooble({ keyword: "desenvolvedor", location: "Brasil" }, { apiKey: "chave-teste", host: "br.jooble.org" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect((err as SourceError).kind).toBe("auth");
    expect(calls[1]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({ keywords: "desenvolvedor", location: "Brasil" });
  });

  it("Jooble: país do domínio da chave e salário em texto", () => {
    const json = {
      totalCount: 1,
      jobs: [
        {
          id: -812345678901,
          title: "Estágio em Desenvolvimento",
          location: "São Paulo, SP",
          snippet: "Vaga fictícia de &nbsp;estágio para teste.",
          salary: "R$ 1.800 por mês",
          source: "exemplo.com.br",
          type: "Estágio",
          link: "https://br.jooble.org/desc/-812345678901",
          company: "Empresa Fictícia",
          updated: "2026-12-19T08:30:00.0000000",
        },
      ],
    };
    const [p] = parseJooble(json, "br.jooble.org").map((r) => norm("jooble", r));
    expect(p).toMatchObject({ externalId: "-812345678901", countryCodes: ["BR"], salaryMin: 1800, salaryCurrency: "BRL", salaryPeriod: "MONTH", contractType: "INTERNSHIP" });
  });

  it("Arbeitnow: para de paginar quando encontra vagas já conhecidas", async () => {
    const page = fixture("arbeitnow.json") as { data: unknown[]; links: Record<string, unknown> };
    const withNext = { ...page, links: { ...page.links, next: "https://www.arbeitnow.com/api/job-board-api?page=2" } };
    const fetchMock = vi.fn(async () => Response.json(withNext));
    vi.stubGlobal("fetch", fetchMock);
    const known = new Set(parseArbeitnow(page).postings.map((p) => p.externalId));
    const result = await fetchArbeitnow(async (ids) => ids.some((id) => known.has(id)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.pages).toBe(1);
  });
});

describe("classificação das vagas", () => {
  it("local: países, regiões, modalidade e fusos que não são restrição", () => {
    expect(parseLocation("São Paulo, SP")).toMatchObject({ countryCodes: ["BR"] });
    expect(parseLocation("Lisboa, Portugal (Híbrido)")).toMatchObject({ countryCodes: ["PT"], workMode: "HYBRID" });
    expect(parseLocation("Remote - Europe").regions).toContain("EUROPE");
    expect(parseLocation("Remote - Europe").workMode).toBe("REMOTE");
    expect(parseLocation("Worldwide").regions).toEqual(["WORLDWIDE"]);
    expect(parseLocation("Berlin, Germany").countryCodes).toEqual(["DE"]);
    expect(parseLocation("USA timezones").timezoneOnly).toBe(true);
    // A fonte diz que a vaga é do Brasil: a sigla decide, e a cidade com nome de outro lugar não muda o país.
    for (const place of ["Contagem, MG", "Tangará da Serra, MT", "Nova Lima, MG", "Rosário Oeste - MT", "Alto Paraguai/MT"]) expect(parseLocation(place, "BR").countryCodes).toEqual(["BR"]);
    expect(parseLocation("Lima, Peru", "BR").countryCodes).toEqual(["PE"]);
    expect(parseLocation("Billings, MT").countryCodes).toEqual(["US"]);
  });

  it("cidade com xará em outro país: vale o país escrito ou informado pela fonte", () => {
    const at = (...args: Parameters<typeof parseLocation>) => parseLocation(...args).countryCodes;
    expect(at("San José, Costa Rica")).toEqual(["CR"]);
    expect(at("Valencia, Venezuela")).toEqual(["VE"]);
    expect(at("San Jose, CA")).toEqual(["US"]);
    expect(normalizePosting("adzuna", { externalId: "1", url: "https://example.com/1", title: "Analyst", locationText: "San Jose", countryCodes: ["CR"] })!.countryCodes).toEqual(["CR"]);
    // Um país só suposto não desmente a cidade, e dois lugares no texto continuam sendo dois.
    expect(at("Lisboa", "BR", { assumed: true })).toEqual(["PT"]);
    expect(at("Nova Lima, MG", "BR", { assumed: true })).toEqual(["BR"]);
    expect(at("Berlin; Spain")).toEqual(["DE", "ES"]);
    expect(at("London or Germany")).toEqual(["DE", "GB"]);
  });

  it("emprego efetivo no Brasil é CLT; fora dele, ou remoto, continua efetivo", () => {
    const contract = (raw: Partial<RawPosting>) => normalizePosting("adzuna", { externalId: "1", url: "https://example.com/1", title: "Analista", employmentFields: ["permanent"], ...raw })!.contractType;
    expect(contract({ locationText: "Contagem, MG", countryCodes: ["BR"] })).toBe("CLT");
    expect(contract({ locationText: "Lisboa, Portugal" })).toBe("PERMANENT");
    expect(contract({ locationText: "Brasil", workMode: "REMOTE" })).toBe("PERMANENT");
  });

  it("senioridade, contrato e categoria legal", () => {
    expect(detectSeniority("Estágio em Desenvolvimento")).toBe("INTERN");
    expect(detectSeniority("Jovem Aprendiz - Administrativo")).toBe("APPRENTICE");
    expect(detectSeniority("Senior Backend Engineer")).toBe("SENIOR");
    expect(detectSeniority("Desenvolvedor Pleno")).toBe("MID");
    expect(detectContract(["CLT"], "Analista", null).contractType).toBe("CLT");
    expect(detectContract([], "Desenvolvedor PJ", null).contractType).toBe("PJ");
    expect(detectContract(["Praktikum"], "Praktikum Marketing", "INTERN").contractType).toBe("INTERNSHIP");
  });

  it("idioma do anúncio e idiomas exigidos (cidadania não entra aqui)", () => {
    expect(
      detectLanguage(
        "Estamos contratando pessoa desenvolvedora para atuar com APIs e integração de sistemas em nosso time. Requisitos: experiência com Python e conhecimento em bancos de dados. Benefícios: vale-refeição e plano de saúde.",
      ),
    ).toBe("pt");
    // Texto curto demais: sem palpite.
    expect(detectLanguage("Desenvolvedor Python")).toBeNull();
    expect(detectLanguage("Wir suchen eine engagierte Person für unser Team in Berlin mit Erfahrung in der Softwareentwicklung.")).toBe("de");
    expect(detectRequiredLanguages("Requirements: fluent English and native Italian speaker.")).toEqual(
      expect.arrayContaining([
        { lang: "en", demand: "FLUENT" },
        { lang: "it", demand: "NATIVE" },
      ]),
    );
    expect(detectRequiredLanguages("Sehr gute Deutschkenntnisse in Wort und Schrift")).toEqual([{ lang: "de", demand: "FLUENT" }]);
    expect(detectRequiredLanguages("Customer Success Manager (French-speaking)")).toEqual([{ lang: "fr", demand: "FLUENT" }]);
    expect(detectRequiredLanguages("Inglês fluente é obrigatório.")).toEqual([{ lang: "en", demand: "FLUENT" }]);
    expect(detectRequiredLanguages("Equipe internacional e ambiente bilíngue.")).toEqual([]);
  });

  it("sinais que importam para menores de idade", () => {
    expect(detectRestrictions("Requisitos: ser maior de 18 anos e ter CNH categoria B.")).toEqual(["ADULT_ONLY", "DRIVING"]);
    expect(detectRestrictions("Trabalho em escala noturna, com adicional de periculosidade.")).toEqual(["NIGHT", "HAZARD"]);
    expect(detectRestrictions("Applicants must be 18+ and comfortable with night shifts.")).toEqual(["ADULT_ONLY", "NIGHT"]);
    expect(detectRestrictions("Vaga de estágio em escritório, horário comercial.")).toEqual([]);
    // Estudar à noite não é trabalhar à noite.
    expect(detectRestrictions("Requisitos:\nEstar cursando o ensino médio no turno da noite;\nVontade de aprender.")).toEqual([]);
    expect(detectRestrictions("Cursando Direito, período noturno. Disponibilidade para trabalho noturno.")).toEqual(["NIGHT"]);
    expect(detectRestrictions("Estar cursando técnico e ter disponibilidade para o turno da noite.")).toEqual(["NIGHT"]);
  });

  it("patrocínio de visto: só o que o anúncio diz", () => {
    expect(detectVisaSponsorship("We are unable to sponsor visas for this role.")).toBe(false);
    expect(detectVisaSponsorship("Visa sponsorship available for the right candidate.")).toBe(true);
    expect(detectVisaSponsorship("Join our team in Lisbon.")).toBeNull();
    // Negação antes da expressão: não é oferta de visto (caso real de um anúncio da Remotive).
    expect(detectVisaSponsorship("We do not provide visa assistance, and our cooperation model does not include the benefits of direct hire.")).toBe(false);
    expect(detectVisaSponsorship("Infelizmente não oferecemos apoio com visto.")).toBe(false);
    expect(detectVisaSponsorship("Leider bieten wir keine Visum Unterstützung an.")).toBe(false);
    expect(detectVisaSponsorship("Relocation package and visa support for international hires.")).toBe(true);
  });

  it("salário: faixas em vários formatos, sem inventar o que não está escrito", () => {
    expect(parseSalaryText("R$ 3.000 a R$ 4.500 por mês")).toMatchObject({ min: 3000, max: 4500, currency: "BRL", period: "MONTH" });
    expect(parseSalaryText("$14 - $20/hour")).toMatchObject({ min: 14, max: 20, currency: "USD", period: "HOUR" });
    expect(parseSalaryText("€50k–60k")).toMatchObject({ min: 50000, max: 60000, currency: "EUR", period: "YEAR" });
    expect(parseSalaryText("A combinar")).toMatchObject({ min: null, max: null, text: "A combinar" });
  });
});

describe("texto que vem em HTML", () => {
  it("decodifica letras acentuadas, sinais e códigos", () => {
    expect(decodeEntities("Sele&ccedil;&atilde;o para Est&aacute;gio &ndash; &Uacute;ltima fase &amp; proposta")).toBe("Seleção para Estágio – Última fase & proposta");
    expect(decodeEntities("Stra&szlig;e M&uuml;nchen, 2&ordm; andar, &#231;&#xE3;o")).toBe("Straße München, 2º andar, ção");
    expect(decodeEntities("&AMP; &desconhecida; R&D")).toBe("& &desconhecida; R&D");
  });

  it("vira texto puro, sem estilo nem script", () => {
    expect(htmlToText("<style>p{color:red}</style><p>Ol&aacute;, <b>Ana</b>!</p><script>alert(1)</script><p>At&eacute; logo</p>")).toBe("Olá, Ana!\n\nAté logo");
  });
});

describe("normalização e duplicidade", () => {
  const base: RawPosting = { externalId: "1", url: "https://exemplo.com/vaga/1", title: "Desenvolvedor Python", company: "Empresa Fictícia Ltda.", locationText: "São Paulo, SP" };

  it("a mesma vaga em fontes diferentes tem a mesma chave; sem empresa, a chave é exclusiva", () => {
    const a = norm("remotive", base);
    const b = norm("jooble", { ...base, externalId: "x-99", url: "https://outra.com/99", title: "Desenvolvedor  Python" });
    expect(a.dedupKey).toBe(b.dedupKey);
    const noCompany = { source: "jooble", externalId: "7", company: null, title: "Desenvolvedor Python", countryCodes: ["BR"], workMode: null };
    expect(dedupKeyFor(noCompany)).not.toBe(dedupKeyFor({ ...noCompany, externalId: "8" }));
  });

  it("descarta vagas sem título ou com endereço inválido e nunca guarda HTML", () => {
    expect(normalizePosting("remotive", { ...base, title: "  " })).toBeNull();
    expect(normalizePosting("remotive", { ...base, url: "javascript:alert(1)" })).toBeNull();
    const p = norm("remotive", { ...base, description: "<p>Olá <script>alert(1)</script><b>time</b></p>" });
    expect(p.description).not.toMatch(/<|script|alert/);
  });
});
