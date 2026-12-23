import "server-only";
import { languageName } from "@/lib/languages";
import { SENIORITY_LABELS, type Seniority } from "@/modules/sources/classify";
import { MARKET_COUNTRIES, placeName } from "./countries";
import { countryFacts, findFacts, groupBy, latestBy } from "./facts";
import { POSTING_SECTORS, type PostingSector, type TechGroup } from "./indicators";
import { OCCUPATIONS, occupationLabel } from "./occupations";
import { isoWeek, yearBefore } from "./periods";
import { WORLD, type Fact } from "./types";
import { MIN_SAMPLE } from "./vacancies";

/** Números das telas do mercado de trabalho, já no formato em que aparecem. */

/** Valor de hoje e a mudança em relação a um ano antes, quando a série alcança. */
export interface YearChange {
  fact: Fact;
  before: Fact | null;
}

export const lastOf = (series: readonly Fact[]): YearChange | null => {
  const fact = series.at(-1);
  return fact ? { fact, before: series.find((f) => f.period === yearBefore(fact.period)) ?? null } : null;
};
/** Mudança em % entre os dois. */
export const relativeChange = ({ fact, before }: YearChange): number | null => (before && before.value > 0 ? (fact.value / before.value - 1) * 100 : null);

const byValue = (a: YearChange, b: YearChange) => b.fact.value - a.fact.value;
const recentYears = (now: Date, years: number) => String(now.getUTCFullYear() - years);
/** Contas do Farol das últimas semanas: as mais velhas descrevem vagas que já fecharam. */
const recentWeeks = (now: Date) => isoWeek(new Date(now.getTime() - 8 * 7 * 86_400_000));

// ───────────────────────────── Vagas e demanda ─────────────────────────────

/** Países do índice de anúncios, na ordem dos gráficos. */
const INDEX_COUNTRIES = ["US", "GB", "CA", "DE", "FR", "AU"];

export interface IndexSeries {
  country: string;
  name: string;
  series: Fact[];
  latest: YearChange;
}

export interface EmploymentRow {
  country: string;
  name: string;
  people: Fact;
  employed: Fact;
  share: number;
  growth: { from: Fact; to: Fact; percent: number } | null;
}

export interface DemandView {
  index: IndexSeries[];
  /** Mudança em um ano dos anúncios de cada área, por país. */
  sectors: { key: PostingSector; label: string; changes: (YearChange | null)[] }[];
  employment: EmploymentRow[];
  openings: { country: string; name: string; value: YearChange }[];
  remote: { country: string; name: string; remote: YearChange; ai: YearChange | null }[];
}

