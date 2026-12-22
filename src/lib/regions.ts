/** Regiões que uma busca pode usar no lugar de uma lista de países. */
export const REGIONS = ["WORLDWIDE", "EU", "EUROPE", "EMEA", "LATAM", "AMERICAS", "NORTH_AMERICA", "APAC"] as const;
export type Region = (typeof REGIONS)[number];

export const REGION_LABELS: Record<Region, string> = {
  WORLDWIDE: "qualquer país",
  EU: "União Europeia",
  EUROPE: "Europa",
  EMEA: "Europa, Oriente Médio e África",
  LATAM: "América Latina",
  AMERICAS: "Américas",
  NORTH_AMERICA: "América do Norte",
  APAC: "Ásia-Pacífico",
};

export function isRegion(code: string): code is Region {
  return (REGIONS as readonly string[]).includes(code);
}
