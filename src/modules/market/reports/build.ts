import "server-only";
import type { MarketContext } from "../context";
import { profileRanking } from "../context";
import { compareCountries } from "../comparison";
import { inPlace, ofPlace, placeName } from "../countries";
import { countryFacts } from "../facts";
import { foreignerInfo, formatFloor } from "../foreigners";
import { countOf, formatChange, formatCount, formatFact, formatMoney, formatNumber, formatPercent } from "../format";
import { sameBuyingPower } from "../money";
import { EDUCATION_LABELS, PACE_LABELS, occupationView, type OccupationView, type Percentile } from "../occupation-views";
import type { Occupation } from "../occupations";
import { periodLabel, yearBefore } from "../periods";
import { COMPONENTS, payOf, pricesOf, type CountryFacts, type RankedCountry } from "../ranking";
import { weakest } from "../reliability";
import { sourceRefs } from "../sources";
import { factsOf, readyTable, type Cell, type FactTable, type TableRow } from "../tables";
import { EU, type Fact } from "../types";
import { REPORT_VERSION, reportSource, sourceOf, type ReportBlock, type ReportChart, type ReportData } from "./model";

/** Monta os relatórios com os números que as telas mostram hoje. */

/** `joined`: as fontes aparecem uma vez para o quadro todo, porque cada linha junta quase as mesmas. */
type Draft = Omit<ReportBlock, "table" | "providers" | "trust"> & { table: FactTable; joined?: boolean };

const PAY_NOTE = "Remuneração mediana declarada ao Stack Overflow, sem o imposto do país, trocada pelo que compra no Brasil.";

