import { EU_MEMBERS } from "@/lib/countries";
import { taxRateAt, type TaxPoint } from "./tax";
import type { Fact } from "./types";

/**
 * Salário que sobra e o que ele compra: tira o imposto e troca a moeda pela paridade de poder de compra,
 * que compara preços, em vez do câmbio, que compara moedas.
 */

export interface Prices {
  /** Moeda local que compra o mesmo que 1 dólar nos Estados Unidos. */
  ppp: Fact;
  /** Moeda local por dólar, no câmbio médio do ano. */
  fx: Fact;
}

export interface BuyingPower {
  /** Bruto por ano, em moeda local e em dólar. */
  gross: number;
  grossUsd: number;
  /** Imposto e contribuição, em % do bruto. */
  taxRate: number;
  /** O salário fica fora da faixa que a fonte do imposto publica. */
  taxOutside: boolean;
  /** Líquido por ano, em moeda local. */
  net: number;
  /** O que o líquido compra, em dólares dos Estados Unidos por ano. */
  netReal: number;
}

export function buyingPower(grossUsd: number, prices: Prices, tax: { points: readonly TaxPoint[] } | { rateAt: (gross: number) => number }): BuyingPower | null {
  const gross = grossUsd * prices.fx.value;
  const rate = "points" in tax ? taxRateAt(tax.points, gross) : { rate: tax.rateAt(gross), outside: false };
  if (!rate || prices.ppp.value <= 0) return null;
  const net = gross * (1 - rate.rate / 100);
  return { gross, grossUsd, taxRate: rate.rate, taxOutside: rate.outside, net, netReal: net / prices.ppp.value };
}

/** Quanto o custo de vida é maior (ou menor) que o dos Estados Unidos: 100 é igual. */
export const priceLevel = (prices: Prices): number => (prices.ppp.value / prices.fx.value) * 100;

/** Valor de um país convertido para o que compra em outro ("compra o mesmo que R$ … no Brasil"). */
export const sameBuyingPower = (local: number, from: Prices, to: Prices): number => (local / from.ppp.value) * to.ppp.value;

export const isEuro = (currency: string, country: string) => currency === "EUR" && EU_MEMBERS.includes(country);

/** Horas de uma jornada em tempo integral por ano, para comparar salários por hora com os anuais. */
export const HOURS_PER_YEAR = 2080;
