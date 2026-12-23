import { EU_MEMBERS, MERCOSUR_RESIDENCE, countryName, isCountryCode } from "@/lib/countries";
import { EU, WORLD } from "./types";

/**
 * Países acompanhados na inteligência de mercado, com a moeda dos salários e os idiomas de trabalho.
 * Outro país entra acrescentando uma linha: as fontes são consultadas por esta lista.
 */

export type MarketGroup = "BR" | "EU" | "US" | "CA" | "GB" | "OTHER";

export interface MarketCountry {
  code: string;
  currency: string;
  /** Idiomas oficiais usados no trabalho (ISO 639-1). */
  languages: readonly string[];
}

const row = (code: string, currency: string, ...languages: string[]): MarketCountry => ({ code, currency, languages });

export const MARKET_COUNTRIES: readonly MarketCountry[] = [
  row("BR", "BRL", "pt"),
  row("US", "USD", "en"),
  row("CA", "CAD", "en", "fr"),
  row("GB", "GBP", "en"),
  row("AT", "EUR", "de"),
  row("BE", "EUR", "nl", "fr", "de"),
  row("BG", "EUR", "bg"),
  row("HR", "EUR", "hr"),
  row("CY", "EUR", "el"),
  row("CZ", "CZK", "cs"),
  row("DK", "DKK", "da"),
  row("EE", "EUR", "et"),
  row("FI", "EUR", "fi", "sv"),
  row("FR", "EUR", "fr"),
  row("DE", "EUR", "de"),
  row("GR", "EUR", "el"),
  row("HU", "HUF", "hu"),
  row("IE", "EUR", "en", "ga"),
  row("IT", "EUR", "it"),
  row("LV", "EUR", "lv"),
  row("LT", "EUR", "lt"),
  row("LU", "EUR", "fr", "de", "lb"),
  row("MT", "EUR", "en", "mt"),
  row("NL", "EUR", "nl"),
  row("PL", "PLN", "pl"),
  row("PT", "EUR", "pt"),
  row("RO", "RON", "ro"),
  row("SK", "EUR", "sk"),
  row("SI", "EUR", "sl"),
  row("ES", "EUR", "es"),
  row("SE", "SEK", "sv"),
  row("NO", "NOK", "no"),
  row("IS", "ISK", "is"),
  row("CH", "CHF", "de", "fr", "it"),
  row("AU", "AUD", "en"),
  row("NZ", "NZD", "en"),
  row("JP", "JPY", "ja"),
  row("KR", "KRW", "ko"),
  row("SG", "SGD", "en", "zh"),
  row("IL", "ILS", "he"),
  row("AE", "AED", "ar", "en"),
  row("IN", "INR", "en", "hi"),
  row("MX", "MXN", "es"),
  row("AR", "ARS", "es"),
  row("CL", "CLP", "es"),
  row("CO", "COP", "es"),
  row("UY", "UYU", "es"),
  row("PY", "PYG", "es"),
  row("PE", "PEN", "es"),
  row("ZA", "ZAR", "en"),
  row("TR", "TRY", "tr"),
  row("UA", "UAH", "uk"),
  row("RS", "RSD", "sr"),
];

const BY_CODE = new Map(MARKET_COUNTRIES.map((c) => [c.code, c]));

export const marketCountry = (code: string): MarketCountry | undefined => BY_CODE.get(code.toUpperCase());

/** Os mercados que o Farol analisa em separado. O restante fica em "Outros". */
export const MARKET_GROUPS: Record<MarketGroup, string> = {
  BR: "Brasil",
  EU: "União Europeia",
  US: "Estados Unidos",
  CA: "Canadá",
  GB: "Reino Unido",
  OTHER: "Outros países",
};

export function marketGroup(code: string): MarketGroup {
  if (code === "BR" || code === "US" || code === "CA" || code === "GB") return code;
  return code === EU || EU_MEMBERS.includes(code) ? "EU" : "OTHER";
}

/** Nome de um lugar das observações, com a União Europeia e o mundo. */
export function placeName(code: string): string {
  if (code === EU) return "União Europeia";
  if (code === WORLD) return "Mundo";
  return countryName(code);
}

/** Países que dá para escolher nas comparações, com a União Europeia inteira primeiro. */
export const COUNTRY_OPTIONS: { value: string; label: string }[] = [
  { value: EU, label: placeName(EU) },
  ...MARKET_COUNTRIES.map((c) => ({ value: c.code, label: placeName(c.code) })).sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
];

const IN: Record<string, string> = {
  BR: "no Brasil",
  EU: "na União Europeia",
  WW: "no mundo",
  US: "nos Estados Unidos",
  GB: "no Reino Unido",
  CA: "no Canadá",
  NL: "nos Países Baixos",
  AE: "nos Emirados Árabes Unidos",
  PT: "em Portugal",
  IL: "em Israel",
  SG: "em Singapura",
  MT: "em Malta",
  CY: "em Chipre",
  CU: "em Cuba",
  LU: "em Luxemburgo",
};
const MASCULINE = new Set(["JP", "MX", "CL", "UY", "PY", "PE"]);

/** "na Alemanha", "no Japão", "em Portugal". */
export function inPlace(code: string): string {
  return IN[code] ?? `${MASCULINE.has(code) ? "no" : "na"} ${placeName(code)}`;
}

/** "da Alemanha", "do Japão", "de Portugal". */
export const ofPlace = (code: string): string => inPlace(code).replace(/^n(?=[ao]s? )/, "d").replace(/^em /, "de ");

/** Países com acordo de residência com o Brasil: o caminho é outro, sem empregador que patrocine o visto. */
export const hasMercosurRoute = (code: string): boolean => MERCOSUR_RESIDENCE.includes(code);

/** Códigos de uma lista vinda da tela: só os acompanhados, sem repetição. */
export function parseMarketCountries(values: readonly string[]): string[] {
  return [...new Set(values.map((v) => v.trim().toUpperCase()))].filter((c) => isCountryCode(c) && BY_CODE.has(c));
}
