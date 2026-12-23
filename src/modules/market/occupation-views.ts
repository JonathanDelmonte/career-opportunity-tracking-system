import "server-only";
import { placeName } from "./countries";
import { countryFacts, findFacts, groupBy, latestBy } from "./facts";
import { HOURS_PER_YEAR, sameBuyingPower } from "./money";
import { OCCUPATIONS, type Occupation } from "./occupations";
import { isoWeek, periodYear } from "./periods";
import { payOf, pricesOf } from "./ranking";
import { EU, WORLD, type Fact } from "./types";

/** Profissões: a lista comparada e a página de cada uma. */

const recentWeeks = (now: Date) => isoWeek(new Date(now.getTime() - 8 * 7 * 86_400_000));

// ───────────────────────────── Lista ─────────────────────────────

export const OCCUPATION_ORDERS = {
  crescimento: "Crescimento",
  salario: "Salário",
  vagas: "Vagas lidas",
} as const;
export type OccupationOrder = keyof typeof OCCUPATION_ORDERS;

export interface OccupationRow {
  occupation: Occupation;
  growth: Fact | null;
  openings: Fact | null;
  us: Fact | null;
  gb: Fact | null;
  /** Por hora. */
  ca: Fact | null;
  /** Por mês. */
  br: Fact | null;
  open: Fact | null;
}

export async function occupationList(order: OccupationOrder, now: Date): Promise<OccupationRow[]> {
  const [growth, openings, yearly, hourly, monthly, own] = await Promise.all([
    findFacts({ indicators: ["jobs.growth"] }),
    findFacts({ indicators: ["jobs.openings"] }),
    findFacts({ indicators: ["salary.year"], segments: ["p50"] }),
    findFacts({ indicators: ["salary.hour"], segments: ["p50"] }),
    findFacts({ indicators: ["salary.month"], segments: ["p50"] }),
    findFacts({ indicators: ["farol.open"], countries: [WORLD], since: recentWeeks(now) }),
  ]);
  const by = (facts: readonly Fact[]) => latestBy(facts, (f) => `${f.country}|${f.occupation}`);
  const [g, o, y, h, m, w] = [growth, openings, yearly, hourly, monthly, own].map(by) as Map<string, Fact>[];
  const rows = OCCUPATIONS.map(
    (occupation): OccupationRow => ({
      occupation,
      growth: g!.get(`US|${occupation.slug}`) ?? null,
      openings: o!.get(`US|${occupation.slug}`) ?? null,
      us: y!.get(`US|${occupation.slug}`) ?? null,
      gb: y!.get(`GB|${occupation.slug}`) ?? null,
      ca: h!.get(`CA|${occupation.slug}`) ?? null,
      br: m!.get(`BR|${occupation.slug}`) ?? null,
      open: w!.get(`${WORLD}|${occupation.slug}`) ?? null,
    }),
  );
  const value = (r: OccupationRow) => ({ crescimento: r.growth, salario: r.us, vagas: r.open })[order]?.value ?? -Infinity;
  return rows.sort((a, b) => value(b) - value(a) || a.occupation.label.localeCompare(b.occupation.label, "pt-BR"));
}

// ───────────────────────────── Uma profissão ─────────────────────────────

const PERCENTILES = ["p10", "p25", "p50", "p75", "p90"] as const;
export type Percentile = (typeof PERCENTILES)[number];

/** Como a fonte publica o salário, e quantas vezes isso cabe em um ano. */
const PER_YEAR = { "salary.year": 1, "salary.month": 12, "salary.hour": HOURS_PER_YEAR } as const;

export interface SalaryRange {
  country: string;
  name: string;
  /** Valores da fonte, por ano, mês ou hora, em moeda local. O Censo do Brasil só tem a mediana. */
  facts: Partial<Record<Percentile, Fact>>;
  /** Os mesmos valores por ano, em dólares com o mesmo poder de compra, para dividir o eixo. */
  real: Partial<Record<Percentile, number>>;
  /** Taxa de paridade usada, do ano do salário ou do mais próximo. */
  ppp: Fact;
}

export interface OccupationPay {
  country: string;
  name: string;
  salary: Fact;
  /** Líquido por mês, em moeda local e no que compra no Brasil. */
  net: number;
  currency: string;
  inBrazil: number;
}

export interface OccupationView {
  occupation: Occupation;
  ranges: SalaryRange[];
  /** Quantas pessoas trabalham na profissão no Brasil, pelo Censo 2022. */
  inBrazil: Fact | null;
  pay: OccupationPay[];
  /** Mediana da União Europeia inteira, sem imposto nem preço, que mudam de país para país. */
  europe: Fact | null;
  outlook: { growth: Fact; employed: Fact | null; projected: Fact | null; openings: Fact | null } | null;
  canada: { openings: Fact[]; offered: Fact | null };
  education: Fact[];
  jobZone: Fact | null;
  technologies: Fact[];
  /** Vagas abertas que o Farol leu e, com amostra suficiente, as tecnologias que elas pedem. */
  open: Fact | null;
  asked: Fact[];
  places: Fact[];
}

