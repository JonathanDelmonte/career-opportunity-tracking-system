import "server-only";
import { workRightIn, type WorkRight } from "@/modules/eligibility/work-rights";
import type { MarketContext } from "./context";
import { findFacts, groupBy, latestBy } from "./facts";
import { foreignerInfo, type ForeignerInfo } from "./foreigners";
import { POSTING_SECTORS } from "./indicators";
import { OCCUPATIONS, type Occupation } from "./occupations";
import { isoWeek } from "./periods";
import type { Fact } from "./types";
import { lastOf, programmingLanguages, type YearChange } from "./views";

/** Números da página de um país. A nota e a comparação com o Brasil vêm do ranking e da comparação. */

export interface CountryOccupationRow {
  occupation: Occupation;
  /** Mediana oficial, por ano, hora ou mês, conforme o país. */
  official: Fact | null;
  /** Mediana declarada na pesquisa, em dólar por ano. */
  survey: Fact | null;
  /** Vagas abertas que o Farol leu. */
  open: Fact | null;
}

export interface CountryView {
  /** Pessoas que trabalham com tecnologia, por ano. */
  employment: Fact[];
  /** Índice de anúncios por área, desde 2020. */
  index: { key: string; label: string; series: Fact[]; latest: YearChange }[];
  occupations: CountryOccupationRow[];
  languages: YearChange[];
  /** Vagas de tecnologia do país que o Farol leu. */
  open: Fact | null;
  foreigners: ForeignerInfo | null;
  /** Direito de trabalho do perfil no país. */
  right: WorkRight | null;
}

export async function countryView(code: string, context: MarketContext, now: Date): Promise<CountryView> {
  const here = { countries: [code] };
  const recent = isoWeek(new Date(now.getTime() - 8 * 7 * 86_400_000));
  const [employment, index, official, survey, pushers, own] = await Promise.all([
    findFacts({ indicators: ["tech.employed"], segments: ["professionals"], ...here }),
    findFacts({ indicators: ["postings.index"], ...here }),
    findFacts({ indicators: ["salary.year", "salary.hour", "salary.month"], segments: ["p50", "mean"], ...here }),
    findFacts({ indicators: ["salary.survey_usd"], segments: ["p50"], ...here }),
    findFacts({ indicators: ["code.pushers"], ...here }),
    findFacts({ indicators: ["farol.open"], since: recent, ...here }),
  ]);
  const bySector = groupBy(index, (f) => f.segment);
  const week = own.at(-1)?.period;
  const open = latestBy(own.filter((f) => f.period === week), (f) => f.occupation);
  const surveyBy = latestBy(survey, (f) => f.occupation);
  // A mediana vale mais que a média, que os salários muito altos puxam para cima.
  const officialBy = latestBy([...official].sort((a, b) => (a.segment === b.segment ? 0 : a.segment === "mean" ? -1 : 1)), (f) => f.occupation);
  return {
    employment,
    index: Object.entries(POSTING_SECTORS).flatMap(([key, label]) => {
      const series = bySector.get(key);
      return series ? [{ key, label, series, latest: lastOf(series)! }] : [];
    }),
    occupations: OCCUPATIONS.map((occupation) => ({ occupation, official: officialBy.get(occupation.slug) ?? null, survey: surveyBy.get(occupation.slug) ?? null, open: open.get(occupation.slug) ?? null })).filter((r) => r.official || r.survey),
    languages: programmingLanguages(pushers).slice(0, 8),
    open: open.get("") ?? null,
    foreigners: foreignerInfo(code),
    right: context.ranking.rights ? (workRightIn(context.ranking.rights, code) ?? null) : null,
  };
}
