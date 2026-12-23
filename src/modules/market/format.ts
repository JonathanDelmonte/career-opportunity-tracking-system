import { indicator, isIndicator, type IndicatorUnit } from "./indicators";
import type { Fact } from "./types";

/** Números do mercado em texto, no padrão brasileiro. */

const formatters = new Map<string, Intl.NumberFormat>();
function format(value: number, options: Intl.NumberFormatOptions): string {
  const key = JSON.stringify(options);
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.NumberFormat("pt-BR", options)));
  // Intl usa o hífen; o sinal de menos tem a largura do "+" e alinha as colunas.
  return f.format(value).replace(/^-/, "−");
}

export const formatNumber = (v: number, digits = 0) => format(v, { maximumFractionDigits: digits });
export const formatPercent = (v: number, digits = 1) => `${format(v, { minimumFractionDigits: 0, maximumFractionDigits: digits })}%`;
/** "+24,1%", "−3%": variações sempre com sinal. */
export const formatChange = (v: number, digits = 1) => `${format(v, { signDisplay: "exceptZero", maximumFractionDigits: digits })}%`;

/** "834,8 mil", "5,5 milhões"; abaixo de dez mil, por extenso. */
export function formatCount(v: number): string {
  if (Math.abs(v) >= 1e6) return `${formatNumber(v / 1e6, 1)} ${Math.abs(v) >= 2e6 ? "milhões" : "milhão"}`;
  if (Math.abs(v) >= 1e4) return `${formatNumber(v / 1e3, v >= 1e5 ? 0 : 1)} mil`;
  return formatNumber(v);
}

/** "1,1 milhão de profissionais", "835 mil profissionais". */
export function countOf(v: number, noun: string): string {
  const count = formatCount(v);
  return `${count}${/milh(ão|ões)$/.test(count) ? " de" : ""} ${noun}`;
}

/** "US$ 135.980", "€ 59.863". Salários por hora levam centavos. */
export function formatMoney(value: number, currency: string, digits = 0): string {
  return format(value, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).replace(/ /g, " ");
}

const PER: Partial<Record<IndicatorUnit, string>> = { year: "por ano", month: "por mês", hour: "por hora" };

/** Valor de um número da fonte, com a unidade dele. */
export function formatFact(fact: Fact, opts: { per?: boolean } = {}): string {
  const unit: IndicatorUnit = isIndicator(fact.indicator) ? indicator(fact.indicator).unit : "count";
  switch (unit) {
    case "percent":
      return formatPercent(fact.value);
    case "change":
      return formatChange(fact.value);
    case "count":
      return formatCount(fact.value);
    case "index":
      return formatNumber(fact.value);
    case "year":
    case "month":
    case "hour": {
      const money = formatMoney(fact.value, fact.currency ?? "USD", unit === "hour" ? 2 : 0);
      return opts.per === false ? money : `${money} ${PER[unit]}`;
    }
    default:
      return formatNumber(fact.value, 2);
  }
}
