import { fromCountryCode3 } from "@/lib/countries";
import { parseCsv } from "@/lib/csv";
import { fetchText } from "@/modules/sources/http";
import { marketCountry } from "../countries";
import type { DatasetReading, Observation } from "../types";

/** OCDE, Taxing Wages (API SDMX, sem chave): imposto do empregado e salário bruto de referência. */

/** Pessoa solteira, sem filhos, com 67%, 100% e 167% do salário médio do país. */
const CASES: Record<string, string> = { AW67: "aw67", AW100: "aw100", AW167: "aw167" };

export const oecdTaxUrl = (now: Date) =>
  "https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_TAX_WAGES_COMP@DF_TW_COMP," +
  `/.NPATR+GEBT.PT_WG_EARN_G+XDC.S_C0.${Object.keys(CASES).join("+")}..A?startPeriod=${now.getUTCFullYear() - 3}&dimensionAtObservation=AllDimensions&format=csvfile`;

export function parseOecdTax(csv: string): DatasetReading {
  const observations = parseCsv(csv).flatMap((row): Observation[] => {
    const country = marketCountry(fromCountryCode3(row.REF_AREA ?? "") ?? "");
    const segment = CASES[row.INCOME_PRINCIPAL ?? ""];
    const value = Number(row.OBS_VALUE);
    if (!country || !segment || !row.OBS_VALUE || !Number.isFinite(value) || row.HOUSEHOLD_TYPE !== "S_C0") return [];
    const base = { country: country.code, segment, period: row.TIME_PERIOD!, value };
    if (row.MEASURE === "NPATR" && row.UNIT_MEASURE === "PT_WG_EARN_G") return [{ indicator: "tax.net_rate", ...base }];
    if (row.MEASURE === "GEBT" && row.UNIT_MEASURE === "XDC") return [{ indicator: "tax.gross_wage", currency: country.currency, ...base }];
    return [];
  });
  return { observations, releasedAt: null };
}

// Sem um idioma definido, o servidor da OCDE responde com erro 500.
export const readOecdTax = async (now: Date): Promise<DatasetReading> =>
  parseOecdTax((await fetchText(oecdTaxUrl(now), "OCDE", { headers: { accept: "text/csv", "accept-language": "en" }, timeoutMs: 40_000 })).text);