export const EDUCATION_LABELS: Record<string, string> = { none: "Ensino médio ou menos", short: "Curso técnico ou tecnólogo", bachelor: "Graduação", graduate: "Pós-graduação" };
const EDUCATION_ORDER = Object.keys(EDUCATION_LABELS);
/** Ritmo do crescimento projetado, na escala do BLS. */
export const PACE_LABELS: Record<string, string> = {
  decline: "deve encolher",
  little: "quase não deve mudar",
  slower: "cresce menos que a média",
  average: "cresce como a média",
  faster: "cresce mais que a média",
  much_faster: "cresce bem mais que a média",
};

export async function occupationView(occupation: Occupation, now: Date): Promise<OccupationView> {
  const only = { occupations: [occupation.slug] };
  const [salaries, survey, outlook, canada, requirements, own, parity, countries] = await Promise.all([
    findFacts({ indicators: ["salary.year", "salary.hour", "salary.month"], ...only }),
    findFacts({ indicators: ["salary.survey_usd"], segments: ["p50"], ...only }),
    findFacts({ indicators: ["jobs.growth", "jobs.employed", "jobs.projected", "jobs.openings"], ...only }),
    findFacts({ indicators: ["vacancies.occupation", "salary.offered_hour"], ...only }),
    findFacts({ indicators: ["req.education", "req.job_zone", "req.technology"], ...only }),
    findFacts({ indicators: ["farol.open", "farol.share"], since: recentWeeks(now), ...only }),
    findFacts({ indicators: ["price.ppp"], countries: ["BR", "US", "GB", "CA"] }),
    countryFacts(now),
  ]);
  const country = new Map(countries.map((c) => [c.country.code, c]));
  const brazil = pricesOf(country.get("BR")!);
  const parityOf = groupBy(parity, (f) => f.country);

  const ranges = [...groupBy(salaries, (f) => f.country)].flatMap(([code, facts]): SalaryRange[] => {
    const byPercentile = latestBy(facts, (f) => f.segment);
    const median = byPercentile.get("p50");
    const year = median ? periodYear(median.period) : 0;
    const ppp = [...(parityOf.get(code) ?? [])].sort((a, b) => Math.abs(periodYear(a.period) - year) - Math.abs(periodYear(b.period) - year))[0];
    if (!median || !ppp) return [];
    const times = PER_YEAR[median.indicator as keyof typeof PER_YEAR];
    const picked = PERCENTILES.flatMap((p) => (byPercentile.has(p) ? [[p, byPercentile.get(p)!] as const] : []));
    return [{ country: code, name: placeName(code), ppp, facts: Object.fromEntries(picked), real: Object.fromEntries(picked.map(([p, f]) => [p, (f.value * times) / ppp.value])) }];
  });

  const pay = survey.flatMap((salary): OccupationPay[] => {
    const c = country.get(salary.country);
    const result = c && payOf(c, salary);
    if (!result || !brazil) return [];
    return [{ country: salary.country, name: placeName(salary.country), salary, net: result.net / 12, currency: c.country.currency, inBrazil: sameBuyingPower(result.net / 12, pricesOf(c)!, brazil) }];
  });

  const find = (facts: readonly Fact[], indicator: string, code: string) => facts.filter((f) => f.indicator === indicator && f.country === code).at(-1) ?? null;
  const growth = find(outlook, "jobs.growth", "US");
  const week = own.at(-1)?.period;
  const current = own.filter((f) => f.period === week);
  return {
    occupation,
    ranges: ranges.sort((a, b) => (b.real.p50 ?? 0) - (a.real.p50 ?? 0)),
    inBrazil: find(outlook, "jobs.employed", "BR"),
    pay: pay.sort((a, b) => b.inBrazil - a.inBrazil),
    europe: survey.find((f) => f.country === EU) ?? null,
    outlook: growth ? { growth, employed: find(outlook, "jobs.employed", "US"), projected: find(outlook, "jobs.projected", "US"), openings: find(outlook, "jobs.openings", "US") } : null,
    canada: { openings: canada.filter((f) => f.indicator === "vacancies.occupation"), offered: find(canada, "salary.offered_hour", "CA") },
    education: requirements.filter((f) => f.indicator === "req.education").sort((a, b) => EDUCATION_ORDER.indexOf(a.segment) - EDUCATION_ORDER.indexOf(b.segment)),
    jobZone: find(requirements, "req.job_zone", "US"),
    // Primeiro as que estão em alta e são pedidas (2), depois as só pedidas (1).
    technologies: requirements.filter((f) => f.indicator === "req.technology").sort((a, b) => b.value - a.value || a.segment.localeCompare(b.segment, "pt-BR")),
    open: current.find((f) => f.indicator === "farol.open" && f.country === WORLD) ?? null,
    asked: current.filter((f) => f.indicator === "farol.share" && f.country === WORLD && f.segment.startsWith("tech:")).sort((a, b) => b.value - a.value).slice(0, 12),
    places: current.filter((f) => f.indicator === "farol.open" && f.country !== WORLD).sort((a, b) => b.value - a.value).slice(0, 8),
  };
}