/** "Brasil, Canadá e Portugal". */
export const listOf = (items: readonly string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(", ")} e ${items.at(-1)}` : (items[0] ?? ""));

/** Quadro de uma seção só. `item`: o que há em cada linha ("País"). */
const single = (item: string, columns: FactTable["columns"], rows: TableRow[]): FactTable => ({ columns, sections: [{ key: "linhas", title: item, rows }] });

/** Barras do que o salário líquido compra no Brasil, do maior para o menor. */
function payChart(pays: readonly { code: string; value: number }[], description: string): ReportChart | null {
  if (pays.length < 2) return null;
  const bars = [...pays].sort((a, b) => b.value - a.value).map((p) => ({ label: placeName(p.code), code: p.code, value: p.value, text: formatMoney(p.value, "BRL") }));
  return { title: "O que o salário compra, por mês", description, bars };
}

function finish(drafts: Draft[], highlights: ReportData["highlights"], chart: ReportChart | null, now: Date): ReportData {
  // Um quadro sem nenhuma linha com dado não entra.
  const blocks = drafts.filter((d) => d.table.sections.some((s) => s.rows.length));
  const facts = blocks.flatMap((b) => factsOf(b.table.sections.flatMap((s) => s.rows)));
  return {
    version: REPORT_VERSION,
    highlights,
    chart,
    blocks: blocks.map(({ table, joined, ...block }) => {
      const { columns, sections } = readyTable(table, now);
      const rows = sections.flatMap((s) => s.rows);
      if (!joined && new Set(rows.map(sourceOf)).size > 1) return { ...block, table: { columns, sections } };
      return {
        ...block,
        table: { columns, sections: sections.map((s) => ({ ...s, rows: s.rows.map((r) => ({ ...r, providers: [], trust: null })) })) },
        providers: [...new Set(rows.flatMap((r) => r.providers))],
        trust: weakest(rows.flatMap((r) => (r.trust ? [r.trust] : []))),
      };
    }),
    sources: sourceRefs(facts, now).map(reportSource),
  };
}

// ───────────────────────────── Países ─────────────────────────────

function rankingTable(rows: readonly RankedCountry[], total: number, weights: MarketContext["weights"]): FactTable {
  const parts = rows[0]?.components ?? [];
  return single(
    "País",
    [{ name: "Nota" }, ...parts.map((p) => ({ name: COMPONENTS[p.key].label }))],
    [...rows]
      .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
      .map((r) => ({
        key: r.code,
        label: r.name,
        code: r.code,
        cells: [
          r.score === null ? { text: "sem nota", detail: r.missing.join("; "), facts: [] } : { text: String(r.score), value: r.score, detail: `${r.position}º de ${total}`, facts: [] },
          ...r.components.map((c): Cell | null => (c.score === null ? null : { text: c.short, detail: `${Math.round(c.score)} de 100, peso ${weights[c.key]}`, facts: c.facts })),
        ],
      })),
  );
}

function visaTable(codes: readonly string[]): FactTable {
  const rows = codes.flatMap((code): TableRow[] => {
    // O Cartão Azul, que vale em quase toda a União Europeia, está na ficha de qualquer país dela.
    const info = code === EU ? foreignerInfo("ES") : foreignerInfo(code);
    return (info?.routes ?? []).map((route, i) => ({
      key: `${code}-${i}`,
      label: placeName(code),
      code,
      cells: [
        { text: route.name, facts: [], link: { label: route.source, href: route.url } },
        { text: route.floors.map((f) => `${formatFloor(f)}: ${f.who}`).join(". ") || "sem valor fixo", facts: [] },
        { text: route.rules.join(" "), facts: [] },
      ],
    }));
  });
  return single("País", [{ name: "Visto" }, { name: "Salário mínimo" }, { name: "Regras" }], rows);
}

type Measured = { code: string; value: number };
const measure = (facts: readonly CountryFacts[], value: (c: CountryFacts) => number | null): Measured[] =>
  facts.flatMap((c) => (value(c) === null ? [] : [{ code: c.country.code, value: value(c)! }]));

/** O país com o maior (ou menor) valor. Precisa de pelo menos dois com dado. */
function extreme(known: readonly Measured[], pick: "max" | "min"): Measured | null {
  if (known.length < 2) return null;
  return [...known].sort((a, b) => (pick === "max" ? b.value - a.value : a.value - b.value))[0]!;
}

/** O que o salário declarado compra no Brasil, por mês, depois do imposto. */
function buyingPower(facts: readonly CountryFacts[], brazil: CountryFacts): Measured[] {
  const home = pricesOf(brazil);
  return measure(facts, (c) => {
    const pay = payOf(c);
    return pay && home ? sameBuyingPower(pay.net / 12, pricesOf(c)!, home) : null;
  });
}

function countryHighlights(facts: readonly CountryFacts[], pays: readonly Measured[], ranking: readonly RankedCountry[], context: MarketContext): ReportData["highlights"] {
  const out: ReportData["highlights"] = [];
  const scored = ranking.filter((r) => r.score !== null).sort((a, b) => a.position! - b.position!);
  if (scored.length > 1) out.push({ text: `Com os pesos do perfil ${context.profile.label}, a ordem é ${listOf(scored.map((r) => `${r.name} (${r.score})`))}.`, personal: true });
  const pay = extreme(pays, "max");
  if (pay) out.push({ text: `O salário declarado em tecnologia compra mais ${inPlace(pay.code)}: o mesmo que ${formatMoney(pay.value, "BRL")} por mês no Brasil, já sem o imposto.` });
  const growth = extreme(measure(facts, (c) => (c.growth ? (c.growth.to.value / c.growth.from.value - 1) * 100 : null)), "max");
  if (growth) out.push({ text: `O emprego em tecnologia que mais cresceu em três anos foi o ${ofPlace(growth.code)}: ${formatChange(growth.value)}.` });
  const idle = extreme(measure(facts, (c) => c.unemployment?.value ?? null), "min");
  if (idle) out.push({ text: `O desemprego é menor ${inPlace(idle.code)}: ${formatPercent(idle.value)}.` });
  const depends = ranking.filter((r) => r.components.some((c) => c.key === "rights" && c.score !== null && c.score < 50)).map((r) => r.name);
  if (depends.length) out.push({ text: `O perfil depende de visto de trabalho em: ${listOf(depends)}.`, personal: true });
  return out;
}

export async function countriesReport(codes: readonly string[], occupation: Occupation, context: MarketContext, now: Date): Promise<{ title: string; data: ReportData }> {
  const [comparison, ranking, all] = await Promise.all([compareCountries(codes, occupation, now), profileRanking(context, now), countryFacts(now, { young: context.young })]);
  const chosen = ranking.filter((r) => codes.includes(r.code));
  const total = ranking.filter((r) => r.score !== null).length;
  const facts = all.filter((c) => codes.includes(c.country.code));
  const drafts: Draft[] = [
    { key: "ranking", title: `Nota para o perfil ${context.profile.label}`, description: "Cada parte vai de 0 a 100. A nota é a média com os pesos do ranking.", table: rankingTable(chosen, total, context.weights), personal: true, joined: true },
    { key: "comparacao", title: "Países lado a lado", description: "O mesmo dado de cada país, com a data ou a amostra de cada número.", table: comparison },
    { key: "vistos", title: "Condições para profissionais estrangeiros", description: "O que as páginas oficiais pedem de quem não tem cidadania nem residência. Confirme no endereço antes de decidir.", table: visaTable(codes) },
  ];
  const pays = buyingPower(facts, all.find((c) => c.country.code === "BR")!);
  return {
    title: `${occupation.label}: ${listOf(codes.map(placeName))}`,
    data: finish(drafts, countryHighlights(facts, pays, chosen, context), payChart(pays, PAY_NOTE), now),
  };
}

// ───────────────────────────── Profissão ─────────────────────────────

const PERCENTILE_NAMES: Record<Percentile, string> = { p10: "10% ganham menos que", p25: "25% ganham menos que", p50: "Mediana", p75: "25% ganham mais que", p90: "10% ganham mais que" };
const fact = (f: Fact | null | undefined, detail?: string): Cell | null => (f ? { text: formatFact(f), value: f.value, detail: detail ?? periodLabel(f.period), facts: [f] } : null);

function occupationDrafts(v: OccupationView): Draft[] {
  const percentiles = Object.keys(PERCENTILE_NAMES) as Percentile[];
  const salary = single(
    "País",
    [...percentiles.map((p) => ({ name: PERCENTILE_NAMES[p] })), { name: "Mediana na mesma escala" }],
    v.ranges.map((r) => ({
      key: r.country,
      label: r.name,
      code: r.country,
      cells: [...percentiles.map((p) => fact(r.facts[p])), { text: `${formatMoney(r.real.p50!, "USD")} por ano`, value: r.real.p50, detail: "em dólares com o mesmo poder de compra", facts: [r.ppp] }],
    })),
  );
  const pay = single(
    "País",
    [{ name: "Compra no Brasil, por mês" }, { name: "Salário declarado" }, { name: "Líquido no país" }],
    v.pay.map((p) => ({
      key: p.country,
      label: p.name,
      code: p.country,
      cells: [
        { text: formatMoney(p.inBrazil, "BRL"), value: p.inBrazil, facts: [] },
        fact(p.salary, `${formatNumber(p.salary.sample ?? 0)} respostas, ${p.salary.period}`),
        { text: `${formatMoney(p.net, p.currency)} por mês`, value: p.net, facts: [] },
      ],
    })),
  );
  const { outlook, canada } = v;
  const last = canada.openings.at(-1);
  const before = last && canada.openings.find((f) => f.period === yearBefore(last.period));
  const outlookRows: TableRow[] = [
    { key: "growth", label: "Crescimento projetado, Estados Unidos", cells: [outlook ? { ...fact(outlook.growth, `${PACE_LABELS[outlook.growth.segment] ?? "projeção"}, até ${outlook.growth.period}`)! } : null] },
    { key: "employed", label: "Pessoas empregadas, Estados Unidos", cells: [fact(outlook?.employed)] },
    { key: "projected", label: "Emprego projetado, Estados Unidos", cells: [fact(outlook?.projected)] },
    { key: "openings", label: "Vagas por ano na projeção, Estados Unidos", cells: [fact(outlook?.openings, "por crescimento e por troca de quem sai")] },
    { key: "canada", label: "Vagas abertas, Canadá", cells: [fact(last, last && `${periodLabel(last.period)}${before ? `; eram ${formatCount(before.value)} um ano antes` : ""}`)] },
    { key: "offered", label: "Salário oferecido, Canadá", cells: [fact(canada.offered)] },
    { key: "brazil", label: "Pessoas na profissão, Brasil", cells: [fact(v.inBrazil)] },
  ];
  const known = (rows: TableRow[]) => rows.filter((r) => r.cells.some(Boolean));
  const names = (level: number) => v.technologies.filter((t) => t.value === level);
  const technologies = (key: string, label: string, facts: Fact[]): TableRow => ({ key, label, cells: [facts.length ? { text: facts.map((t) => t.segment).join(", "), facts } : null] });
  return [
    { key: "salarios", title: "Faixa de salário", description: "Estatística oficial de cada país, valores brutos.", table: salary },
    { key: "perspectiva", title: "Perspectiva e vagas", table: single("Medida", [{ name: "Valor" }], known(outlookRows)) },
    { key: "compra", title: "Onde o salário compra mais", description: PAY_NOTE, table: pay },
    {
      key: "formacao",
      title: "Formação exigida nos Estados Unidos",
      description: "O que quem trabalha na profissão diz ser exigido para começar.",
      table: single("Formação", [{ name: "Parte das pessoas" }], v.education.map((e) => ({ key: e.segment, label: EDUCATION_LABELS[e.segment] ?? e.segment, cells: [{ text: formatPercent(e.value, 0), value: e.value, facts: [e] }] }))),
    },
    {
      key: "tecnologias",
      title: "Tecnologias da profissão",
      table: single("Situação", [{ name: "Nas vagas dos Estados Unidos" }], known([technologies("hot", "Pedidas e em alta", names(2)), technologies("asked", "Pedidas", names(1))])),
    },
    {
      key: "pedidos",
      title: "O que as vagas lidas pelo Farol pedem",
      description: v.open ? `Parte das ${formatNumber(v.open.value)} vagas da profissão, até a ${periodLabel(v.open.period)}.` : undefined,
      table: single("Tecnologia", [{ name: "Parte das vagas" }], v.asked.map((f) => ({ key: f.segment, label: f.segment.replace(/^tech:/, ""), cells: [{ text: formatPercent(f.value, 0), value: f.value, facts: [f] }] }))),
    },
    {
      key: "definicoes",
      title: "Como cada país define a profissão",
      table: single("País", [{ name: "Observação" }], Object.entries(v.occupation.notes ?? {}).map(([code, note]) => ({ key: code, label: placeName(code), code, cells: [{ text: note, facts: [] }] }))),
    },
  ];
}

function occupationHighlights(v: OccupationView): ReportData["highlights"] {
  const out: string[] = [];
  const { outlook } = v;
  if (outlook)
    out.push(`Nos Estados Unidos, o emprego na profissão ${outlook.growth.value < 0 ? `deve encolher ${formatPercent(-outlook.growth.value, 0)}` : `deve crescer ${formatPercent(outlook.growth.value, 0)}`} até ${outlook.growth.period}${outlook.openings ? `, com ${countOf(outlook.openings.value, "vagas")} por ano` : ""}.`);
  const [top, low] = [v.ranges[0], v.ranges.at(-1)];
  if (top && low && top !== low) out.push(`Em dólares com o mesmo poder de compra, a mediana oficial vai de ${formatMoney(low.real.p50!, "USD")} por ano ${inPlace(low.country)} a ${formatMoney(top.real.p50!, "USD")} ${inPlace(top.country)}.`);
  if (v.pay.length > 2) out.push(`Depois do imposto e do custo de vida, o salário declarado compra mais ${listOf(v.pay.slice(0, 3).map((p) => inPlace(p.country)))}.`);
  const school = [...v.education].sort((a, b) => b.value - a.value)[0];
  if (school) out.push(`${formatPercent(school.value, 0)} de quem trabalha na profissão nos Estados Unidos diz que o nível exigido para começar é ${(EDUCATION_LABELS[school.segment] ?? "").toLowerCase()}.`);
  if (v.asked.length > 2 && v.open) out.push(`Nas ${formatNumber(v.open.value)} vagas que o Farol leu, as tecnologias mais pedidas são ${listOf(v.asked.slice(0, 3).map((f) => `${f.segment.replace(/^tech:/, "")} (${formatPercent(f.value, 0)})`))}.`);
  return out.map((text) => ({ text }));
}

export async function occupationReport(occupation: Occupation, now: Date): Promise<{ title: string; data: ReportData }> {
  const view = await occupationView(occupation, now);
  const chart = payChart(view.pay.map((p) => ({ code: p.country, value: p.inBrazil })), PAY_NOTE);
  return { title: occupation.label, data: finish(occupationDrafts(view), occupationHighlights(view), chart, now) };
}
