import { describe, expect, it } from "vitest";
import type { LanguageLevel } from "@/generated/prisma/client";
import { deriveWorkRights } from "@/modules/eligibility/work-rights";
import { MARKET_COUNTRIES, marketCountry } from "@/modules/market/countries";
import { COMPONENT_KEYS, DEFAULT_WEIGHTS, percentile, rankCountries, readWeights, weightsSchema, type ComponentKey, type CountryFacts, type RankingProfile, type Weights } from "@/modules/market/ranking";
import type { Fact } from "@/modules/market/types";

/** Nota de países com números inventados e fáceis de conferir à mão. */
const NOW = new Date("2026-12-23T15:00:00Z");
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const fact = (country: string, over: Partial<Fact> & Pick<Fact, "indicator" | "value">): Fact => ({ dataset: "worldbank", country, occupation: "", segment: "", period: "2025", currency: null, sample: null, flag: null, ...over });

interface Numbers {
  pay?: number | null;
  sample?: number;
  /** Nível de preços em relação aos Estados Unidos: 1 é igual. */
  prices?: number;
  tax?: number | null;
  /** Milhares de profissionais de tecnologia, sobre 1 milhão de ocupados, e quantos eram três anos antes. */
  tech?: number | null;
  before?: number | null;
  idle?: number | null;
  english?: [share: number, sample: number];
}

function country(code: string, n: Numbers = {}): CountryFacts {
  const { pay = 100_000, sample = 500, prices = 1, tax = 30, tech = 50, before = 40, idle = 5, english } = n;
  const employed = (value: number, period: string) => fact(code, { dataset: "ilostat", indicator: "tech.employed", segment: "professionals", value: value * 1000, period });
  return {
    country: marketCountry(code)!,
    pay: pay === null ? null : fact(code, { dataset: "so_salaries", indicator: "salary.survey_usd", segment: "p50", value: pay, currency: "USD", sample }),
    ppp: fact(code, { indicator: "price.ppp", value: prices }),
    fx: fact(code, { indicator: "price.fx", value: 1 }),
    taxRates: tax === null ? [] : [fact(code, { dataset: "oecd_tax", indicator: "tax.net_rate", segment: "aw100", value: tax })],
    taxWages: tax === null ? [] : [fact(code, { dataset: "oecd_tax", indicator: "tax.gross_wage", segment: "aw100", value: 100_000 })],
    techEmployed: tech === null ? null : employed(tech, "2025"),
    employed: tech === null ? null : fact(code, { dataset: "ilostat", indicator: "labour.employed", value: 1_000_000 }),
    growth: tech === null || before === null ? null : { from: employed(before, "2022"), to: employed(tech, "2025") },
    unemployment: idle === null ? null : fact(code, { indicator: "labour.unemployment", value: idle }),
    englishAds: english ? fact(code, { dataset: "farol_vacancies", indicator: "farol.share", segment: "ad:en", value: english[0], sample: english[1], period: "2026-W52" }) : null,
  };
}

const person = (languages: Record<string, LanguageLevel>, nationalities: string[] = ["BR"], residence: string | null = "BR"): RankingProfile => ({
  languages: Object.entries(languages).map(([language, level]) => ({ language, level })),
  rights: nationalities.length ? deriveWorkRights(nationalities.map((countryCode) => ({ countryCode }))) : null,
  residence,
});
const only = (key: ComponentKey): Weights => ({ ...(Object.fromEntries(COMPONENT_KEYS.map((k) => [k, 0])) as Weights), [key]: 1 });
const rank = (all: CountryFacts[], profile: RankingProfile, weights: Weights = DEFAULT_WEIGHTS) => {
  const rows = rankCountries(all, profile, weights, NOW);
  return { rows, get: (code: string) => rows.find((r) => r.code === code)!, part: (code: string, key: ComponentKey) => rows.find((r) => r.code === code)!.components.find((c) => c.key === key)! };
};

const ANA = person({ pt: "NATIVE", en: "B1" });

describe("posição entre os países", () => {
  it("de 0 a 100, com empate dividindo o lugar", () => {
    expect([1, 2, 3, 4, 5].map((v) => percentile(v, [1, 2, 3, 4, 5]))).toEqual([0, 25, 50, 75, 100]);
    expect(percentile(2, [1, 2, 2, 3])).toBe(50);
    // Um país só não é melhor nem pior que ninguém.
    expect(percentile(7, [7])).toBe(50);
  });
});

describe("pesos", () => {
  it("de 0 a 5, com pelo menos um acima de zero", () => {
    expect(weightsSchema.safeParse({ pay: "5", demand: "0", competition: "1", language: "2", rights: "3" }).data).toEqual({ pay: 5, demand: 0, competition: 1, language: 2, rights: 3 });
    const zero = weightsSchema.safeParse(Object.fromEntries(COMPONENT_KEYS.map((k) => [k, 0])));
    expect(zero.success).toBe(false);
    expect(zero.error?.issues[0]?.message).toBe("Pelo menos um item precisa ter peso.");
    for (const pay of [6, -1, 1.5, "muito"]) expect(weightsSchema.safeParse({ ...DEFAULT_WEIGHTS, pay }).success, String(pay)).toBe(false);
  });

  it("o que não dá para ler vira o padrão", () => {
    for (const raw of [null, undefined, "x", { pay: 9 }, { pay: 1 }]) expect(readWeights(raw)).toEqual(DEFAULT_WEIGHTS);
  });
});

