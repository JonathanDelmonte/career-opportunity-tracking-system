import "server-only";
import { EU_MEMBERS } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { marketCountry, placeName } from "./countries";
import { countryFacts, findFacts, groupBy } from "./facts";
import { foreignerInfo, formatFloor } from "./foreigners";
import { formatChange, formatCount, formatFact, formatMoney, formatNumber, formatPercent } from "./format";
import { HOURS_PER_YEAR, priceLevel, sameBuyingPower, type BuyingPower } from "./money";
import { occupationInText, type Occupation } from "./occupations";
import { periodLabel, periodYear, yearBefore } from "./periods";
import { payOf, pricesOf, type CountryFacts } from "./ranking";
import type { Cell, FactTable, TableRow, TableSection } from "./tables";
import { EU, type Fact } from "./types";

/**
 * Países lado a lado. Cada célula leva o texto, a data ou a amostra e os números de origem, para a tela, a
 * planilha e o PDF citarem a mesma coisa. Onde a fonte não tem o país, a célula fica vazia.
 */

const last = <T>(list: readonly T[] | undefined): T | undefined => list?.at(-1);
const years = (facts: readonly Fact[]) => {
  const list = [...new Set(facts.map((f) => periodYear(f.period)))].sort();
  return list.length > 1 ? `${list[0]} a ${list.at(-1)}` : String(list[0]);
};

/** Faixas de experiência da pesquisa de salários. */
export const EXPERIENCE = [
  { segment: "p50:0-2", label: "Até 2 anos de experiência" },
  { segment: "p50:3-5", label: "3 a 5 anos" },
  { segment: "p50:6-10", label: "6 a 10 anos" },
  { segment: "p50:11-20", label: "11 a 20 anos" },
  { segment: "p50:21+", label: "Mais de 20 anos" },
] as const;

/** Mediana oficial (ou média, onde só há ela) da profissão, por ano, em moeda local. */
function officialSalary(facts: readonly Fact[], sector: Fact | undefined, occupation: Occupation): Cell | null {
  const find = (indicator: string, segment: string) => facts.find((f) => f.indicator === indicator && f.segment === segment);
  const year = find("salary.year", "p50") ?? find("salary.year", "mean");
  if (year) return { text: formatFact(year), value: year.value, detail: `${year.segment === "p50" ? "mediana" : "média"} de ${year.period}`, facts: [year] };
  const hour = find("salary.hour", "p50");
  if (hour) return { text: `${formatMoney(hour.value * HOURS_PER_YEAR, hour.currency!)} por ano`, value: hour.value * HOURS_PER_YEAR, detail: `mediana de ${formatFact(hour)}, em tempo integral, ${hour.period}`, facts: [hour] };
  const month = find("salary.month", "p50");
  if (month) return { text: `${formatMoney(month.value, month.currency!)} por mês`, value: month.value, detail: `mediana do Censo ${month.period}`, facts: [month] };
  if (sector && occupation.area === "tech") return { text: formatFact(sector), value: sector.value, detail: `média de profissionais do setor de tecnologia, ${sector.period}`, facts: [sector] };
  return null;
}

type Ranged = { code: string; value: number; facts: Fact[] };
/** Do menor ao maior valor entre os países da União Europeia. */
function range(values: readonly Ranged[], format: (v: number) => string): Cell | null {
  const sorted = [...values].sort((a, b) => a.value - b.value);
  const [low, high] = [sorted[0], sorted.at(-1)];
  if (!low || !high) return null;
  if (low === high) return { text: format(low.value), detail: `só ${placeName(low.code)}`, facts: low.facts };
  return { text: `${format(low.value)} a ${format(high.value)}`, detail: `${placeName(low.code)} e ${placeName(high.code)}, em ${sorted.length} países`, facts: [...low.facts, ...high.facts] };
}

