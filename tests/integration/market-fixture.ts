import { vi } from "vitest";
import { prisma } from "@/lib/db";
import type { DatasetKey } from "@/modules/market/datasets";
import { forgetFacts } from "@/modules/market/facts";
import { ensureMarketFeeds, toRows } from "@/modules/market/refresh";
import type { Observation } from "@/modules/market/types";

/** Números de mercado inventados e redondos, para dar para conferir as contas à mão. */

/** Quarta-feira, 12h em Brasília: semana 52 de 2026. */
export const NOW = new Date("2026-12-23T15:00:00Z");
export const WEEK = "2026-W52";
/** Só o relógio é trocado; temporizadores e o banco continuam de verdade. */
export const setClock = (now = NOW) => vi.useFakeTimers({ toFake: ["Date"], now });

export const DEV = "desenvolvimento-de-software";

/** Deixa todas as fontes como já lidas: a rodada do agendador não vai à internet por elas. */
export async function restMarket(): Promise<void> {
  await ensureMarketFeeds();
  await prisma.sourceFeed.updateMany({ where: { source: "market" }, data: { nextFetchAt: new Date("2100-01-01T00:00:00Z") } });
}

/** Grava os números de uma fonte como uma leitura gravaria, sem o mínimo de linhas que ela exige. */
export async function fill(key: DatasetKey, observations: readonly Observation[], at = NOW): Promise<void> {
  const rows = toRows(key, observations);
  const data = { releasedAt: null, contentHash: `${key}-${at.getTime()}`, rowCount: rows.length, readAt: at, changedAt: at };
  await prisma.$transaction([
    prisma.marketObservation.deleteMany({ where: { dataset: key } }),
    prisma.marketObservation.createMany({ data: rows }),
    prisma.marketDataset.upsert({ where: { key }, create: { key, ...data }, update: data }),
  ]);
  forgetFacts();
}

/**
 * Seis países. O salário líquido por mês, no que compra no Brasil:
 * Estados Unidos R$ 18.750, Reino Unido R$ 15.625, Canadá R$ 14.000, Alemanha R$ 13.500, Portugal R$ 13.125.
 * O imposto do Brasil vem das tabelas oficiais, então o valor dele não é redondo.
 */
const PLACES: Record<string, { ppp: number; fx: number; pay: number; sample: number; tax?: number; idle: number; youth: number; tech: number; before: number; employed: number; currency: string }> = {
  //    preços e câmbio     salário em dólar           imposto   desemprego          milhares em tecnologia, hoje e em 2022
  BR: { ppp: 2.5, fx: 5, pay: 36_000, sample: 400, idle: 6, youth: 16, tech: 800, before: 640, employed: 100_000, currency: "BRL" },
  US: { ppp: 1, fx: 1, pay: 120_000, sample: 900, tax: 25, idle: 4, youth: 9, tech: 5_500, before: 5_000, employed: 160_000, currency: "USD" },
  GB: { ppp: 0.8, fx: 0.8, pay: 100_000, sample: 500, tax: 25, idle: 4.5, youth: 14, tech: 1_200, before: 1_250, employed: 34_000, currency: "GBP" },
  CA: { ppp: 1.25, fx: 1.4, pay: 80_000, sample: 300, tax: 25, idle: 7, youth: 13, tech: 700, before: 670, employed: 20_000, currency: "CAD" },
  DE: { ppp: 0.75, fx: 0.9, pay: 90_000, sample: 600, tax: 40, idle: 3.5, youth: 6, tech: 1_600, before: 1_550, employed: 43_000, currency: "EUR" },
  PT: { ppp: 0.6, fx: 0.9, pay: 60_000, sample: 120, tax: 30, idle: 6.5, youth: 20, tech: 180, before: 120, employed: 5_000, currency: "EUR" },
};

const each = (make: (code: string, p: (typeof PLACES)[string]) => Observation[]) => Object.entries(PLACES).flatMap(([code, p]) => make(code, p));

