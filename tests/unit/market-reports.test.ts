import { describe, expect, it } from "vitest";
import { readReport, REPORT_VERSION, reportCsv, reportSource, reportText, sourceOf, trustRange, withFullLinks, type ReportBlock, type ReportData } from "@/modules/market/reports/model";
import { amountsIn, CAUTIONS_MAX, checkReading, checkSentences, placesIn, POINTS_MAX, reportReference, type RawReading } from "@/modules/market/reports/reading";
import type { ReadyCell, ReadyRow } from "@/modules/market/tables";
import type { Trust } from "@/modules/market/reliability";
import { EU } from "@/modules/market/types";

/** Relatórios de mercado: planilha, material da IA e a conferência do que ela escreve. */
const HIGH: Trust = { level: "high", reasons: ["estatística oficial"] };
const MEDIUM: Trust = { level: "medium", reasons: ["pesquisa voluntária"] };
type Pair = [text: string, value?: number, detail?: string] | null;
const cells = (...pairs: Pair[]): (ReadyCell | null)[] => pairs.map((p) => p && { text: p[0], value: p[1], detail: p[2] });
const row = (label: string, providers: string[], trust: Trust | null, ...pairs: Pair[]): ReadyRow => ({ key: label, label, cells: cells(...pairs), providers, trust });

const COUNTRIES = [
  { code: "BR", name: "Brasil" },
  { code: "GB", name: "Reino Unido" },
  { code: "CA", name: "Canadá" },
  { code: "PT", name: "Portugal" },
  { code: EU, name: "União Europeia" },
];
const TITLE = "Desenvolvimento de software: Brasil, Reino Unido, Canadá, Portugal e União Europeia";

const comparison: ReportBlock = {
  key: "comparacao",
  title: "Países lado a lado",
  description: "O mesmo dado de cada país.",
  table: {
    columns: COUNTRIES,
    sections: [
      {
        key: "demanda",
        title: "Demanda",
        rows: [
          row("Profissionais de tecnologia", ["OIT"], HIGH, ["835 mil", 834_771, "0,8% dos empregos, 2025"], ["1,2 milhão", 1_205_663, "3,5% dos empregos, 2025"], null, ["185 mil", 185_000, "3,6% dos empregos, 2025"], ["5,4 milhões", 5_400_000, "soma de 27 países, 2025"]),
          row("Crescimento em 3 anos", ["OIT"], HIGH, ["+27,9%", 27.9, "2022 a 2025"], ["−6,2%", -6.2, "2022 a 2025"], ["+6,6%", 6.6, "2022 a 2025"], ["+37,1%", 37.1, "2022 a 2025"], null),
          row("Vagas com trabalho remoto ou híbrido", ["Indeed Hiring Lab"], MEDIUM, null, ["41,2%", 41.2, "out. de 2026; era 38% um ano antes"], ["29,8%", 29.8, "out. de 2026; era 33,5% um ano antes"], null, null),
        ],
      },
      {
        key: "salarios",
        title: "Salário e custo de vida",
        rows: [
          row("Remuneração declarada em tecnologia", ["Stack Overflow"], MEDIUM, ["US$ 25.200 por ano", 25_200, "453 respostas"], ["US$ 95.299 por ano", 95_299, "900 respostas"], ["US$ 91.198 por ano", 91_198, "880 respostas"], ["US$ 52.206 por ano", 52_206, "181 respostas"], null),
          row("Custo de vida", ["Banco Mundial"], HIGH, ["46", 46.2, "2025"], ["92", 92, "2025"], ["93", 93.1, "2025"], ["66", 66, "2025"], ["46 a 130", undefined, "Bulgária e Dinamarca, em 27 países"]),
          row("O que o salário compra", ["Banco Mundial", "OCDE"], MEDIUM, ["R$ 8.500 por mês", 8500, "líquido"], ["R$ 16.324 por mês", 16_324, "£ 4.400 líquidos"], ["R$ 15.506 por mês", 15_506, "CA$ 7.900 líquidos"], ["R$ 12.100 por mês", 12_100, "€ 2.700 líquidos"], null),
        ],
      },
      { key: "entrada", title: "Barreiras de entrada", rows: [row("Idiomas de trabalho", [], null, ["português"], ["inglês"], ["inglês, francês"], ["português"], ["24 idiomas oficiais"])] },
    ],
  },
};

