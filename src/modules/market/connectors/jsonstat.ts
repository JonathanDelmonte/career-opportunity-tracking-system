import type { ObservationFlag } from "../types";

/** JSON-stat 2.0, o formato das respostas do Eurostat. */

export interface JsonStat {
  id: string[];
  size: number[];
  value: Record<string, number | null>;
  status?: Record<string, string>;
  dimension: Record<string, { category: { index: Record<string, number> } }>;
  updated?: string;
}

export interface JsonStatCell {
  at: Record<string, string>;
  value: number;
  status: string | null;
}

/** Percorre os números com o código de cada dimensão. */
export function* cells(data: JsonStat): Generator<JsonStatCell> {
  const codes = data.id.map((dim) => {
    const byPosition: string[] = [];
    for (const [code, position] of Object.entries(data.dimension[dim]!.category.index)) byPosition[position] = code;
    return byPosition;
  });
  for (const [key, value] of Object.entries(data.value)) {
    if (value === null) continue;
    let rest = Number(key);
    const at: Record<string, string> = {};
    for (let i = data.id.length - 1; i >= 0; i--) {
      const size = data.size[i]!;
      at[data.id[i]!] = codes[i]![rest % size]!;
      rest = Math.floor(rest / size);
    }
    yield { at, value, status: data.status?.[key] ?? null };
  }
}

const GEO: Record<string, string> = { EL: "GR", UK: "GB", EU27_2020: "EU" };
export const fromGeo = (geo: string): string => GEO[geo] ?? geo;
export const toGeo = (code: string): string => (code === "GR" ? "EL" : code === "EU" ? "EU27_2020" : code);

/** Ressalvas do Eurostat: p (provisório), b (quebra), e (estimado), u (pouco confiável). */
export function eurostatFlag(status: string | null): ObservationFlag | undefined {
  if (!status) return undefined;
  if (status.includes("u")) return "unreliable";
  if (status.includes("b")) return "break";
  if (status.includes("p")) return "provisional";
  if (status.includes("e")) return "estimated";
  return undefined;
}
