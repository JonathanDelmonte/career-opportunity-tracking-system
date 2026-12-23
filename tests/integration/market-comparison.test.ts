import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { compareCountries } from "@/modules/market/comparison";
import { marketContext, profileRanking } from "@/modules/market/context";
import { countryView } from "@/modules/market/country-view";
import { countryFacts, forgetFacts, growthWindow } from "@/modules/market/facts";
import { occupationList, occupationView } from "@/modules/market/occupation-views";
import { occupationBySlug, OCCUPATIONS } from "@/modules/market/occupations";
import { saveOccupation, saveWeights } from "@/modules/market/preferences";
import { DEFAULT_WEIGHTS } from "@/modules/market/ranking";
import type { FactTable } from "@/modules/market/tables";
import { EU, type Fact } from "@/modules/market/types";
import { demandView, requirementsView, technologiesView } from "@/modules/market/views";
import { saveCollectionItem } from "@/modules/profiles/collections-service";
import { META, makeProfile, makeUser, resetDatabase } from "./helpers";
import { DEV, fill, fillMarket, NOW, setClock } from "./market-fixture";

/** Comparação de países, ranking do perfil e telas de profissão, a partir do banco. */

const dev = occupationBySlug(DEV)!;
const plain = (s: string | undefined) => s?.replace(/\u00a0/g, " ");