export async function demandView(sector: PostingSector, now: Date): Promise<DemandView> {
  const [index, countries, sectorOpenings, canada, remote, ai] = await Promise.all([
    findFacts({ indicators: ["postings.index"] }),
    countryFacts(now),
    findFacts({ indicators: ["vacancies.tech_sector"], since: recentYears(now, 2) }),
    findFacts({ indicators: ["vacancies.occupation"], since: recentYears(now, 2) }),
    findFacts({ indicators: ["postings.remote_share"], segments: ["software"], since: recentYears(now, 2) }),
    findFacts({ indicators: ["postings.ai_share"], since: recentYears(now, 2) }),
  ]);
  const cells = groupBy(index, (f) => `${f.country}|${f.segment}`);
  const aiBy = groupBy(ai, (f) => f.country);

  const employment = countries.flatMap((c): EmploymentRow[] =>
    c.techEmployed && c.employed
      ? [
          {
            country: c.country.code,
            name: placeName(c.country.code),
            people: c.techEmployed,
            employed: c.employed,
            share: (c.techEmployed.value / c.employed.value) * 100,
            growth: c.growth ? { ...c.growth, percent: (c.growth.to.value / c.growth.from.value - 1) * 100 } : null,
          },
        ]
      : [],
  );

  // O Canadá só publica por profissão: a soma das profissões acompanhadas ocupa o lugar do setor.
  const byQuarter = groupBy(canada, (f) => f.period);
  const canadaTotals = [...byQuarter].map(([period, facts]): Fact => ({ ...facts[0]!, period, occupation: "", value: facts.reduce((n, f) => n + f.value, 0) }));
  const openings = [...groupBy([...sectorOpenings, ...canadaTotals], (f) => f.country)].map(([country, series]) => ({ country, name: placeName(country), value: lastOf(series)! })).sort((a, b) => byValue(a.value, b.value));

  return {
    index: INDEX_COUNTRIES.flatMap((country) => {
      const series = cells.get(`${country}|${sector}`);
      return series ? [{ country, name: placeName(country), series, latest: lastOf(series)! }] : [];
    }),
    sectors: Object.entries(POSTING_SECTORS).map(([key, label]) => ({ key: key as PostingSector, label, changes: INDEX_COUNTRIES.map((c) => lastOf(cells.get(`${c}|${key}`) ?? [])) })),
    employment: employment.sort((a, b) => b.people.value - a.people.value),
    openings,
    remote: [...groupBy(remote, (f) => f.country)].map(([country, series]) => ({ country, name: placeName(country), remote: lastOf(series)!, ai: lastOf(aiBy.get(country) ?? []) })).sort((a, b) => byValue(a.remote, b.remote)),
  };
}

// ───────────────────────────── Tecnologias ─────────────────────────────

/** Primeiro ano da pesquisa comparado com o último. */
const SURVEY_SINCE = "2021";
const TOP_TECHNOLOGIES = 12;

export interface TechnologyRow {
  name: string;
  /** Uso entre quem programa, na pesquisa mais recente. */
  usage: Fact;
  /** O mesmo em 2021, quando a tecnologia já estava na pesquisa. */
  first: Fact | null;
  /** Parte das vagas lidas pelo Farol que cita a tecnologia. */
  ads: Fact | null;
}

export interface TechnologiesView {
  usage: TechnologyRow[];
  /** Tecnologias mais pedidas nas vagas lidas, de todos os grupos. */
  asked: Fact[];
  /** Quantas pessoas programam em cada linguagem no país escolhido. */
  languages: YearChange[];
  languageCountries: { code: string; name: string }[];
}

/** Linguagens do trimestre mais recente, da mais usada para a menos. */
export const programmingLanguages = (pushers: readonly Fact[]): YearChange[] =>
  [...groupBy(pushers, (f) => f.segment)]
    .map(([, series]) => lastOf(series)!)
    .filter((c) => c.fact.period === pushers.at(-1)?.period)
    .sort(byValue);

export async function technologiesView(group: Exclude<TechGroup, "data">, country: string, now: Date): Promise<TechnologiesView> {
  const [usage, own, pushers, places] = await Promise.all([
    findFacts({ indicators: ["tech.usage"], segmentPrefix: `${group}:` }),
    findFacts({ indicators: ["farol.share"], countries: [WORLD], occupations: [""], segmentPrefix: "tech:", since: recentWeeks(now) }),
    findFacts({ indicators: ["code.pushers"], countries: [country] }),
    languageCountries(),
  ]);
  const year = usage.at(-1)?.period;
  const first = new Map(usage.filter((f) => f.period === SURVEY_SINCE).map((f) => [f.segment, f]));
  const week = own.at(-1)?.period;
  const asked = own.filter((f) => f.period === week).sort((a, b) => b.value - a.value);
  const askedBy = new Map(asked.map((f) => [f.segment.slice(5), f]));
  const nameOf = (f: Fact) => f.segment.slice(group.length + 1);
  return {
    usage: usage
      .filter((f) => f.period === year)
      .sort((a, b) => b.value - a.value)
      .slice(0, TOP_TECHNOLOGIES)
      .map((f) => ({ name: nameOf(f), usage: f, first: first.get(f.segment) ?? null, ads: askedBy.get(nameOf(f)) ?? null })),
    asked: asked.slice(0, 15),
    languages: programmingLanguages(pushers).slice(0, TOP_TECHNOLOGIES),
    languageCountries: places,
  };
}

