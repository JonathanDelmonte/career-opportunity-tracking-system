import { MARKET_COUNTRIES } from "../../../src/modules/market/countries.ts";
import { OCCUPATIONS } from "../../../src/modules/market/occupations.ts";
import { reportSweep, sweep } from "../support/sweep.mjs";

/** Todas as telas de inteligência de mercado: cada país, cada profissão, cada filtro e os endereços inválidos. */
export const weight = 6;

const MARKET = "/inteligencia";
const slugs = OCCUPATIONS.map((o) => o.slug);
const SCREENS = [
  "", "?ver=tecnologias", ...["framework", "database", "cloud"].map((group) => `?ver=tecnologias&grupo=${group}&pais=PT`), "?ver=tecnologias&pais=JP",
  "?ver=requisitos", ...slugs.map((slug) => `?ver=requisitos&profissao=${slug}`), ...["data", "systems", "support"].map((area) => `?area=${area}`),
  "/paises", "/paises?todos=1", "/paises?ver=comparar", "/paises?ver=comparar&paises=AE,PY,JP,KR,NZ,UA&profissao=suporte-tecnico", "/paises?ver=comparar&paises=EU",
  ...MARKET_COUNTRIES.map((c) => `/paises/${c.code.toLowerCase()}`), "/profissoes", ...slugs.map((slug) => `/profissoes/${slug}`), "/fontes", "/relatorios",
  // Valores inválidos no endereço caem no padrão.
  "?ver=xyz&area=nada&grupo=1", "/paises?ver=comparar&paises=ZZ,,XX,<b>&profissao=nada", "/relatorios?paises=ZZ", "?ver=tecnologias&grupo=__proto__&pais=__proto__", "?area=__proto__", "?area=constructor",
].map((rest) => MARKET + rest);

export async function run(tools) {
  const { context, step, equal, base } = tools;
  const results = await sweep(tools, SCREENS);
  await reportSweep(step, results);

  const status = async (address) => (await context.request.get(base + address, { maxRedirects: 3 })).status();
  await step("os links de dentro levam a algum lugar", async () => {
    const links = [...new Set([...results.values()].flatMap((r) => r.links))].filter((h) => !h.startsWith("/api/") && !results.has(h));
    const lost = [];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let h = links.shift(); h; h = links.shift()) if ((await status(h)) >= 400) lost.push(h);
    }));
    equal(lost, [], "links quebrados");
  });
  await step("o que não existe responde 404", async () => {
    for (const rest of ["/paises/zz", "/paises/eu", "/profissoes/nada", "/profissoes/constructor", "/relatorios/nao-existe"]) equal(await status(MARKET + rest), 404, rest);
  });
}