const ranking: ReportBlock = {
  key: "ranking",
  title: "Nota para o perfil Ana",
  personal: true,
  providers: ["OIT"],
  trust: MEDIUM,
  table: { columns: [{ name: "Nota" }], sections: [{ key: "linhas", title: "País", rows: [row("Brasil", [], null, ["61", 61, "1º de 36"]), row("Suíça", [], null, ["70", 70])] }] },
};
const visas: ReportBlock = {
  key: "vistos",
  title: "Vistos",
  providers: [],
  trust: null,
  table: { columns: [{ name: "Visto" }], sections: [{ key: "linhas", title: "País", rows: [{ key: "GB-0", label: "Reino Unido", code: "GB", providers: [], trust: null, cells: [{ text: "Skilled Worker", link: { label: "GOV.UK", href: "https://www.gov.uk/skilled-worker-visa" } }] }] }] },
};
const source = (key: Parameters<typeof reportSource>[0]["dataset"], over = {}) => reportSource({ dataset: key, provider: key, period: "2025", sample: null, trust: MEDIUM, best: "high", ...over });

const DATA: ReportData = {
  version: REPORT_VERSION,
  highlights: [{ text: "Com os pesos do perfil Ana, a ordem é Brasil (61).", personal: true }],
  chart: null,
  blocks: [ranking, comparison, visas],
  sources: [source("ilostat", { trust: HIGH }), source("farol_vacancies", { sample: "389 vagas lidas" })],
};

describe("relatório salvo", () => {
  it("só lê o formato desta versão", () => {
    expect(readReport(JSON.parse(JSON.stringify(DATA)))).toEqual(JSON.parse(JSON.stringify(DATA)));
    for (const other of [null, {}, { version: 0 }, "x"]) expect(readReport(other)).toBeNull();
  });

  it("diz a fonte e a confiança em uma linha", () => {
    expect(sourceOf({ providers: ["Banco Mundial", "OCDE"], trust: MEDIUM })).toBe("Banco Mundial, OCDE · confiança média");
    expect(sourceOf({ providers: [], trust: null })).toBe("");
    expect(trustRange({ trust: MEDIUM, best: "high" })).toBe("Confiança média a alta");
    expect(trustRange({ trust: HIGH, best: "high" })).toBe("Confiança alta");
  });

  it("num arquivo, o endereço da página de fontes do Farol leva o domínio", () => {
    const { sources } = withFullLinks(DATA, "https://farol.exemplo.org");
    expect(sources[1]).toMatchObject({ url: "https://farol.exemplo.org/inteligencia/fontes#farol_vacancies", licenseUrl: "https://farol.exemplo.org/inteligencia/fontes#farol_vacancies" });
    expect(sources[0]!.url).toBe(DATA.sources[0]!.url);
  });
});

describe("planilha", () => {
  const lines = reportCsv(DATA).replace("\uFEFF", "").trimEnd().split("\r\n");

  it("uma linha por número, com o texto da tela, o valor puro, a fonte e a confiança", () => {
    expect(lines[0]).toBe("Quadro;Item;Coluna;Valor;Número;Detalhe;Fonte;Confiança;Endereço");
    expect(lines).toContain("Demanda;Crescimento em 3 anos;Reino Unido;−6,2%;-6,2;2022 a 2025;OIT;Confiança alta;");
    // Texto que começa com "+" não pode virar fórmula na planilha.
    expect(lines).toContain("Demanda;Crescimento em 3 anos;Portugal;'+37,1%;37,1;2022 a 2025;OIT;Confiança alta;");
    // Quadro de uma seção usa o título dele, e a fonte única vale para todas as linhas.
    expect(lines).toContain("Nota para o perfil Ana;Brasil;Nota;61;61;1º de 36;OIT;Confiança média;");
    expect(lines).toContain("Vistos;Reino Unido;Visto;Skilled Worker;;;;;https://www.gov.uk/skilled-worker-visa");
  });

  it("célula sem dado não vira linha, e as fontes fecham a planilha", () => {
    expect(lines.filter((l) => l.startsWith("Demanda;Profissionais"))).toHaveLength(4);
    expect(lines.at(-1)).toMatch(/^Fontes;farol_vacancies;.*389 vagas lidas/);
  });
});

