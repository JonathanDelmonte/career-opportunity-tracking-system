/**
 * Gera os arquivos das fontes grandes que acompanham o Farol (src/modules/market/snapshots):
 *
 *   npm run market:snapshots              todas
 *   npm run market:snapshots -- bls onet  só as citadas
 *
 * Rode quando uma delas publicar números novos e confira a diferença antes de versionar.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatasetKey } from "@/modules/market/datasets";
import { packRows } from "@/modules/market/connectors/snapshot";
import { ashe, bls, jobbank, onet, surveySalaries, type Snapshot } from "./sources";

/** Menos linhas que isso indica que a fonte mudou de formato: o arquivo atual é mantido. */
const SNAPSHOTS: Partial<Record<DatasetKey, { read: () => Promise<Snapshot>; min: number }>> = {
  bls: { read: bls, min: 100 },
  onet: { read: onet, min: 200 },
  ashe: { read: ashe, min: 60 },
  jobbank: { read: jobbank, min: 60 },
  so_salaries: { read: surveySalaries, min: 300 },
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !(name in SNAPSHOTS));
if (unknown.length) {
  console.error(`Fonte desconhecida: ${unknown.join(", ")}. Opções: ${Object.keys(SNAPSHOTS).join(", ")}.`);
  process.exit(1);
}

const results = await Promise.allSettled(
  Object.entries(SNAPSHOTS)
    .filter(([name]) => !wanted.length || wanted.includes(name))
    .map(async ([name, { read, min }]) => {
      const { observations, releasedAt, sources } = await read();
      if (observations.length < min) throw new Error(`${name}: só ${observations.length} linhas (esperadas ${min} ou mais). O arquivo atual foi mantido.`);
      const file = join(import.meta.dirname, "../../src/modules/market/snapshots", `${name}.json`);
      const head = JSON.stringify({ releasedAt, readAt: new Date().toISOString().slice(0, 10), sources }, null, 2).replace(/\n}$/, "");
      writeFileSync(file, `${head},\n  "rows": [\n${packRows(observations).map((row) => `    ${JSON.stringify(row)}`).sort().join(",\n")}\n  ]\n}\n`);
      console.log(`${name}: ${observations.length} linhas`);
    }),
);
for (const result of results) if (result.status === "rejected") console.error(String(result.reason instanceof Error ? result.reason.message : result.reason));
if (results.some((r) => r.status === "rejected")) process.exitCode = 1;
