import { describe, expect, it } from "vitest";
import { parseCsv, parseCsvLine, toCsv } from "@/lib/csv";
import { EU_MEMBERS, fromCountryCode3 } from "@/lib/countries";
import { COUNTRY_OPTIONS, hasMercosurRoute, inPlace, MARKET_COUNTRIES, marketGroup, ofPlace, parseMarketCountries, placeName } from "@/modules/market/countries";
import { DATASET_KEYS, MARKET_DATASETS } from "@/modules/market/datasets";
import { foreignerInfo, FOREIGNERS_CHECKED, formatFloor } from "@/modules/market/foreigners";
import { countOf, formatChange, formatCount, formatFact, formatMoney, formatPercent } from "@/modules/market/format";
import { buyingPower, priceLevel, sameBuyingPower } from "@/modules/market/money";
import { OCCUPATIONS, occupationBySlug, occupationFromTitle, occupationInText } from "@/modules/market/occupations";
import { one } from "@/lib/search-params";
import { comparedCountries } from "@/modules/market/params";
import { isoWeek, periodEnd, periodLabel, periodYear, yearBefore } from "@/modules/market/periods";
import { trustOf, weakest } from "@/modules/market/reliability";
import { citations, sourceRefs, sourceText, trustGroups } from "@/modules/market/sources";
import { readyTable, type FactTable } from "@/modules/market/tables";
import { brazilIncomeTax, brazilInss, brazilTaxRate, taxRateAt } from "@/modules/market/tax";
import { technologiesIn, technologyFromSource, technologyGroup } from "@/modules/market/technologies";
import { EU, WORLD, type Fact } from "@/modules/market/types";
import { educationOf, MIN_SAMPLE, vacancyObservations, type VacancyForStats } from "@/modules/market/vacancies";

/** Regras da inteligência de mercado que não dependem do banco nem da rede. */
const NOW = new Date("2026-12-23T15:00:00Z");
const fact = (over: Partial<Fact> & Pick<Fact, "dataset" | "indicator" | "value">): Fact => ({ country: "BR", occupation: "", segment: "", period: "2025", currency: null, sample: null, flag: null, ...over });
/** O espaço que o Intl põe entre a moeda e o número não quebra a linha; para comparar, tanto faz. */
const plain = (s: string) => s.replace(/\u00a0/g, " ");

describe("períodos", () => {
  it("lê ano, trimestre, mês e semana", () => {
    expect(["2025", "2026-Q3", "2026-11", "2026-W07"].map(periodLabel)).toEqual(["2025", "3º tri. de 2026", "nov. de 2026", "semana 7 de 2026"]);
    expect(["2025", "2026-Q3", "2026-02", "2026-W52"].map((p) => periodEnd(p).toISOString().slice(0, 10))).toEqual(["2025-12-31", "2026-09-30", "2026-02-28", "2026-12-27"]);
    expect(["2025", "2026-Q1", "2026-11", "2026-W52"].map(yearBefore)).toEqual(["2024", "2025-Q1", "2025-11", "2025-W52"]);
    expect(periodYear("2026-W01")).toBe(2026);
  });

  it("semana ISO: a virada do ano pertence à semana da quinta-feira", () => {
    const week = (day: string) => isoWeek(new Date(`${day}T12:00:00Z`));
    expect(["2026-12-23", "2026-12-28", "2027-01-01", "2027-01-03", "2027-01-04", "2024-12-30", "2021-01-03"].map(week)).toEqual(["2026-W52", "2026-W53", "2026-W53", "2026-W53", "2027-W01", "2025-W01", "2020-W53"]);
    // O fim da semana cai no domingo dela.
    expect(isoWeek(periodEnd("2026-W53"))).toBe("2026-W53");
  });
});

