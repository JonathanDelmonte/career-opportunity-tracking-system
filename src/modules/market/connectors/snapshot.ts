import type { DatasetReading, Observation, ObservationFlag } from "../types";

/** Fontes grandes, reduzidas a arquivos que acompanham o Farol (scripts/market/snapshots.ts). */

/** indicador, país, profissão, segmento, período, valor, moeda, amostra, ressalva. */
type Row = [string, string, string, string, string, number, string?, number?, ObservationFlag?];
interface SnapshotFile {
  releasedAt: string | null;
  readAt: string;
  sources: string[];
  rows: unknown[][];
}

const FILES = {
  bls: () => import("../snapshots/bls.json"),
  onet: () => import("../snapshots/onet.json"),
  ashe: () => import("../snapshots/ashe.json"),
  jobbank: () => import("../snapshots/jobbank.json"),
  so_salaries: () => import("../snapshots/so_salaries.json"),
} as const;
export type SnapshotKey = keyof typeof FILES;

export const packRows = (observations: readonly Observation[]): (string | number)[][] =>
  observations.map((o) => {
    const row = [o.indicator, o.country, o.occupation ?? "", o.segment ?? "", o.period, o.value, o.currency ?? "", o.sample ?? 0, o.flag ?? ""];
    while (row.at(-1) === "" || (row.length > 6 && row.at(-1) === 0)) row.pop();
    return row;
  });

export function unpackRows(rows: readonly unknown[][]): Observation[] {
  return (rows as Row[]).map(([indicator, country, occupation, segment, period, value, currency, sample, flag]) => ({
    indicator,
    country,
    occupation: occupation || undefined,
    segment: segment || undefined,
    period,
    value,
    currency: currency || undefined,
    sample: sample || undefined,
    flag: flag || undefined,
  }));
}

const load = async (key: SnapshotKey): Promise<SnapshotFile> => (await FILES[key]()).default as SnapshotFile;

export async function readSnapshot(key: SnapshotKey): Promise<DatasetReading> {
  const file = await load(key);
  return { observations: unpackRows(file.rows), releasedAt: file.releasedAt ?? null };
}

/** Dia em que o arquivo foi montado a partir da fonte. Null quando a fonte não é um arquivo. */
export const snapshotDate = async (key: string): Promise<string | null> => (key in FILES ? (await load(key as SnapshotKey)).readAt : null);