/** Países com dado de linguagens, na ordem do catálogo. */
async function languageCountries(): Promise<{ code: string; name: string }[]> {
  const known = new Set((await findFacts({ indicators: ["code.pushers"], segments: ["Python"] })).map((f) => f.country));
  return MARKET_COUNTRIES.filter((c) => known.has(c.code)).map((c) => ({ code: c.code, name: placeName(c.code) }));
}

// ───────────────────────────── O que as vagas pedem ─────────────────────────────

export interface ShareRow {
  key: string;
  label: string;
  fact: Fact;
}

export interface RequirementsView {
  /** Vagas de tecnologia abertas que o Farol leu, no total ou da profissão. */
  open: Fact | null;
  /** Nulo quando a amostra é pequena demais para virar percentual. */
  shares: { education: ShareRow[]; languages: ShareRow[]; adLanguages: ShareRow[]; seniority: ShareRow[]; modes: ShareRow[]; technologies: ShareRow[]; fromBrazil: Fact | null; visa: Fact | null } | null;
  /** Profissões com amostra suficiente para filtrar. */
  occupations: { slug: string; label: string; count: number; enough: boolean }[];
  companies: Fact[];
}

const EDUCATION: Record<string, string> = { none: "Não cita diploma", equivalent: "Diploma ou experiência equivalente", degree: "Diploma, sem citar alternativa" };
const MODES: Record<string, string> = { REMOTE: "Remota", HYBRID: "Híbrida", ONSITE: "Presencial", UNKNOWN: "Não informa" };

export async function requirementsView(occupation: string, now: Date): Promise<RequirementsView> {
  const since = recentWeeks(now);
  const [open, shares, companies] = await Promise.all([
    findFacts({ indicators: ["farol.open"], countries: [WORLD], since }),
    findFacts({ indicators: ["farol.share"], countries: [WORLD], occupations: [occupation], since }),
    findFacts({ indicators: ["farol.company"], since }),
  ]);
  const week = open.at(-1)?.period;
  const counts = new Map(open.filter((f) => f.period === week).map((f) => [f.occupation, f]));
  const current = shares.filter((f) => f.period === week);
  const rows = (prefix: string, label: (key: string) => string): ShareRow[] =>
    current
      .filter((f) => f.segment.startsWith(`${prefix}:`))
      .map((fact) => ({ key: fact.segment, label: label(fact.segment.slice(prefix.length + 1)), fact }))
      .sort((a, b) => b.fact.value - a.fact.value);
  const one = (segment: string) => current.find((f) => f.segment === segment) ?? null;
  return {
    open: counts.get(occupation) ?? null,
    shares: current.length
      ? {
          education: rows("education", (k) => EDUCATION[k] ?? k),
          languages: rows("language", languageName),
          adLanguages: rows("ad", languageName),
          seniority: rows("seniority", (k) => (k === "UNKNOWN" ? "Não informa" : (SENIORITY_LABELS[k as Seniority] ?? k))),
          modes: rows("mode", (k) => MODES[k] ?? k),
          technologies: rows("tech", (k) => k).slice(0, 15),
          fromBrazil: one("remote:BR"),
          visa: one("visa:yes"),
        }
      : null,
    occupations: OCCUPATIONS.map((o) => ({ slug: o.slug, label: occupationLabel(o.slug), count: counts.get(o.slug)?.value ?? 0, enough: (counts.get(o.slug)?.value ?? 0) >= MIN_SAMPLE })).sort((a, b) => b.count - a.count),
    companies: [...latestBy(companies.filter((f) => f.period === week), (f) => f.segment).values()].sort((a, b) => b.value - a.value).slice(0, 12),
  };
}