beforeEach(async () => {
  setClock();
  await resetDatabase();
  forgetFacts();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Texto e detalhe de uma célula: "linha" e código do país. */
const reader = (table: FactTable) => {
  const rows = new Map(table.sections.flatMap((s) => s.rows).map((r) => [r.key, r]));
  return {
    keys: [...rows.keys()],
    cell: (row: string, code: string) => {
      const c = rows.get(row)?.cells[table.columns.findIndex((col) => col.code === code)];
      return c ? [plain(c.text), plain(c.detail)] : null;
    },
  };
};

describe("números de um país", () => {
  const year = (indicator: string, period: string, value: number, segment = "") => ({ indicator, country: "PT", period, value, segment });

  it("preço e câmbio são do mesmo ano, e o imposto é só o do ano mais novo", async () => {
    await fill("worldbank", [year("price.ppp", "2024", 0.6), year("price.fx", "2024", 0.9), year("price.fx", "2025", 0.8), year("labour.unemployment", "2025", 6), year("labour.unemployment_youth", "2025", 20), year("labour.unemployment", "2020", 9)]);
    await fill("oecd_tax", [year("tax.net_rate", "2024", 35, "aw100"), year("tax.gross_wage", "2024", 20_000, "aw100"), year("tax.net_rate", "2025", 30, "aw100"), year("tax.gross_wage", "2025", 21_000, "aw100")]);
    const pt = (await countryFacts(NOW)).find((c) => c.country.code === "PT")!;
    expect([pt.ppp?.period, pt.fx?.period]).toEqual(["2024", "2024"]);
    expect(pt.taxRates.map((f) => f.value)).toEqual([30]);
    expect(pt.unemployment?.value).toBe(6);
    // Até 24 anos, vale a taxa dos jovens.
    expect((await countryFacts(NOW, { young: true })).find((c) => c.country.code === "PT")!.unemployment?.value).toBe(20);
    // Quem não tem dado aparece vazio, não com zero.
    expect((await countryFacts(NOW)).find((c) => c.country.code === "JP")).toMatchObject({ pay: null, ppp: null, techEmployed: null, growth: null, unemployment: null });
  });

  it("o crescimento é medido em três anos, sem quebra de série no meio", () => {
    const fact = (period: string, value: number, flag: string | null = null): Fact => ({ dataset: "ilostat", indicator: "tech.employed", country: "PT", occupation: "", segment: "professionals", period, value, currency: null, sample: null, flag });
    const window = (...series: Fact[]) => {
      const w = growthWindow(series);
      return w && [w.from.period, w.to.period];
    };
    expect(window(fact("2021", 1), fact("2022", 2), fact("2024", 3), fact("2025", 4))).toEqual(["2022", "2025"]);
    // A quebra em 2024 impede comparar 2025 com 2022: vale o trecho anterior.
    expect(window(fact("2020", 1), fact("2022", 2), fact("2023", 3), fact("2024", 9, "break"), fact("2025", 10))).toEqual(["2020", "2023"]);
    // Uma quebra no primeiro ano não atrapalha: os seguintes já usam o método novo.
    expect(window(fact("2022", 1, "break"), fact("2025", 2))).toEqual(["2022", "2025"]);
    expect(window(fact("2024", 1), fact("2025", 2))).toBeNull();
    expect(window()).toBeNull();
  });
});

describe("países lado a lado", () => {
  it("cada célula traz o número, a data ou a amostra; sem dado, fica vazia", async () => {
    await fillMarket();
    const { cell, keys } = reader(await compareCountries(["BR", EU, "US", "CA", "GB"], dev, NOW));
    expect(cell("employed", "BR")).toEqual(["800 mil", "0,8% dos empregos, 2025"]);
    // A União Europeia soma só os países que têm dado: Alemanha e Portugal.
    expect(cell("employed", EU)).toEqual(["1,8 milhão", "3,7% dos empregos, soma de 2 países, 2025"]);
    expect(cell("growth", "BR")).toEqual(["+25%", "2022 a 2025"]);
    expect(cell("growth", "GB")).toEqual([expect.stringMatching(/^[-−]4%$/), "2022 a 2025"]);
    expect(cell("openings", "GB")).toEqual(["45 mil", "nov. de 2026, +25% em um ano"]);
    expect(cell("openings", "BR")).toBeNull();
    expect(cell("remote", "GB")).toEqual(["41,5%", "nov. de 2026; era 38% um ano antes"]);
    expect(cell("remote", EU)).toEqual(["20%", "só Alemanha"]);
    expect(cell("surveyAll", "US")).toEqual(["US$ 120.000 por ano", "900 respostas, 2025"]);
    expect(cell("survey", "US")).toEqual(["US$ 120.000 por ano", "450 respostas, 2025"]);
    // Cada país publica o salário de um jeito: por ano, por hora ou por mês.
    expect(cell("official", "GB")).toEqual(["£ 60.000 por ano", "mediana de 2026"]);
    expect(cell("official", "CA")).toEqual(["CA$ 104.000 por ano", expect.stringContaining("em tempo integral, 2025")]);
    expect(cell("official", "BR")).toEqual(["R$ 7.000 por mês", "mediana do Censo 2022"]);
    expect(cell("tax", "GB")).toEqual(["25%", "sobre a remuneração declarada, 2025"]);
    expect(cell("tax", EU)).toEqual(["30% a 40%", "Portugal e Alemanha, em 2 países"]);
    expect(cell("prices", "BR")).toEqual(["50", "2025"]);
    expect(cell("buying", "US")).toEqual(["R$ 18.750 por mês", "US$ 7.500 líquidos"]);
    expect(cell("buying", EU)).toEqual(["R$ 13.125 a R$ 13.500", "Portugal e Alemanha, em 2 países"]);
    expect(cell("languages", "CA")).toEqual(["inglês, francês", undefined]);
    // O país de quem já mora nele não tem visto; o caminho dos outros leva à página oficial.
    expect(cell("visa", "BR")![0]).toBe("não pesquisado");
    expect(cell("visa", "GB")![0]).toMatch(/Skilled Worker/i);
    // Nenhum país pedido tem vagas em inglês lidas nem índice de anúncios: as linhas nem aparecem.
    expect(keys).not.toContain("english");
    expect(keys).not.toContain("ads");
    expect(keys).not.toContain("p50:3-5");
  });

  it("faixas de experiência e vagas em inglês aparecem quando algum país tem", async () => {
    await fillMarket();
    const { cell } = reader(await compareCountries(["PT", "DE", "US"], dev, NOW));
    expect(cell("p50:3-5", "PT")).toEqual(["US$ 40.000 por ano", "25 respostas"]);
    expect(cell("english", "DE")).toEqual(["60%", "300 vagas lidas"]);
    expect(cell("english", "US")).toBeNull();
  });
});

describe("ranking do perfil", () => {
  it("usa idiomas, nacionalidade, residência, idade e pesos do perfil", async () => {
    await fillMarket();
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId, { birthDate: "2004-01-10" });
    for (const [language, level] of [["pt", "NATIVE"], ["en", "B2"]]) {
      const saved = await saveCollectionItem({ userId, profileId: profile.id, kind: "language", itemId: null, raw: { language, level }, meta: META });
      expect(saved.ok).toBe(true);
    }
    const context = (await marketContext(userId, profile.id))!;
    expect(context).toMatchObject({ isMinor: false, young: true, weights: DEFAULT_WEIGHTS, customWeights: false, occupation: { slug: DEV }, ranking: { residence: "BR" } });
    const rows = await profileRanking(context, NOW);
    // O Brasil não ganha por ser o país da pessoa, nem os Estados Unidos por pagarem mais: a soma das partes é que decide.
    expect(rows.slice(0, 2).map((r) => [r.code, r.position, r.score, r.home])).toEqual([["US", 1, 61, false], ["BR", 2, 58, true]]);
    const part = (code: string, key: string) => rows.find((r) => r.code === code)!.components.find((c) => c.key === key)!;
    expect(part("BR", "rights").score).toBe(100);
    expect(part("US", "rights").score).toBe(10);
    expect(part("US", "language").score).toBe(80);
    // Alemão não está no perfil: 60% das vagas de lá são em inglês, e o B2 vale 80.
    expect(part("DE", "language").score).toBeCloseTo(48, 6);
    expect(part("DE", "competition").headline).toBe("Desemprego de 6% entre jovens");
    expect(plain(part("US", "pay").headline)).toBe("Compra como R$ 18.750 por mês no Brasil");

    // Só o salário: a ordem é a do que ele compra, e não a do valor em dólar (o Canadá declara menos que a Alemanha).
    await saveWeights(profile.id, { pay: 5, demand: 0, competition: 0, language: 0, rights: 0 });
    await saveOccupation(profile.id, occupationBySlug("ciencia-de-dados")!);
    const changed = (await marketContext(userId, profile.id))!;
    expect(changed).toMatchObject({ customWeights: true, occupation: { slug: "ciencia-de-dados" } });
    expect((await profileRanking(changed, NOW)).filter((r) => r.position).map((r) => r.code)).toEqual(["US", "GB", "CA", "DE", "PT", "BR"]);

    // Voltar ao padrão apaga só os pesos.
    await saveWeights(profile.id, null);
    expect(await marketContext(userId, profile.id)).toMatchObject({ customWeights: false, weights: DEFAULT_WEIGHTS, occupation: { slug: "ciencia-de-dados" } });
  });

  it("perfil sem nacionalidade diz que falta o dado, e não que falta o direito", async () => {
    await fillMarket();
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await prisma.nationality.deleteMany({ where: { profileId: profile.id } });
    const context = (await marketContext(userId, profile.id))!;
    expect(context.ranking.rights).toBeNull();
    // O idioma principal do perfil já conta como nativo.
    expect(context.ranking.languages).toEqual([{ language: "pt", level: "NATIVE" }]);
    const us = (await profileRanking(context, NOW)).find((r) => r.code === "US")!;
    expect(us.missing).toEqual(["Direito de trabalho: registre a nacionalidade no perfil para esta parte entrar na nota"]);
    expect(us.components.find((c) => c.key === "rights")).toMatchObject({ score: null, headline: "Falta no perfil" });
  });

  it("o perfil de outra conta não abre", async () => {
    const [ana, bruno] = [await makeUser("ana@example.com"), await makeUser("bruno@example.com")];
    const profile = await makeProfile(ana);
    expect(await marketContext(bruno, profile.id)).toBeNull();
  });

  it("um código de profissão que saiu do catálogo volta para a padrão", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await prisma.marketPreference.create({ data: { profileId: profile.id, occupation: "antiga", weights: { pay: 99 } } });
    expect(await marketContext(userId, profile.id)).toMatchObject({ occupation: { slug: DEV }, weights: DEFAULT_WEIGHTS });
  });
});