export async function compareCountries(codes: readonly string[], occupation: Occupation, now: Date): Promise<FactTable> {
  const recent = String(now.getUTCFullYear() - 2);
  const [all, openings, canada, index, ads, remote, unemployment, survey, official, sector, english] = await Promise.all([
    countryFacts(now),
    findFacts({ indicators: ["vacancies.tech_sector"], since: recent }),
    findFacts({ indicators: ["vacancies.occupation"], since: recent }),
    findFacts({ indicators: ["postings.index"], segments: [occupation.sector], since: recent }),
    findFacts({ indicators: ["ads.tech_change"], since: recent }),
    findFacts({ indicators: ["postings.remote_share"], segments: ["software"], since: recent }),
    findFacts({ indicators: ["labour.unemployment"], since: recent }),
    findFacts({ indicators: ["salary.survey_usd"], occupations: ["", occupation.slug] }),
    findFacts({ indicators: ["salary.year", "salary.hour", "salary.month"], occupations: [occupation.slug] }),
    findFacts({ indicators: ["salary.sector_year"], segments: ["professionals"] }),
    findFacts({ indicators: ["farol.share"], occupations: [""], segments: ["ad:en"], since: recent }),
  ]);
  const country = new Map(all.map((c) => [c.country.code, c]));
  const members = all.filter((c) => EU_MEMBERS.includes(c.country.code));
  const by = (facts: readonly Fact[]) => groupBy(facts, (f) => f.country);
  const [openingsOf, indexOf, adsOf, remoteOf, idleOf, surveyOf, officialOf, sectorOf, englishOf] = [openings, index, ads, remote, unemployment, survey, official, sector, english].map(by) as Map<string, Fact[]>[];
  const brazil = pricesOf(country.get("BR")!);

  const change = (series: readonly Fact[], fact: Fact) => {
    const before = series.find((f) => f.period === yearBefore(fact.period));
    return before && before.value > 0 ? { value: (fact.value / before.value - 1) * 100, before } : null;
  };
  const inReais = (c: CountryFacts, pay: BuyingPower) => (brazil ? sameBuyingPower(pay.net / 12, pricesOf(c)!, brazil) : null);
  const payFacts = (c: CountryFacts) => [c.pay!, c.ppp!, c.fx!, ...c.taxRates];
  const paid = members.flatMap((c) => {
    const pay = payOf(c);
    return pay ? [{ c, pay }] : [];
  });

  const cells: Record<string, (code: string) => Cell | null> = {
    employed(code) {
      if (code === EU) {
        const with_ = members.filter((c) => c.techEmployed && c.employed);
        if (!with_.length) return null;
        const facts = with_.flatMap((c) => [c.techEmployed!, c.employed!]);
        const total = with_.reduce((n, c) => n + c.techEmployed!.value, 0);
        const share = (total / with_.reduce((n, c) => n + c.employed!.value, 0)) * 100;
        return { text: formatCount(total), value: total, detail: `${formatPercent(share)} dos empregos, soma de ${with_.length} países, ${years(facts)}`, facts };
      }
      const c = country.get(code);
      if (!c?.techEmployed || !c.employed) return null;
      return { text: formatCount(c.techEmployed.value), value: c.techEmployed.value, detail: `${formatPercent((c.techEmployed.value / c.employed.value) * 100)} dos empregos, ${c.techEmployed.period}`, facts: [c.techEmployed, c.employed] };
    },
    growth(code) {
      const windows = (code === EU ? members : [country.get(code)]).flatMap((c) => (c?.growth ? [c.growth] : []));
      if (!windows.length) return null;
      const sum = (pick: "from" | "to") => windows.reduce((n, w) => n + w[pick].value, 0);
      const facts = windows.flatMap((w) => [w.from, w.to]);
      const value = (sum("to") / sum("from") - 1) * 100;
      return { text: formatChange(value), value, detail: code === EU ? `${windows.length} países, ${years(facts)}` : `${windows[0]!.from.period} a ${windows[0]!.to.period}`, facts };
    },
    openings(code) {
      if (code === "CA") {
        const period = last(canada)?.period;
        const now_ = canada.filter((f) => f.period === period && f.occupation);
        if (!now_.length) return null;
        const before = canada.filter((f) => f.period === yearBefore(period!) && f.occupation);
        const total = (list: Fact[]) => list.reduce((n, f) => n + f.value, 0);
        return { text: formatCount(total(now_)), value: total(now_), detail: `nas profissões de TI, ${periodLabel(period!)}${before.length === now_.length ? `, ${formatChange((total(now_) / total(before) - 1) * 100, 0)} em um ano` : ""}`, facts: now_ };
      }
      if (code === EU) {
        const period = last(openings.filter((f) => EU_MEMBERS.includes(f.country)))?.period;
        const facts = openings.filter((f) => f.period === period && EU_MEMBERS.includes(f.country));
        const total = facts.reduce((n, f) => n + f.value, 0);
        return facts.length ? { text: formatCount(total), value: total, detail: `soma de ${facts.length} países, ${periodLabel(period!)}`, facts } : null;
      }
      const series = openingsOf!.get(code) ?? [];
      const fact = last(series);
      if (!fact) return null;
      const yearly = change(series, fact);
      return { text: formatCount(fact.value), value: fact.value, detail: `${periodLabel(fact.period)}${yearly ? `, ${formatChange(yearly.value, 0)} em um ano` : ""}`, facts: [fact] };
    },
    ads(code) {
      const series = indexOf!.get(code) ?? [];
      const fact = last(series);
      const yearly = fact && change(series, fact);
      if (yearly) return { text: formatChange(yearly.value), value: yearly.value, detail: `Indeed, ${periodLabel(fact.period)}`, facts: [fact, yearly.before] };
      const official_ = last(adsOf!.get(code));
      return official_ ? { text: formatChange(official_.value), value: official_.value, detail: `Eurostat, experimental, ${periodLabel(official_.period)}`, facts: [official_] } : null;
    },
    remote(code) {
      if (code === EU) return range([...remoteOf!].flatMap(([c, series]) => (EU_MEMBERS.includes(c) ? [{ code: c, value: last(series)!.value, facts: [last(series)!] }] : [])), formatPercent);
      const series = remoteOf!.get(code) ?? [];
      const fact = last(series);
      if (!fact) return null;
      const before = series.find((f) => f.period === yearBefore(fact.period));
      return { text: formatPercent(fact.value), value: fact.value, detail: `${periodLabel(fact.period)}${before ? `; era ${formatPercent(before.value)} um ano antes` : ""}`, facts: [fact] };
    },
    unemployment(code) {
      const fact = last(idleOf!.get(code));
      return fact ? { text: formatPercent(fact.value), value: fact.value, detail: fact.period, facts: [fact] } : null;
    },
    survey(code) {
      const facts = surveyOf!.get(code) ?? [];
      const fact = facts.find((f) => f.occupation === occupation.slug && f.segment === "p50");
      return fact ? { text: formatFact(fact), value: fact.value, detail: `${formatNumber(fact.sample ?? 0)} respostas, ${fact.period}`, facts: [fact] } : null;
    },
    surveyAll(code) {
      const fact = (surveyOf!.get(code) ?? []).find((f) => !f.occupation && f.segment === "p50");
      return fact ? { text: formatFact(fact), value: fact.value, detail: `${formatNumber(fact.sample ?? 0)} respostas, ${fact.period}`, facts: [fact] } : null;
    },
    official: (code) => officialSalary(officialOf!.get(code) ?? [], last(sectorOf!.get(code)), occupation),
    tax(code) {
      if (code === EU) return range(paid.map(({ c, pay }) => ({ code: c.country.code, value: pay.taxRate, facts: c.taxRates })), (v) => formatPercent(v, 0));
      const c = country.get(code);
      const pay = c && payOf(c);
      return pay ? { text: formatPercent(pay.taxRate, 0), value: pay.taxRate, detail: code === "BR" ? "INSS e Imposto de Renda de 2026" : `sobre a remuneração declarada, ${last(c.taxRates)?.period ?? ""}`, facts: c.taxRates } : null;
    },
    prices(code) {
      const level = (c: CountryFacts) => priceLevel(pricesOf(c)!);
      if (code === EU) return range(members.filter(pricesOf).map((c) => ({ code: c.country.code, value: level(c), facts: [c.ppp!, c.fx!] })), (v) => formatNumber(v));
      const c = country.get(code);
      return c && pricesOf(c) ? { text: formatNumber(level(c)), value: level(c), detail: c.ppp!.period, facts: [c.ppp!, c.fx!] } : null;
    },
    buying(code) {
      const text = (v: number) => formatMoney(v, "BRL");
      if (code === EU) return range(paid.flatMap(({ c, pay }) => (inReais(c, pay) === null ? [] : [{ code: c.country.code, value: inReais(c, pay)!, facts: payFacts(c) }])), text);
      const c = country.get(code);
      const pay = c && payOf(c);
      const value = pay ? inReais(c, pay) : null;
      return value === null ? null : { text: `${text(value)} por mês`, value, detail: code === "BR" ? "líquido" : `${formatMoney(pay!.net / 12, c!.country.currency)} líquidos`, facts: payFacts(c!) };
    },
    languages(code) {
      if (code === EU) return { text: "24 idiomas oficiais", detail: "vale o do país da vaga", facts: [] };
      const names = marketCountry(code)?.languages.map((l) => languageName(l).toLowerCase()) ?? [];
      return names.length ? { text: names.join(", "), facts: [] } : null;
    },
    english(code) {
      if (marketCountry(code)?.languages.includes("en")) return null;
      const fact = last(englishOf!.get(code));
      return fact ? { text: formatPercent(fact.value, 0), value: fact.value, detail: `${formatNumber(fact.sample ?? 0)} vagas lidas`, facts: [fact] } : null;
    },
    visa(code) {
      if (code === "BR") return { text: "não pesquisado", detail: "o Farol parte de quem já pode trabalhar no Brasil", facts: [] };
      const route = foreignerInfo(code === EU ? "ES" : code)?.routes[0];
      return route ? { text: route.name, detail: route.floors[0] && `a partir de ${formatFloor(route.floors[0])}`, facts: [], link: { label: route.source, href: route.url } } : null;
    },
  };
  for (const { segment } of EXPERIENCE)
    cells[segment] = (code) => {
      const fact = (surveyOf!.get(code) ?? []).find((f) => !f.occupation && f.segment === segment);
      return fact ? { text: formatFact(fact), value: fact.value, detail: `${formatNumber(fact.sample ?? 0)} respostas`, facts: [fact] } : null;
    };

  const row = (key: string, label: string, about?: string): TableRow => ({ key, label, about, cells: codes.map((code) => cells[key]!(code)) });
  const profession = occupationInText(occupation);
  const sections: TableSection[] = [
    {
      key: "demanda",
      title: "Demanda",
      rows: [
        row("employed", "Profissionais de tecnologia", "Pessoas que trabalham em tecnologia."),
        row("growth", "Crescimento em 3 anos", "Mudança no número de profissionais de tecnologia."),
        row("openings", "Vagas abertas", "Segundo pesquisas oficiais com empresas do setor de tecnologia."),
        row("ads", "Anúncios de vagas em um ano", "Mudança no número de anúncios on-line."),
        row("remote", "Vagas com trabalho remoto ou híbrido", "Parte dos anúncios de desenvolvimento de software."),
        row("unemployment", "Desemprego", "De todas as profissões."),
      ],
    },
    {
      key: "salarios",
      title: "Salário e custo de vida",
      rows: [
        row("surveyAll", "Remuneração declarada em tecnologia", "Mediana bruta de quem respondeu à pesquisa do Stack Overflow."),
        ...EXPERIENCE.map((e) => row(e.segment, e.label)),
        row("survey", `Em ${profession}`, "A mesma pesquisa, só nesta profissão."),
        row("official", "Estatística oficial da profissão", `Salário bruto em ${profession}.`),
        row("tax", "Imposto e contribuição", "Parte do salário bruto que não chega à pessoa solteira e sem filhos."),
        row("prices", "Custo de vida", "Nível de preços. Estados Unidos: 100."),
        row("buying", "O que o salário compra", "Salário líquido convertido para o que compra no Brasil."),
      ],
    },
    {
      key: "entrada",
      title: "Barreiras de entrada",
      rows: [
        row("languages", "Idiomas de trabalho"),
        row("english", "Vagas de tecnologia em inglês", "Entre as que o Farol leu, nos países de outro idioma."),
        row("visa", "Visto para trabalhar com tecnologia", "O caminho principal que o Farol conferiu. Os outros estão na página do país."),
      ],
    },
  ];
  return {
    columns: codes.map((code) => ({ code, name: placeName(code) })),
    // Linha sem nenhum país com dado só ocuparia espaço.
    sections: sections.map((s) => ({ ...s, rows: s.rows.filter((r) => r.cells.some(Boolean)) })).filter((s) => s.rows.length),
  };
}
