import { parseMarketCountries } from "./countries";
import { MAIN_MARKETS, MAX_COMPARED } from "./markets";
import { EU } from "./types";

/** Escolhas que as telas de mercado recebem pelo endereço. */

export type SearchParams = Record<string, string | string[] | undefined>;

export const one = (params: SearchParams, key: string): string => {
  const v = params[key];
  return typeof v === "string" ? v : "";
};

/** "BR,EU,US": países para comparar, com a União Europeia inteira como opção. Sem escolha, os cinco mercados. */
export function comparedCountries(value: string): string[] {
  const wanted = value.split(",").map((v) => v.trim().toUpperCase());
  const known = new Set([EU, ...parseMarketCountries(wanted)]);
  const codes = [...new Set(wanted)].filter((c) => known.has(c)).slice(0, MAX_COMPARED);
  return codes.length ? codes : [...MAIN_MARKETS];
}
