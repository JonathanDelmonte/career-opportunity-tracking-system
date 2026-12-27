import path from "node:path";
import { ROOT } from "./environment.mjs";

/** Varredura: abre muitas telas de uma vez e confere em cada uma o que vale para todas. */

/** Roda na página. Devolve o que há de errado nela e os links que ela tem. */
function inspect() {
  const main = document.querySelector("main") ?? document.body;
  const text = main.innerText;
  const name = (e) => (e.getAttribute("aria-label") || e.textContent || e.getAttribute("title") || (e.labels?.[0]?.textContent ?? "")).trim();
  const problems = [];
  const extra = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (extra > 0) problems.push(`passa ${extra}px da largura`);
  const broken = text.match(/.{0,30}(undefined|NaN|\bnull\b|Infinity|\[object|\{\{).{0,30}/)?.[0];
  if (broken) problems.push(`texto quebrado: ${broken}`);
  if (text.length < 40) problems.push("quase sem texto");
  const titles = document.querySelectorAll("h1").length;
  if (titles !== 1) problems.push(`${titles} títulos principais`);
  const nameless = [...main.querySelectorAll("button, a, select, textarea, input:not([type=hidden])")].filter((e) => !name(e) && !e.getAttribute("aria-labelledby") && !e.getAttribute("placeholder") && !e.querySelector("[alt]:not([alt=''])"));
  if (nameless.length) problems.push(`sem nome para o leitor de tela: ${nameless[0].outerHTML.slice(0, 120)}`);
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
  const repeated = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (repeated.length) problems.push(`id repetido: ${repeated.slice(0, 3)}`);
  const unsafe = [...main.querySelectorAll('a[href^="http"][target="_blank"]')].filter((a) => !/noopener|noreferrer/.test(a.rel));
  if (unsafe.length) problems.push(`abre outro site sem noopener: ${unsafe[0].href}`);
  return { problems, links: [...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute("href")) };
}

/**
 * Abre cada endereço em uma de quatro abas. `more(links, address)` devolve endereços a acrescentar.
 * O resultado traz, por endereço, os problemas, os links e, quando algo falha, a imagem da tela.
 */
export async function sweep({ context, base, folder }, addresses, more = () => []) {
  const queue = [...addresses];
  const results = new Map(queue.map((a) => [a, null]));
  let busy = 0;
  const tab = async () => {
    const page = await context.newPage();
    let problems = [];
    page.on("pageerror", (e) => problems.push(`erro na página: ${e.message.slice(0, 200)}`));
    page.on("console", (m) => ["error", "warning"].includes(m.type()) && problems.push(`${m.type()} no console: ${m.text().slice(0, 200)}`));
    while (queue.length || busy) {
      const address = queue.shift();
      if (!address) {
        // Outra aba ainda pode achar mais telas.
        await page.waitForTimeout(100);
        continue;
      }
      busy++;
      problems = [];
      const result = { problems, links: [], pictures: [] };
      try {
        const answer = await page.goto(base + address, { waitUntil: "networkidle" });
        if (answer.status() !== 200) problems.push(`resposta ${answer.status()}`);
        const found = await page.evaluate(inspect);
        problems.push(...found.problems);
        result.links = found.links;
      } catch (err) {
        problems.push(err.message.split("\n")[0]);
      }
      if (problems.length) {
        const file = path.join(folder, `tela${address.replace(/[^\w-]+/g, "_").slice(0, 80)}.png`);
        await page.screenshot({ path: file, fullPage: true }).then(() => result.pictures.push(path.relative(ROOT, file)), () => undefined);
      }
      results.set(address, result);
      for (const next of more(result.links, address)) {
        if (results.has(next)) continue;
        results.set(next, null);
        queue.push(next);
      }
      busy--;
    }
    await page.close();
  };
  await Promise.all(Array.from({ length: 4 }, tab));
  return results;
}

/** Um passo por tela varrida, para o resultado dizer quais falharam. */
export async function reportSweep(step, results) {
  for (const [address, { problems, pictures }] of results)
    await step(address, async () => {
      if (problems.length) throw Object.assign(new Error([...new Set(problems)].join(" | ")), { pictures });
    });
}
