import { createHash } from "node:crypto";
import { EU_MEMBERS } from "@/lib/countries";
import { INDEED_COUNTRIES } from "@/modules/market/connectors/indeed";
import { MARKET_COUNTRIES } from "@/modules/market/countries";
import { MARKET_DATASETS, type DatasetKey } from "@/modules/market/datasets";
import { OCCUPATIONS } from "@/modules/market/occupations";
import { ensureMarketFeeds, feedKey, refreshDataset, storeReading } from "@/modules/market/refresh";
import { TECHNOLOGIES } from "@/modules/market/technologies";
import { WORLD, type Observation } from "@/modules/market/types";
import { recordFeedSuccess } from "@/modules/search/feed-state";
import { day } from "../dates";

/**
 * Números de mercado INVENTADOS, no formato de cada fonte e até o último período completo antes de hoje. Só servem
 * para ver as telas. As tabelas que acompanham o Farol (EUA, Reino Unido, Canadá e pesquisa de salários) são as de verdade.
 */

const YEAR = Number(day().slice(0, 4));
const MONTH = Number(day().slice(5, 7));
const YEARS = (n: number) => Array.from({ length: n }, (_, i) => String(YEAR - n + i));
const MONTHS = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(YEAR, MONTH - 1 - n + i, 1)).toISOString().slice(0, 7));
const QUARTERS = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const quarter = YEAR * 4 + Math.floor((MONTH - 1) / 3) - n + i;
    return `${Math.floor(quarter / 4)}-Q${(quarter % 4) + 1}`;
  });

/** Um número entre 0 e 1, sempre o mesmo para as mesmas palavras. */
const draw = (...words: (string | number)[]) => createHash("sha256").update(words.join("|")).digest().readUInt32BE() / 2 ** 32;
const between = (min: number, max: number, ...words: (string | number)[]) => Math.round((min + draw(...words) * (max - min)) * 100) / 100;
/** Uma série que anda devagar de um período para o outro. */
const series = (periods: string[], first: number, growth: number, ...words: (string | number)[]) =>
  periods.map((period, i) => ({ period, value: Math.round(first * (1 + growth * i) * (0.97 + 0.06 * draw(period, ...words)) * 100) / 100 }));

const ALL = MARKET_COUNTRIES.map((c) => c.code);
const EUROPE = [...MARKET_COUNTRIES.filter((c) => EU_MEMBERS.includes(c.code)).map((c) => c.code), "NO", "IS", "CH", "EU"];
const EU_ONLY_TAX = ["BG", "CY", "HR", "MT", "RO"];
const OECD = ALL.filter((c) => !["BR", "SG", "AE", "IN", "AR", "UY", "PY", "PE", "ZA", "UA", "RS", ...EU_ONLY_TAX].includes(c));
/** Unidades da moeda por dólar, só na ordem de grandeza. */
const FX: Record<string, number> = { USD: 1, EUR: 0.9, GBP: 0.8, CHF: 0.9, CAD: 1.35, AUD: 1.5, NZD: 1.65, SGD: 1.35, BRL: 5.4, JPY: 150, KRW: 1400, INR: 85, ARS: 1000, CLP: 950, COP: 4100, PYG: 7500, HUF: 360, ISK: 135, RSD: 105 };
const fx = (currency: string) => FX[currency] ?? 10;
/** O que um dólar compra no país, em relação aos Estados Unidos. */
const prices = (country: string) => (country === "US" ? 1 : between(0.4, 1.1, "preços", country));

const each = (countries: readonly string[], make: (country: string) => Observation[]) => countries.flatMap(make);

/** Imposto e salário médio em três faixas de renda. */
const taxes = (countries: readonly string[], currencyOf: (country: string) => string) =>
  each(countries, (country) =>
    ([["aw67", 0.67, 0.75], ["aw100", 1, 1], ["aw167", 1.67, 1.3]] as const).flatMap(([segment, pay, weight]) =>
      YEARS(3).flatMap((period, i): Observation[] => [
        { indicator: "tax.net_rate", country, segment, period, value: Math.round(between(8, 36, "imposto", country) * weight * 100) / 100 },
        { indicator: "tax.gross_wage", country, segment, period, currency: currencyOf(country), value: Math.round(between(25_000, 80_000, "salário", country) * prices(country) * fx(currencyOf(country)) * pay * (1 + i * 0.04)) },
      ]),
    ),
  );