describe("material para a IA", () => {
  it("leva só o que não fala do perfil, com a confiança de cada linha", () => {
    const text = reportText(TITLE, DATA);
    expect(text.startsWith(`RELATÓRIO: ${TITLE}`)).toBe(true);
    expect(text).toContain("## Países lado a lado");
    expect(text).toContain("Custo de vida [confiança alta] | Brasil: 46 (2025) | Reino Unido: 92 (2025)");
    for (const secret of ["Ana", "Nota", "61", "Suíça"]) expect(text).not.toContain(secret);
  });

  it("o quadro que não cabe fica de fora inteiro", () => {
    const whole = reportText(TITLE, DATA);
    const cut = reportText(TITLE, DATA, whole.length - 10);
    expect(cut).toContain("## Países lado a lado");
    expect(cut).not.toContain("## Vistos");
  });
});

describe("quantias e países no texto", () => {
  it("a mesma quantia por extenso ou em algarismos", () => {
    expect(amountsIn("5,4 milhões, 5.400.000 e 835 mil").map((a) => a.value)).toEqual([5_400_000, 5_400_000, 835_000]);
    expect(amountsIn("caiu −6,2% ou +3%, de R$ 16.324").map((a) => [a.value, a.sign])).toEqual([[6.2, "-"], [3, "+"], [16_324, null]]);
    expect(amountsIn("US$ 95.299 por ano, £ 60 mil ao ano, 4 por cento e CHF\u00a0100").map((a) => [a.value, a.currency, a.per, a.percent])).toEqual([[95_299, "US$", "ano", false], [60_000, "£", "ano", false], [4, null, null, true], [100, "CHF", null, false]]);
    // Código de tabela e número colado em letra não são quantias.
    expect(amountsIn("ISO3166 e C3PO")).toEqual([]);
  });

  it("reconhece apelidos e gentílicos, e não confunde palavras com países", () => {
    expect(placesIn("A UE e os EUA; o mercado britânico e a Holanda")).toEqual(new Set([EU, "US", "GB", "NL"]));
    expect(placesIn("O salário irá subir; quem vai para o peru")).toEqual(new Set());
    expect(placesIn("Irã, Peru e Sudão do Sul")).toEqual(new Set(["IR", "PE", "SS"]));
  });
});