describe("países", () => {
  it("separa os cinco mercados e junta o resto", () => {
    expect(["BR", "PT", EU, "US", "CA", "GB", "CH", "JP"].map(marketGroup)).toEqual(["BR", "EU", "EU", "US", "CA", "GB", "OTHER", "OTHER"]);
    expect(EU_MEMBERS.every((code) => MARKET_COUNTRIES.some((c) => c.code === code))).toBe(true);
    expect(new Set(MARKET_COUNTRIES.map((c) => c.code)).size).toBe(MARKET_COUNTRIES.length);
    expect(COUNTRY_OPTIONS[0]).toEqual({ value: EU, label: "União Europeia" });
  });

  it("escreve o país com a preposição certa", () => {
    expect(["BR", "PT", "US", "JP", "DE", "NL", EU, WORLD].map(inPlace)).toEqual(["no Brasil", "em Portugal", "nos Estados Unidos", "no Japão", "na Alemanha", "nos Países Baixos", "na União Europeia", "no mundo"]);
    expect(["BR", "PT", "US", "JP", "DE", "NL"].map(ofPlace)).toEqual(["do Brasil", "de Portugal", "dos Estados Unidos", "do Japão", "da Alemanha", "dos Países Baixos"]);
    // Todo país acompanhado tem nome próprio, e não o código.
    for (const c of MARKET_COUNTRIES) expect(placeName(c.code)).not.toBe(c.code);
  });

  it("aceita do endereço só o que as fontes acompanham", () => {
    expect(parseMarketCountries([" br", "PT", "pt", "ZZ", "AF", ""])).toEqual(["BR", "PT"]);
    expect(comparedCountries("pt,EU,br,PT,xx")).toEqual(["PT", EU, "BR"]);
    expect(comparedCountries("BR,PT,US,CA,GB,DE,FR,ES")).toHaveLength(6);
    expect(comparedCountries("")).toEqual(["BR", EU, "US", "CA", "GB"]);
    expect(one({ ver: ["a", "b"], x: "1" }, "ver")).toBe("a");
  });

  it("converte os códigos de três letras das fontes internacionais", () => {
    expect(["BRA", "GBR", "GRC", "DEU", "ZZZ", ""].map((c) => fromCountryCode3(c))).toEqual(["BR", "GB", "GR", "DE", null, null].map((c) => c ?? expect.toSatisfy((v: unknown) => !v)));
  });
});

