import { fromCountryCode3 } from "@/lib/countries";
import { parseCsv } from "@/lib/csv";
import { fetchText } from "@/modules/sources/http";
import { marketCountry } from "../countries";
import type { DatasetReading, Observation } from "../types";

/** OIT, ILOSTAT: pessoas ocupadas por grupo de ocupação (CIUO-08), sem chave. */

/** 25 = profissionais de TIC; 35 = técnicos de TIC. */
const GROUPS: Record<string, Pick<Observation, "indicator" | "segment">> = {
  OC2_ISCO08_25: { indicator: "tech.employed", segment: "professionals" },
  OC2_ISCO08_35: { indicator: "tech.employed", segment: "technicians" },
  OC2_ISCO08_TOTAL: { indicator: "labour.employed" },
};

export const ilostatUrl = (now: Date) =>
  `https://rplumber.ilo.org/data/indicator/?id=EMP_TEMP_SEX_OC2_NB_A&sex=SEX_T&classif1=${Object.keys(GROUPS).join("+")}&timefrom=${now.getUTCFullYear() - 8}&format=.csv`;

export function parseIlostat(csv: string): DatasetReading {
  const observations = parseCsv(csv).flatMap((row): Observation[] => {
    const country = marketCountry(fromCountryCode3(row.ref_area ?? "") ?? "");
    const group = GROUPS[row.classif1 ?? ""];
    const thousands = Number(row.obs_value);
    if (!country || !group || !row.obs_value || !Number.isFinite(thousands)) return [];
    const flag = row.obs_status === "U" ? "unreliable" : row.obs_status === "B" ? "break" : undefined;
    return [{ ...group, country: country.code, period: row.time!, value: Math.round(thousands * 1000), flag }];
  });
  return { observations, releasedAt: null };
}

export const readIlostat = async (now: Date): Promise<DatasetReading> =>
  parseIlostat((await fetchText(ilostatUrl(now), "OIT", { headers: { accept: "text/csv, */*" }, timeoutMs: 40_000 })).text);