describe("telas sem nenhuma leitura", () => {
  it("mostram que não há dado, sem erro e sem número inventado", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    const context = (await marketContext(userId, profile.id))!;
    expect(await demandView("software", NOW)).toMatchObject({ index: [], employment: [], openings: [], remote: [] });
    expect(await technologiesView("language", "BR", NOW)).toEqual({ usage: [], asked: [], languages: [], languageCountries: [] });
    expect(await requirementsView("", NOW)).toMatchObject({ open: null, shares: null, companies: [] });
    expect(await countryView("BR", context, NOW)).toMatchObject({ employment: [], index: [], occupations: [], open: null });
    expect((await profileRanking(context, NOW)).every((r) => r.score === null)).toBe(true);
    expect((await occupationList("crescimento", NOW)).every((r) => !r.growth && !r.us && !r.open)).toBe(true);
    for (const o of OCCUPATIONS) expect(await occupationView(o, NOW)).toMatchObject({ ranges: [], pay: [], outlook: null, open: null });
    // Restam só o que não vem de número: os idiomas e o visto.
    expect(reader(await compareCountries(["BR", "PT"], dev, NOW)).keys).toEqual(["languages", "visa"]);
  });
});

describe("uma profissão", () => {
  it("a mesma escala permite comparar salários por ano, por hora e por mês", async () => {
    await fillMarket();
    const view = await occupationView(dev, NOW);
    expect(view.ranges.map((r) => [r.country, Math.round(r.real.p50!)])).toEqual([["US", 136_000], ["CA", 83_200], ["GB", 75_000], ["BR", 33_600]]);
    expect(view.outlook?.growth).toMatchObject({ value: 10, segment: "much_faster", period: "2035" });
    expect(view.pay.map((p) => p.country)).toEqual(["US", "GB", "CA", "DE", "PT", "BR"]);
    expect(view.technologies.map((t) => t.segment)).toEqual(["Python", "COBOL"]);
    expect(view.asked).toMatchObject([{ segment: "tech:Python", value: 45, sample: 200 }]);
    const [first] = await occupationList("crescimento", NOW);
    expect(first).toMatchObject({ occupation: { slug: DEV }, growth: { value: 10 }, us: { value: 136_000 }, gb: { value: 60_000 }, ca: { value: 50 }, br: { value: 7_000 } });
  });
});