export async function fillMarket(): Promise<void> {
  await fill(
    "worldbank",
    each((country, p) => [
      { indicator: "price.ppp", country, period: "2025", value: p.ppp },
      { indicator: "price.fx", country, period: "2025", value: p.fx },
      { indicator: "labour.unemployment", country, period: "2025", value: p.idle },
      { indicator: "labour.unemployment_youth", country, period: "2025", value: p.youth },
    ]),
  );
  await fill(
    "oecd_tax",
    each((country, p) =>
      p.tax === undefined
        ? []
        : [0.67, 1, 1.67].flatMap((times): Observation[] => [
            { indicator: "tax.net_rate", country, segment: `aw${Math.round(times * 100)}`, period: "2025", value: p.tax! },
            { indicator: "tax.gross_wage", country, segment: `aw${Math.round(times * 100)}`, period: "2025", value: 60_000 * times, currency: p.currency },
          ]),
    ),
  );
  await fill(
    "ilostat",
    each((country, p) => [
      { indicator: "tech.employed", country, segment: "professionals", period: "2022", value: p.before * 1000 },
      { indicator: "tech.employed", country, segment: "professionals", period: "2025", value: p.tech * 1000 },
      { indicator: "labour.employed", country, period: "2025", value: p.employed * 1000 },
    ]),
  );
  await fill("so_salaries", [
    ...each((country, p) => [
      { indicator: "salary.survey_usd", country, segment: "p50", period: "2025", value: p.pay, currency: "USD", sample: p.sample },
      { indicator: "salary.survey_usd", country, occupation: DEV, segment: "p50", period: "2025", value: p.pay, currency: "USD", sample: Math.round(p.sample / 2) },
    ]),
    { indicator: "salary.survey_usd", country: "PT", segment: "p50:3-5", period: "2025", value: 40_000, currency: "USD", sample: 25 },
    { indicator: "salary.survey_usd", country: "EU", segment: "p50", period: "2025", value: 70_000, currency: "USD", sample: 3_000 },
  ]);
  await fill("indeed_remote", [
    { indicator: "postings.remote_share", country: "GB", segment: "software", period: "2025-11", value: 38 },
    { indicator: "postings.remote_share", country: "GB", segment: "software", period: "2026-11", value: 41.5 },
    { indicator: "postings.remote_share", country: "DE", segment: "software", period: "2026-11", value: 20 },
  ]);
  await fill("ons_vacancies", [
    { indicator: "vacancies.tech_sector", country: "GB", period: "2025-11", value: 36_000 },
    { indicator: "vacancies.tech_sector", country: "GB", period: "2026-11", value: 45_000 },
  ]);
  await fill("ashe", [{ indicator: "salary.year", country: "GB", occupation: DEV, segment: "p50", period: "2026", value: 60_000, currency: "GBP" }]);
  await fill("bls", [
    { indicator: "salary.year", country: "US", occupation: DEV, segment: "p10", period: "2025", value: 80_000, currency: "USD" },
    { indicator: "salary.year", country: "US", occupation: DEV, segment: "p50", period: "2025", value: 136_000, currency: "USD" },
    { indicator: "jobs.growth", country: "US", occupation: DEV, segment: "much_faster", period: "2035", value: 10 },
    { indicator: "jobs.openings", country: "US", occupation: DEV, period: "2035", value: 130_000 },
  ]);
  await fill("jobbank", [{ indicator: "salary.hour", country: "CA", occupation: DEV, segment: "p50", period: "2025", value: 50, currency: "CAD" }]);
  await fill("ibge_census", [
    { indicator: "salary.month", country: "BR", occupation: DEV, segment: "p50", period: "2022", value: 7_000, currency: "BRL" },
    { indicator: "jobs.employed", country: "BR", occupation: DEV, period: "2022", value: 150_000 },
  ]);
  await fill("onet", [
    { indicator: "req.education", country: "US", occupation: DEV, segment: "bachelor", period: "2023", value: 70 },
    { indicator: "req.technology", country: "US", occupation: DEV, segment: "Python", period: "2026", value: 2 },
    { indicator: "req.technology", country: "US", occupation: DEV, segment: "COBOL", period: "2026", value: 1 },
  ]);
  await fill("farol_vacancies", [
    { indicator: "farol.open", country: "WW", occupation: DEV, period: WEEK, value: 200 },
    { indicator: "farol.share", country: "WW", occupation: DEV, segment: "tech:Python", period: WEEK, value: 45, sample: 200 },
    { indicator: "farol.share", country: "DE", segment: "ad:en", period: WEEK, value: 60, sample: 300 },
    { indicator: "farol.share", country: "PT", segment: "ad:en", period: WEEK, value: 40, sample: 100 },
  ]);
}