describe("catálogo", () => {
  it("toda fonte tem casa, licença, endereço, intervalo e explicação", () => {
    for (const key of DATASET_KEYS) {
      const d = MARKET_DATASETS[key];
      // As contas do próprio Farol são explicadas na página de fontes.
      for (const url of [d.url, d.licenseUrl]) expect(url, key).toMatch(d.mode === "own" ? /^\/inteligencia\/fontes#/ : /^https:\/\//);
      for (const text of [d.label, d.provider, d.uses, d.attribution, d.license]) expect(text, key).toBeTruthy();
      expect(d.everyDays, key).toBeGreaterThan(0);
    }
  });

  it("toda profissão tem código oficial ou pesquisa, e a explicação do que o código junta", () => {
    expect(new Set(OCCUPATIONS.map((o) => o.slug)).size).toBe(OCCUPATIONS.length);
    for (const o of OCCUPATIONS) expect(Boolean(o.us ?? o.gb ?? o.ca ?? o.br) || o.survey.length > 0, o.slug).toBe(true);
    expect(occupationBySlug("desenvolvimento-de-software")?.notes?.CA).toContain("engenheiros de software");
    expect(occupationInText(occupationBySlug("ciencia-de-dados")!)).toBe("ciência de dados e IA");
    expect(occupationBySlug("medicina")).toBeUndefined();
  });

  it("vistos: cada caminho tem página oficial, e onde o Cartão Azul não vale ele não aparece", () => {
    expect(FOREIGNERS_CHECKED).toMatch(/^20\d\d-\d\d-\d\d$/);
    for (const { code } of MARKET_COUNTRIES)
      for (const route of foreignerInfo(code)?.routes ?? []) {
        expect(route.url, code).toMatch(/^https:\/\//);
        expect(route.source, code).toBeTruthy();
        for (const floor of route.floors) expect(plain(formatFloor(floor)), code).toMatch(/\d por (ano|mês)$/);
      }
    const names = (code: string) => (foreignerInfo(code)?.routes ?? []).map((r) => r.name);
    expect(names("ES")).toContain("Cartão Azul da União Europeia");
    for (const code of ["DK", "IE"]) expect(names(code)).not.toContain("Cartão Azul da União Europeia");
    expect(["AR", "UY", "CL"].every(hasMercosurRoute)).toBe(true);
    expect(["US", "PT", "MX"].some(hasMercosurRoute)).toBe(false);
  });
});

describe("profissão pelo título da vaga", () => {
  it.each([
    ["Senior Backend Engineer (Go)", "desenvolvimento-de-software"],
    ["Desenvolvedora Full Stack Pleno", "desenvolvimento-de-software"],
    ["Softwareentwickler (m/w/d) Java", "desenvolvimento-de-software"],
    ["React Developer", "desenvolvimento-web"],
    ["Pessoa Desenvolvedora Front-End", "desenvolvimento-web"],
    ["Machine Learning Engineer", "ciencia-de-dados"],
    ["Cientista de Dados Júnior", "ciencia-de-dados"],
    ["Analista de Dados", "analise-de-dados"],
    ["Data Engineering Manager", "gestao-de-ti"],
    ["Data Engineer", "engenharia-de-dados"],
    ["Site Reliability Engineer", "infraestrutura-e-nuvem"],
    ["Information Security Analyst", "seguranca-da-informacao"],
    ["QA Automation Engineer", "qualidade-de-software"],
    ["IT Support Specialist", "suporte-tecnico"],
    ["Analista de Suporte Técnico", "suporte-tecnico"],
    ["Technical Product Manager", "gestao-de-projetos-de-ti"],
    ["Embedded Firmware Engineer", "sistemas-embarcados"],
    ["UX Designer", "design-digital"],
    ["SAP Consultant", "analise-de-sistemas"],
  ])("%s", (title, slug) => {
    expect(occupationFromTitle(title)?.slug).toBe(slug);
  });

  it.each(["Property Developer", "Business Development Manager", "Cloud Sales Executive", "Mechanical Design Engineer", "Enfermeira", "Technical Recruiter", "Marketing Specialist", "Developer Advocate"])("não é de tecnologia: %s", (title) => {
    expect(occupationFromTitle(title)).toBeNull();
  });

  it("título sem área vale pelas tecnologias que cita", () => {
    expect(occupationFromTitle("Product Engineer (TypeScript, React)")?.slug).toBe("desenvolvimento-de-software");
    expect(occupationFromTitle("Product Engineer")).toBeNull();
  });
});

describe("tecnologias no texto", () => {
  it("vale a grafia mais longa, e cada uma conta uma vez", () => {
    expect(technologiesIn("React Native, React.js, ReactJS e React")).toEqual(["React Native", "React"]);
    expect(technologiesIn("Google Cloud Platform (GCP), amazon web services e k8s")).toEqual(["Google Cloud", "AWS", "Kubernetes"]);
    expect(technologiesIn("C#, C++, .NET Core, ASP.NET e Node.js.")).toEqual(["C#", "C++", ".NET", "Node.js"]);
  });

  it("palavra comum só conta com a inicial maiúscula", () => {
    expect(technologiesIn("We react swiftly to express concerns; rust and flask are words, you excel at it")).toEqual([]);
    expect(technologiesIn("Swift, Rust, Flask, Excel")).toEqual(["Swift", "Rust", "Flask", "Excel"]);
  });

  it("Go e R só contam em lista de tecnologias", () => {
    expect(technologiesIn("Python, Go and Java")).toEqual(expect.arrayContaining(["Python", "Java", "Go"]));
    expect(technologiesIn("SQL/R")).toEqual(expect.arrayContaining(["SQL", "R"]));
    expect(technologiesIn("Go to market strategy. R&D team. We go further")).toEqual([]);
  });

  it("frases coladas e pontuação não escondem a tecnologia", () => {
    expect(technologiesIn("Strong Python.Experience with Docker.")).toEqual(["Python", "Docker"]);
  });

  it("nomes das pesquisas viram os mesmos das vagas", () => {
    expect(["Amazon Web Services (AWS)", "Bash/Shell (all shells)", "Microsoft Azure", "PostgreSQL", "Microsoft Playwright", "Microsoft Teams", "Other"].map(technologyFromSource)).toEqual(["AWS", "Bash/Shell", "Azure", "PostgreSQL", "Playwright", "Microsoft Teams", null]);
    expect([technologyGroup("Python"), technologyGroup("AWS"), technologyGroup("Inexistente")]).toEqual(["language", "cloud", undefined]);
  });
});

describe("indicadores das vagas lidas pelo Farol", () => {
  const vacancy = (over: Partial<VacancyForStats> = {}): VacancyForStats => ({
    title: "Backend Engineer",
    company: "Empresa Exemplo",
    countryCodes: ["DE"],
    remoteScope: [],
    workMode: "ONSITE",
    seniority: "SENIOR",
    language: "en",
    requiredLanguages: [],
    visaSponsorship: null,
    tags: [],
    description: "Python and Docker.",
    ...over,
  });
  const many = (n: number, over: Partial<VacancyForStats> = {}) => Array.from({ length: n }, () => vacancy(over));

  it("percentuais com a amostra, só de vagas de tecnologia", async () => {
    const out = await vacancyObservations([...many(20), ...many(10, { language: "de", requiredLanguages: ["de:B2", "de:C1"], description: "Java. Abgeschlossenes Studium oder vergleichbare Erfahrung." }), vacancy({ title: "Enfermeira" })], "2026-W52");
    const get = (segment: string, country = WORLD) => out.find((o) => o.indicator === "farol.share" && o.country === country && !o.occupation && o.segment === segment);
    expect(out.find((o) => o.indicator === "farol.open" && o.country === WORLD && !o.occupation)?.value).toBe(30);
    expect(get("tech:Python")).toMatchObject({ value: 66.7, sample: 30, period: "2026-W52" });
    expect(get("ad:en", "DE")).toMatchObject({ value: 66.7, sample: 30 });
    // Dois níveis do mesmo idioma são uma exigência só.
    expect(get("language:de")?.value).toBe(33.3);
    expect(get("education:equivalent")?.value).toBe(33.3);
    expect(get("education:none")?.value).toBe(66.7);
    expect(out.find((o) => o.indicator === "farol.company")).toMatchObject({ segment: "Empresa Exemplo", value: 30, sample: 30 });
  });

  it("recorte pequeno tem contagem, mas não percentual", async () => {
    const out = await vacancyObservations(many(MIN_SAMPLE - 1), "2026-W52");
    expect(out.map((o) => o.indicator).filter((i) => i === "farol.share")).toEqual([]);
    expect(out.find((o) => o.country === "DE" && o.occupation === "desenvolvimento-de-software")?.value).toBe(MIN_SAMPLE - 1);
  });

  it("remota que aceita o Brasil: mundial, América Latina ou o país", async () => {
    const remote = (remoteScope: string[]) => many(10, { workMode: "REMOTE", remoteScope, countryCodes: [] });
    const out = await vacancyObservations([...remote(["WORLDWIDE"]), ...remote(["LATAM"]), ...remote(["BR"]), ...remote(["US"]), ...remote([])], "2026-W52");
    expect(out.find((o) => o.segment === "remote:BR" && !o.occupation)?.value).toBe(60);
    // País fora da lista e vaga repetida no mesmo país não inflam a conta.
    const twice = await vacancyObservations(many(5, { countryCodes: ["PT", "PT", "AF"] }), "2026-W52");
    expect(twice.filter((o) => o.indicator === "farol.open" && !o.occupation).map((o) => [o.country, o.value])).toEqual([[WORLD, 5], ["PT", 5]]);
  });

  it("nenhuma vaga ainda: a contagem é zero, sem percentual inventado", async () => {
    expect(await vacancyObservations([], "2026-W52")).toEqual([{ indicator: "farol.open", country: WORLD, occupation: undefined, period: "2026-W52", value: 0 }]);
  });

  it.each([
    ["Bachelor's degree in Computer Science required", "degree"],
    ["Bachelor degree or equivalent experience", "equivalent"],
    ["Ensino superior completo em TI", "degree"],
    ["Abgeschlossenes Studium oder eine vergleichbare Ausbildung", "equivalent"],
    ["Degree not required; university degree is a plus", "equivalent"],
    ["Experiência com Python", "none"],
  ])("diploma: %s → %s", (text, want) => {
    expect(educationOf(text)).toBe(want);
  });
});

describe("imposto", () => {
  it("Brasil 2026: INSS por faixas, com teto", () => {
    // 1.621,00 × 7,5% + (2.902,84 − 1.621,00) × 9% + (3.000 − 2.902,84) × 12%
    expect(brazilInss(3000)).toBeCloseTo(121.58 + 115.37 + 11.66, 1);
    expect(brazilInss(20_000)).toBe(brazilInss(8475.55));
    expect(brazilInss(0)).toBe(0);
  });

  it("Brasil 2026: isento até R$ 5.000, desconto que diminui até R$ 7.350 e tabela cheia depois", () => {
    expect(brazilIncomeTax(5000)).toBe(0);
    const at = (v: number) => brazilIncomeTax(v);
    expect(at(6000)).toBeGreaterThan(0);
    expect(at(7349)).toBeLessThan(at(7351));
    // 10.000 − INSS do teto, na faixa de 27,5%.
    const base = 10_000 - brazilInss(10_000);
    expect(at(10_000)).toBeCloseTo(base * 0.275 - 908.73, 1);
    // A alíquota média nunca cai quando o salário sobe.
    const rates = Array.from({ length: 60 }, (_, i) => brazilTaxRate((i + 1) * 1000 * 13));
    for (let i = 1; i < rates.length; i++) expect(rates[i]! + 1e-6).toBeGreaterThanOrEqual(rates[i - 1]!);
    expect(brazilTaxRate(0)).toBe(0);
  });

  const points = [
    { gross: 24_000, rate: 25 },
    { gross: 16_000, rate: 21 },
    { gross: 40_000, rate: 32 },
  ];

  it("entre dois pontos da fonte, a alíquota é proporcional", () => {
    expect(taxRateAt(points, 24_000)).toEqual({ rate: 25, outside: false });
    expect(taxRateAt(points, 20_000)!.rate).toBeCloseTo(23, 6);
    expect(taxRateAt(points, 32_000)!.rate).toBeCloseTo(28.5, 6);
  });

  it("fora da faixa, avisa: embaixo repete a alíquota, em cima segue o último trecho", () => {
    expect(taxRateAt(points, 10_000)).toEqual({ rate: 21, outside: true });
    expect(taxRateAt(points, 15_000)).toEqual({ rate: 21, outside: false });
    // Até 40 mil paga 12.800; o que passa paga (12.800 − 6.000) / 16.000 = 42,5%.
    expect(taxRateAt(points, 80_000)).toEqual({ rate: ((12_800 + 40_000 * 0.425) / 80_000) * 100, outside: true });
    expect(taxRateAt([], 30_000)).toBeNull();
    expect(taxRateAt(points, 0)).toBeNull();
  });
});

describe("poder de compra", () => {
  const prices = (ppp: number, fx: number) => ({ ppp: fact({ dataset: "worldbank", indicator: "price.ppp", value: ppp }), fx: fact({ dataset: "worldbank", indicator: "price.fx", value: fx }) });

  it("tira o imposto e troca pela paridade, não pelo câmbio", () => {
    const pay = buyingPower(100_000, prices(0.7, 0.9), { rateAt: () => 30 })!;
    expect(pay).toMatchObject({ gross: 90_000, taxRate: 30, taxOutside: false });
    expect(pay.net).toBeCloseTo(63_000, 6);
    expect(pay.netReal).toBeCloseTo(90_000, 6);
    expect(priceLevel(prices(0.7, 0.9))).toBeCloseTo(77.8, 1);
    expect(sameBuyingPower(5000, prices(0.7, 0.9), prices(2.6, 5.6))).toBeCloseTo(18_571.4, 1);
    expect(buyingPower(100_000, prices(0.7, 0.9), { points: [] })).toBeNull();
  });
});

describe("números em português", () => {
  it("contagens, variações e dinheiro", () => {
    expect([834, 9999, 12_345, 834_771, 1_100_000, 5_400_000].map(formatCount)).toEqual(["834", "9.999", "12,3 mil", "835 mil", "1,1 milhão", "5,4 milhões"]);
    expect([countOf(1_100_000, "profissionais"), countOf(12_345, "vagas"), countOf(900, "vagas")]).toEqual(["1,1 milhão de profissionais", "12,3 mil vagas", "900 vagas"]);
    // O sinal de menos tipográfico, da largura do "+".
    expect([formatChange(24.12), formatChange(-3), formatChange(0), formatPercent(-6.2)]).toEqual(["+24,1%", "−3%", "0%", "−6,2%"]);
    expect(plain(formatMoney(135_980, "USD"))).toBe("US$ 135.980");
    expect(plain(formatFact(fact({ dataset: "statcan_vacancies", indicator: "salary.offered_hour", value: 46.4, currency: "CAD" })))).toBe("CA$ 46,40 por hora");
    expect(formatFact(fact({ dataset: "eurostat_ads", indicator: "ads.tech_change", value: -55.1 }))).toBe("−55,1%");
  });
});

describe("confiança", () => {
  const trust = (over: Partial<Fact> & Pick<Fact, "dataset" | "indicator">) => trustOf(fact({ value: 1, ...over }), NOW);

  it("parte do tipo de fonte", () => {
    expect(trust({ dataset: "ilostat", indicator: "tech.employed" })).toEqual({ level: "high", reasons: ["estatística oficial"] });
    expect(trust({ dataset: "so_salaries", indicator: "salary.survey_usd", sample: 4000 }).level).toBe("medium");
    expect(trust({ dataset: "indeed_ai", indicator: "postings.ai_share", period: "2026-11" }).level).toBe("medium");
    expect(trust({ dataset: "farol_vacancies", indicator: "farol.share", period: "2026-W52", sample: 299 }).level).toBe("low");
    expect(trust({ dataset: "farol_vacancies", indicator: "farol.share", period: "2026-W52", sample: 300 }).level).toBe("medium");
  });

  it("desce pela amostra, pela idade e pelas ressalvas da fonte, e diz o motivo", () => {
    expect(trust({ dataset: "so_salaries", indicator: "salary.survey_usd", sample: 49 })).toMatchObject({ level: "low", reasons: ["pesquisa voluntária, não representa todo o mercado", "só 49 respostas"] });
    expect(trust({ dataset: "so_salaries", indicator: "salary.survey_usd", sample: 80 }).level).toBe("low");
    expect(trust({ dataset: "eurostat_earnings", indicator: "salary.sector_year", period: "2022" })).toEqual({ level: "medium", reasons: ["estatística oficial", "dado de 2022"] });
    expect(trust({ dataset: "ilostat", indicator: "tech.employed", flag: "unreliable" }).level).toBe("low");
    expect(trust({ dataset: "eurostat_ict", indicator: "tech.share", flag: "estimated" }).level).toBe("medium");
    // Provisório e quebra na série são avisos, não defeitos do número.
    expect(trust({ dataset: "eurostat_vacancies", indicator: "vacancies.tech_rate", flag: "provisional" })).toEqual({ level: "high", reasons: ["estatística oficial", "dado provisório"] });
  });

  it("projeção não é medição, mas o salário da mesma fonte é", () => {
    expect(trust({ dataset: "bls", indicator: "jobs.growth", period: "2035" }).reasons).toContain("projeção, não medição");
    expect(trust({ dataset: "bls", indicator: "salary.year" }).level).toBe("high");
  });

  it("de vários números, vale o mais fraco", () => {
    expect(weakest([])).toBeNull();
    expect(weakest([{ level: "high", reasons: [] }, { level: "low", reasons: ["só 12 respostas"] }, { level: "medium", reasons: [] }])).toEqual({ level: "low", reasons: ["só 12 respostas"] });
  });
});

describe("fontes de um quadro", () => {
  const facts = [
    fact({ dataset: "so_salaries", indicator: "salary.survey_usd", value: 60_000, sample: 453, country: "BR" }),
    fact({ dataset: "so_salaries", indicator: "salary.survey_usd", value: 150_000, sample: 4114, country: "US" }),
    fact({ dataset: "ilostat", indicator: "tech.employed", value: 1, period: "2018" }),
    fact({ dataset: "ilostat", indicator: "tech.employed", value: 2, period: "2025" }),
  ];

  it("uma linha por fonte, com o período, a amostra e a confiança", () => {
    const refs = sourceRefs(facts, NOW);
    expect(refs.map((r) => [r.dataset, r.period, r.sample, r.trust.level])).toEqual([["so_salaries", "2025", "de 453 a 4.114 respostas", "medium"], ["ilostat", "2018 a 2025", null, "high"]]);
    expect(sourceText(refs[1]!)).toMatch(/, 2018 a 2025$/);
    expect(citations([...refs, refs[0]!])).toHaveLength(2);
    expect(sourceRefs([fact({ dataset: "removida", indicator: "x", value: 1 })], NOW)).toEqual([]);
    expect(trustGroups(refs).map((g) => [g.best, g.worst])).toEqual([["high", "high"], ["medium", "medium"]]);
  });

  it("o quadro pronto guarda textos e fontes, sem os dados de origem", () => {
    const table: FactTable = { columns: [{ code: "BR", name: "Brasil" }, { code: "PT", name: "Portugal" }], sections: [{ key: "s", title: "Seção", rows: [{ key: "r", label: "Linha", cells: [{ text: "60 mil", value: 60_000, detail: "2025", facts: [facts[0]!] }, null] }] }] };
    const ready = readyTable(table, NOW);
    expect(ready.sections[0]!.rows[0]).toMatchObject({ cells: [{ text: "60 mil", value: 60_000, detail: "2025" }, null], trust: { level: "medium" } });
    expect(JSON.stringify(ready)).not.toContain('"facts"');
    expect(ready.sources.map((s) => s.dataset)).toEqual(["so_salaries"]);
  });
});

describe("CSV", () => {
  it("lê aspas, vírgulas dentro delas e a marca de UTF-8", () => {
    expect(parseCsvLine('a,"b, ""c""",,d')).toEqual(["a", 'b, "c"', "", "d"]);
    expect(parseCsv("\uFEFFx;y\r\n1;2\r\n\r\n3", ";")).toEqual([{ x: "1", y: "2" }, { x: "3", y: "" }]);
    expect(parseCsv("")).toEqual([]);
  });

  it("escreve para o Excel em português, sem deixar texto virar fórmula", () => {
    const csv = toCsv(["Item", "Número"], [["Salário; bruto", 1234.5], ['=HYPERLINK("x")', null], ["+24%", 24], ["linha\nquebrada", undefined]]);
    expect(csv.startsWith("\uFEFFItem;Número\r\n")).toBe(true);
    expect(csv).toContain('"Salário; bruto";1234,5\r\n');
    expect(csv).toContain(`"'=HYPERLINK(""x"")";\r\n`);
    expect(csv).toContain("'+24%;24\r\n");
    expect(csv).toContain('"linha\nquebrada";\r\n');
  });
});