describe("nota do país", () => {
  // Salário líquido real: BR usa as tabelas brasileiras; os outros, 30% de imposto.
  const world = [
    country("BR", { pay: 40_000, prices: 0.5, tech: 10, before: 10, idle: 8 }),
    country("US", { pay: 160_000, tech: 40, before: 38, idle: 4 }),
    country("PT", { pay: 60_000, prices: 0.75, tech: 50, before: 38, idle: 6, english: [40, 100] }),
    country("DE", { pay: 100_000, prices: 0.9, tech: 45, before: 40, idle: 3, english: [60, 300] }),
    country("AR", { pay: 40_000, prices: 0.6, tech: 20, before: 19, idle: 7, english: [50, 100] }),
  ];

  it("é a média das partes com os pesos, e dá para refazer a conta", () => {
    const { rows } = rank(world, ANA);
    for (const r of rows) {
      const total = r.components.reduce((n, c) => n + c.score! * DEFAULT_WEIGHTS[c.key], 0);
      expect(r.score, r.code).toBe(Math.round(total / 12));
      expect(r.components.map((c) => c.key)).toEqual(COMPONENT_KEYS);
    }
    expect(rows.map((r) => r.position)).toEqual([1, 2, 3, 4, 5]);
    expect(rows[0]!.code).toBe("BR");
    expect(rows.find((r) => r.home)?.code).toBe("BR");
  });

  it("não é o ranking do maior salário nominal: imposto e preço mudam a ordem", () => {
    const { rows, part } = rank(world, ANA, only("pay"));
    expect(rows.map((r) => r.code)).toEqual(["US", "DE", "BR", "PT", "AR"]);
    // Portugal declara mais que o Brasil, mas compra menos.
    expect(world[2]!.pay!.value).toBeGreaterThan(world[0]!.pay!.value);
    expect(plain(part("US", "pay").headline)).toBe("Compra como R$ 4.667 por mês no Brasil");
    expect(part("US", "pay").details.map(plain)).toEqual(["O maior entre 5 países.", "Mediana declarada de US$ 160.000 por ano, em 500 respostas de tecnologia.", "Imposto e contribuição de 30%, para uma pessoa solteira. O salário passa da faixa que a fonte calcula, então a alíquota é uma projeção.", "Preços no nível dos Estados Unidos.", "Sobram US$ 9.333 por mês."]);
    expect(part("BR", "pay").details.join(" ")).toContain("tabelas do INSS e do Imposto de Renda de 2026");
  });

  it("demanda junta tamanho e crescimento; sem série comparável, vale o tamanho e isso é dito", () => {
    const { part } = rank([...world, country("CA", { before: null, tech: 60 })], ANA);
    expect(part("PT", "demand").headline).toBe("5% dos empregos, +32% em 3 anos");
    expect(part("PT", "demand").score).toBe((80 + 100) / 2);
    expect(part("CA", "demand")).toMatchObject({ score: 100, headline: "6% dos empregos" });
    expect(part("CA", "demand").details[1]).toBe("Sem uma série comparável para medir o crescimento. Vale só o tamanho.");
  });

  it("o começo da série de crescimento, que é antigo de propósito, não derruba a confiança", () => {
    const { get, part } = rank(world, ANA);
    expect(part("PT", "demand").trust?.level).toBe("high");
    // O salário vem de pesquisa voluntária: a confiança do país é a da parte mais fraca.
    expect(get("PT").trust?.level).toBe("medium");
  });

  it("concorrência: quanto menor o desemprego, maior a nota; jovens usam a taxa deles", () => {
    const { part } = rank(world, ANA);
    expect(part("DE", "competition")).toMatchObject({ score: 100, headline: "Desemprego de 3%" });
    expect(part("BR", "competition").score).toBe(0);
    const young = world.map((c) => ({ ...c, unemployment: { ...c.unemployment!, indicator: "labour.unemployment_youth" } }));
    expect(rank(young, ANA).part("DE", "competition")).toMatchObject({ headline: "Desemprego de 3% entre jovens" });
  });

  it("empate de nota divide a posição, e o próximo pula um lugar", () => {
    const same = ["AT", "BE", "FI", "GR"].map((code) => country(code, { idle: code === "GR" ? 9 : 5 }));
    expect(rank(same, person({}), only("competition")).rows.map((r) => [r.code, r.position])).toEqual([["AT", 1], ["BE", 1], ["FI", 1], ["GR", 4]]);
  });
});

