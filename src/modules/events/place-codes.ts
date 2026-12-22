import { BRAZIL_STATES } from "@/lib/brazil";
import { countryName, isCountryCode } from "@/lib/countries";
import { isRegion, REGION_LABELS } from "@/lib/regions";

/** Lugares de uma busca de eventos: país ("PT"), região ("EUROPE") ou estado do Brasil ("BR-MG"). */

export const STATE_CODE = /^BR-([A-Z]{2})$/;

export function isPlaceCode(value: string): boolean {
  const state = STATE_CODE.exec(value)?.[1];
  return state ? BRAZIL_STATES.some((s) => s.code === state) : isCountryCode(value) || (isRegion(value) && value !== "WORLDWIDE");
}

/** "Portugal", "Europa", "Minas Gerais". */
export function placeCodeLabel(code: string): string {
  const state = STATE_CODE.exec(code)?.[1];
  if (state) return BRAZIL_STATES.find((s) => s.code === state)?.name ?? code;
  if (isRegion(code)) return REGION_LABELS[code];
  return countryName(code, "pt");
}