describe("conferência do texto da IA", () => {
  const ref = reportReference(TITLE, DATA);
  const problem = (text: string, title = "") => checkSentences(text, ref, title).map((s) => s.problem).find(Boolean) ?? null;

  it.each([
    "Portugal foi o que mais cresceu, com +37,1% de 2022 a 2025.",
    "No Reino Unido, o emprego em tecnologia caiu 6,2% em três anos.",
    "São 835 mil profissionais no Brasil e 5,4 milhões na União Europeia.",
    "No Canadá, 29,8% dos anúncios aceitam trabalho remoto ou híbrido, contra 33,5% um ano antes.",
    "O Canadá declara US$ 91.198 por ano e o Reino Unido, US$ 95.299. Depois do imposto, compram R$ 15.506 e R$ 16.324 por mês no Brasil.",
    "Em Portugal, 181 pessoas responderam à pesquisa.",
    "O salário declarado vem de quem quis responder, então vale como referência, não como média do país.",
    "O relatório compara cinco mercados com idiomas de trabalho diferentes.",
  ])("fica: %s", (text) => {
    expect(problem(text)).toBeNull();
  });

  it.each([
    ["No Reino Unido, o emprego em tecnologia cresceu 6,2% em três anos.", "troca o sinal de 6,2%"],
    ["Em Portugal, o emprego encolheu 37,1%.", "troca o sinal de 37,1%"],
    ["O Brasil cresceu 28%.", "o número 28% não está no relatório"],
    ["Em Portugal, o custo de vida é 92.", "o número 92 é de outro país"],
    ["O Canadá declara US$ 95.299 e o Reino Unido, US$ 91.198.", /é de outro país$/],
    // São 5 países e 7 linhas no quadro, mas isso não é uma porcentagem.
    ["O emprego no Canadá cresceu 5%.", "o número 5% não está no relatório"],
    ["O Reino Unido declara £ 95.299 por ano.", "o número £ 95.299 por ano não está no relatório"],
    ["No Canadá, o salário compra R$ 15.506 por ano.", "o número R$ 15.506 por ano não está no relatório"],
    ["A Suíça paga mais que todos.", "cita Suíça, que não está no relatório"],
    ["O salário do Canadá é o dobro do brasileiro.", "traz uma conta que não está no relatório"],
    ["Quem fala alemão tem vantagem.", "cita um idioma que não está no relatório"],
    ["Vale aprender Kubernetes antes de se candidatar.", "cita Kubernetes, que não está no relatório"],
  ])("sai: %s", (text, reason) => {
    expect(problem(text)).toEqual(typeof reason === "string" ? reason : expect.stringMatching(reason));
  });

  it("o que é do perfil não pode aparecer: a IA nunca recebeu", () => {
    expect(problem("O Brasil tem nota 61.")).toBe("o número 61 não está no relatório");
  });

  it("frase sem país fala do país do título ou da frase anterior", () => {
    expect(problem("O custo de vida é 66.", "Portugal é mais barato")).toBeNull();
    expect(problem("O custo de vida é 66.", "Canadá é mais caro")).toBe("o número 66 é de outro país");
    expect(problem("Portugal cresceu. O custo de vida é 93.")).toBe("o número 93 é de outro país");
  });

  const raw = (over: Partial<RawReading> = {}): RawReading => ({ summary: "O Brasil tem 835 mil profissionais de tecnologia.", points: [], cautions: [], ...over });

  it("tira a frase errada do resumo e o achado inteiro, e registra o motivo", () => {
    const out = checkReading(
      raw({
        summary: "O Brasil tem 835 mil profissionais. **A Suíça** paga mais.",
        points: [
          { title: "Portugal cresce mais.", text: "Portugal cresceu 37,1%, e o Canadá, 6,6%." },
          { title: "Reino Unido cresce", text: "O Reino Unido cresceu 6,2%." },
          { title: "", text: "Sem título não entra." },
        ],
        cautions: ["Em Portugal, só 181 pessoas responderam.", "Aprenda Rust e Kubernetes."],
      }),
      ref,
    )!;
    expect(out.summary).toBe("O Brasil tem 835 mil profissionais.");
    expect(out.points).toEqual([{ title: "Portugal cresce mais", text: "Portugal cresceu 37,1%, e o Canadá, 6,6%." }]);
    expect(out.cautions).toEqual(["Em Portugal, só 181 pessoas responderam."]);
    expect(out.removed.map((r) => r.reason)).toEqual(["cita Suíça, que não está no relatório", "troca o sinal de 6,2%", expect.stringMatching(/^cita (Rust|Kubernetes), que não está no relatório$/)]);
  });

  it("sem nada aproveitável no resumo, a leitura inteira é recusada", () => {
    expect(checkReading(raw({ summary: "A Suíça paga US$ 500.000." }), ref)).toBeNull();
    expect(checkReading(raw({ summary: "" }), ref)).toBeNull();
  });

  it("os limites valem depois da conferência: um trecho errado não ocupa o lugar de um certo", () => {
    const good = { title: "Portugal cresce", text: "Portugal cresceu 37,1%." };
    const bad = { title: "Suíça", text: "A Suíça cresceu." };
    const out = checkReading(raw({ points: [bad, ...Array.from({ length: POINTS_MAX + 2 }, () => good)], cautions: ["A Suíça é cara.", "Um.", "Dois.", "Três.", "Quatro."] }), ref)!;
    expect(out.points).toHaveLength(POINTS_MAX);
    expect(out.points.every((p) => p.title === good.title)).toBe(true);
    expect(out.cautions).toHaveLength(CAUTIONS_MAX);
    expect(out.removed).toHaveLength(2);
  });
});