describe("idioma e direito de trabalho", () => {
  const world = [country("BR"), country("US"), country("PT", { english: [40, 100] }), country("DE", { english: [60, 300] }), country("NL"), country("AR", { english: [20, 100] })];

  it("vale o nível no idioma do país", () => {
    const { part } = rank(world, ANA);
    expect(part("BR", "language")).toMatchObject({ score: 100, headline: "Português nativo" });
    expect(part("US", "language")).toMatchObject({ score: 45, headline: "Inglês B1" });
  });

  it("onde o idioma não está no perfil, o inglês vale só pela parte das vagas que é em inglês", () => {
    const { part } = rank(world, person({ pt: "NATIVE", en: "C1" }));
    expect(part("DE", "language")).toMatchObject({ score: 60, headline: "Só pelo inglês", trust: { level: "medium" } });
    expect(part("DE", "language").details.join(" ")).toContain("Das 300 vagas de tecnologia do país que o Farol leu, 60% são em inglês.");
    // Sem vagas lidas do país, usa a média dos outros que não falam inglês, com confiança baixa.
    const average = (40 * 100 + 60 * 300 + 20 * 100) / 500;
    expect(part("NL", "language").score).toBeCloseTo(average, 6);
    expect(part("NL", "language").trust?.level).toBe("low");
    // Quem fala o idioma do país não perde nota por isso.
    expect(part("PT", "language")).toMatchObject({ score: 100, headline: "Português nativo" });
  });

  it("sem inglês no perfil, as vagas em inglês não ajudam", () => {
    expect(rank(world, person({ pt: "NATIVE" })).part("DE", "language")).toMatchObject({ score: 0, headline: "Sem alemão" });
  });

  it("o resumo de cada parte cabe embaixo da barra em qualquer país", () => {
    const { get, part } = rank(MARKET_COUNTRIES.map((c) => country(c.code, { idle: 20.2 })), person({ xx: "B1" }));
    expect(part("CH", "language")).toMatchObject({ headline: "Sem alemão, francês ou italiano", short: "Sem os 3 idiomas" });
    for (const { code } of MARKET_COUNTRIES) for (const p of get(code).components) expect(p.short.length, `${code}: ${p.short}`).toBeLessThanOrEqual(17);
  });

  it("cidadania europeia dá o direito de trabalho, mas não o idioma", () => {
    const { part } = rank(world, person({ pt: "NATIVE" }, ["BR", "IT"]));
    expect(part("DE", "rights")).toMatchObject({ score: 100, headline: "Pode trabalhar" });
    expect(part("DE", "language").score).toBe(0);
  });

  it("direito de trabalho: cidadania, residência do Mercosul ou visto", () => {
    const { part } = rank(world, ANA);
    expect(part("BR", "rights").score).toBe(100);
    expect(part("AR", "rights")).toMatchObject({ score: 70, headline: "Pode pedir residência", short: "Pelo Mercosul" });
    expect(part("US", "rights")).toMatchObject({ score: 10, headline: "Precisa de visto" });
  });

  it("autorização vencida não conta", () => {
    const expired = { ...ANA, rights: deriveWorkRights([{ countryCode: "BR" }], [{ countryCode: "CA", basis: "WORK_VISA", validUntil: new Date("2020-01-01"), restrictions: null }]) };
    expect(rank([...world, country("CA")], expired).part("CA", "rights").headline).toBe("Precisa de visto");
  });
});

describe("dado que falta", () => {
  it("nunca vira zero: sai da conta, e é listado", () => {
    const { get, part } = rank([country("BR"), country("US"), country("PT")], person({}, []));
    expect(part("US", "language")).toMatchObject({ score: null, headline: "Falta no perfil" });
    expect(part("US", "rights")).toMatchObject({ score: null, headline: "Falta no perfil" });
    // Só metade do peso tem dado: não chega aos 60% que a nota exige.
    expect(get("US")).toMatchObject({ score: null, position: null, trust: null });
    expect(get("US").missing).toEqual(["Idioma: registre os idiomas no perfil para esta parte entrar na nota", "Direito de trabalho: registre a nacionalidade no perfil para esta parte entrar na nota"]);
    // Com o peso só no que tem dado, a nota volta.
    expect(rank([country("BR"), country("US")], person({}, []), { pay: 3, demand: 2, competition: 1, language: 0, rights: 0 }).get("US").score).not.toBeNull();
  });

  it("sem salário ou sem demanda não há nota, e o país fica no fim, com o motivo", () => {
    const { rows, get } = rank([country("JP", { tech: null }), country("SG", { pay: null }), country("PT", { tax: null }), country("US"), country("BR")], ANA);
    expect(rows.slice(-3).map((r) => [r.code, r.position])).toEqual([["JP", null], ["PT", null], ["SG", null]]);
    expect(get("SG").missing[0]).toBe("Salário que sobra: poucas respostas do país na pesquisa de salários");
    expect(get("PT").missing[0]).toBe("Salário que sobra: sem dado oficial de imposto sobre o salário");
    expect(get("JP").missing[0]).toBe("Demanda: o país não informa o emprego em tecnologia no formato internacional");
  });
});
