import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

/** O Playwright não é dependência do projeto: os testes com navegador usam o que estiver instalado aqui ou globalmente. */
export function loadPlaywright() {
  const require = createRequire(import.meta.url);
  for (const from of [() => "playwright", () => path.join(execSync("npm root -g", { encoding: "utf8" }).trim(), "playwright")]) {
    try {
      return require(from());
    } catch {
      // Tenta o próximo lugar.
    }
  }
  console.log("Estes testes precisam do Playwright. Instale uma vez, fora do projeto:\n  npm install -g playwright && npx playwright install chromium");
  process.exit(process.env.CI ? 1 : 0);
}