const currency = (country: string) => MARKET_COUNTRIES.find((c) => c.code === country)?.currency ?? "EUR";
const LANGUAGES = TECHNOLOGIES.filter((t) => t.group === "language").map((t) => t.name).slice(0, 12);
const canadian = OCCUPATIONS.filter((o) => o.ca);

const READINGS: Partial<Record<DatasetKey, () => Observation[]>> = {
  worldbank: () => [
    ...each(ALL, (country) =>
      YEARS(6).flatMap((period): Observation[] => [
        { indicator: "price.fx", country, period, currency: currency(country), value: fx(currency(country)) },
        { indicator: "price.ppp", country, period, currency: currency(country), value: Math.round(fx(currency(country)) * prices(country) * 1000) / 1000 },
      ]),
    ),
    ...each([...ALL, "EU"], (country) => [
      ...series(YEARS(6), between(3, 11, "desemprego", country), -0.01, country).map((p) => ({ indicator: "labour.unemployment", country, ...p })),
      ...series(YEARS(6), between(8, 26, "jovens", country), -0.01, country, "jovens").map((p) => ({ indicator: "labour.unemployment_youth", country, ...p })),
    ]),
  ],
  ilostat: () =>
    each(ALL.slice(0, 48), (country) => {
      const employed = between(400_000, 40_000_000, "ocupados", country);
      return [
        ...series(YEARS(8), employed, 0.01, country).map((p) => ({ indicator: "labour.employed", country, ...p, value: Math.round(p.value) })),
        ...series(YEARS(8), employed * 0.02, 0.05, country, "profissionais").map((p) => ({ indicator: "tech.employed", country, segment: "professionals", ...p, value: Math.round(p.value) })),
        ...series(YEARS(8), employed * 0.007, 0.02, country, "técnicos").map((p) => ({ indicator: "tech.employed", country, segment: "technicians", ...p, value: Math.round(p.value) })),
      ];
    }),
  eurostat_ict: () =>
    each(EUROPE, (country) => [
      ...series(YEARS(8), between(2.5, 6, "parcela", country), 0.04, country).map((p) => ({ indicator: "tech.share", country, ...p })),
      ...series(YEARS(8), between(20_000, 1_500_000, "especialistas", country), 0.05, country).map((p) => ({ indicator: "tech.employed", country, segment: "broad", ...p, value: Math.round(p.value) })),
    ]),
  eurostat_ads: () =>
    each(EUROPE, (country) => [
      ...series(QUARTERS(11), between(4, 18, "anúncios", country), 0.01, country).map((p) => ({ indicator: "ads.tech_share", country, ...p })),
      ...QUARTERS(11).map((period) => ({ indicator: "ads.tech_change", country, period, value: between(-30, 40, "variação", country, period) })),
    ]),
  eurostat_vacancies: () =>
    each(EUROPE, (country) => [
      ...series(QUARTERS(11), between(1, 5, "taxa", country), 0, country).map((p) => ({ indicator: "vacancies.tech_rate", country, ...p })),
      ...series(QUARTERS(11), between(200, 50_000, "vagas", country), 0.01, country).map((p) => ({ indicator: "vacancies.tech_sector", country, ...p, value: Math.round(p.value) })),
    ]),
  eurostat_earnings: () =>
    each(EUROPE, (country) => [
      { indicator: "salary.sector_year", country, segment: "professionals", period: "2022", currency: "EUR", value: Math.round(between(25_000, 90_000, "setor", country)) },
      { indicator: "salary.sector_year", country, segment: "technicians", period: "2022", currency: "EUR", value: Math.round(between(18_000, 60_000, "setor", country)) },
    ]),
  eurostat_tax: () => taxes(EU_ONLY_TAX, () => "EUR"),
  oecd_tax: () => taxes(OECD, currency),
  ibge_census: () =>
    ["", ...OCCUPATIONS.filter((o) => o.br).map((o) => o.slug)].flatMap((occupation): Observation[] => {
      const base = { country: "BR", occupation, period: "2022" };
      const median = Math.round(between(2500, 9000, "censo", occupation));
      return [
        { indicator: "jobs.employed", ...base, value: Math.round(between(5000, 400_000, "ocupados", occupation)) },
        { indicator: "salary.month", ...base, segment: "p50", currency: "BRL", value: median },
        { indicator: "salary.month", ...base, segment: "mean", currency: "BRL", value: Math.round(median * 1.25) },
      ];
    }),
  statcan_employment: () => [
    ...series(YEARS(9), 19_000_000, 0.012).map((p) => ({ indicator: "labour.employed", country: "CA", ...p, value: Math.round(p.value) })),
    ...series(YEARS(9), 560_000, 0.06).map((p) => ({ indicator: "tech.employed", country: "CA", ...p, value: Math.round(p.value) })),
  ],
  statcan_vacancies: () =>
    canadian.flatMap(({ slug: occupation }) => [
      ...series(QUARTERS(9), between(28, 60, "hora", occupation), 0.01, occupation).map((p) => ({ indicator: "salary.offered_hour", country: "CA", occupation, currency: "CAD", ...p })),
      ...series(QUARTERS(9), between(100, 3500, "vagas", occupation), -0.01, occupation).map((p) => ({ indicator: "vacancies.occupation", country: "CA", occupation, ...p, value: Math.round(p.value) })),
    ]),
  ons_vacancies: () => series(MONTHS(60), 60_000, -0.006, "ons").map((p) => ({ indicator: "vacancies.tech_sector", country: "GB", ...p, value: Math.round(p.value) })),
  indeed_sectors: () =>
    each(INDEED_COUNTRIES, (country) => ["data", "software", "support", "systems"].flatMap((segment) => series(MONTHS(82), between(80, 130, "índice", country, segment), -0.003, country, segment).map((p) => ({ indicator: "postings.index", country, segment, ...p })))),
  indeed_remote: () =>
    each([...INDEED_COUNTRIES, "IE"], (country) => ["all", "software", "support", "systems"].flatMap((segment) => series(MONTHS(95), between(5, 30, "remoto", country, segment), 0.003, country, segment).map((p) => ({ indicator: "postings.remote_share", country, segment, ...p })))),
  indeed_ai: () => each([...INDEED_COUNTRIES, "IE", "IT", "NL"], (country) => series(MONTHS(95), between(2, 6, "ia", country), 0.02, country).map((p) => ({ indicator: "postings.ai_share", country, segment: "all", ...p }))),
  github_languages: () => {
    const [before, latest] = [QUARTERS(5)[0]!, QUARTERS(5)[4]!];
    return each([...ALL, "EU"], (country) =>
      LANGUAGES.flatMap((segment): Observation[] => {
        const value = Math.round(between(500, 200_000, "código", country, segment));
        return [
          { indicator: "code.pushers", country, segment, period: before, value },
          { indicator: "code.pushers", country, segment, period: latest, value: Math.round(value * between(0.9, 1.4, "código", segment)) },
        ];
      }),
    );
  },
  so_technologies: () =>
    TECHNOLOGIES.filter((t) => t.group !== "data").flatMap(({ group, name }) =>
      (group === "cloud" ? [String(YEAR)] : [...YEARS(5), String(YEAR)]).map((period) => ({ indicator: "tech.usage", country: WORLD, segment: `${group}:${name}`, period, value: between(3, 60, "uso", name), ...(period === String(YEAR) ? { sample: 40_000 } : {}) })),
    ),
};

export async function seedMarket(): Promise<void> {
  const now = new Date();
  await ensureMarketFeeds();
  await Promise.all(
    (Object.keys(MARKET_DATASETS) as DatasetKey[]).map(async (key) => {
      const make = READINGS[key];
      if (!make) {
        const { status } = await refreshDataset(key, now);
        if (status !== "ok") throw new Error(`Mercado: ${key} terminou em "${status}"`);
        return;
      }
      const { rows } = await storeReading(key, { observations: make(), releasedAt: day(-20) }, now);
      await recordFeedSuccess(feedKey(key), { now, intervalMinutes: MARKET_DATASETS[key].everyDays * 24 * 60, itemCount: rows });
    }),
  );
}
