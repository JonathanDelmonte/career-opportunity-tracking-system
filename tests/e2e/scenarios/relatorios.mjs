import { readFileSync } from "node:fs";

/** Relatórios de mercado: criar, baixar em PDF e planilha, refazer, excluir, e fechados para outras contas. */
export const weight = 2;

const REPORTS = "/inteligencia/relatorios";

export async function run({ page, step, go, see, button, screen, equal, until, expected, openAs, base, world }) {
  const links = page.locator(`a[href^="${REPORTS}/c"]`);
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name }).click()]);
    return { name: file.suggestedFilename(), data: readFileSync(await file.path()) };
  };
  const isPdf = ({ name, data }) => name.endsWith(".pdf") && data.length > 5000 && data.subarray(0, 5).toString() === "%PDF-";
  const created = async () => {
    await page.waitForURL(/relatorios\/c/);
    await see("Em resumo");
  };

  await step("comparação de países, em PDF e em planilha", async () => {
    await go(`${REPORTS}?paises=BR,EU,US,CA,GB,PT`);
    await screen("novo");
    await button("Criar relatório").first().click();
    await created();
    await screen("paises");
    equal(isPdf(await download("Baixar PDF")), true, "PDF");
    const sheet = await download("Baixar planilha");
    equal([sheet.name.endsWith(".csv"), sheet.data.toString("utf8").split("\n").length > 10], [true, true], "planilha");
  });
  await step("relatório de uma profissão", async () => {
    await go("/inteligencia/profissoes/ciencia-de-dados");
    await button("Criar relatório").click();
    await created();
    equal(await page.getByRole("heading", { level: 1 }).innerText(), "Ciência de dados e IA", "título");
    await screen("profissao");
    equal(isPdf(await download("Baixar PDF")), true, "PDF");
  });
  await step("a IA pede autorização antes", async () => {
    await see(/provedor|autoriza/i);
    equal(await button(/Escrever|Gerar.*IA/).count(), 0, "botões que chamariam a IA");
  });
  await step("refazer com os números de hoje e excluir", async () => {
    await go(REPORTS);
    await screen("lista");
    const before = await links.count();
    await links.first().click();
    await created();
    const { href } = new URL(page.url());
    await button("Refazer com os números de hoje").click();
    await page.waitForURL((u) => /relatorios\/c/.test(u.pathname) && u.href !== href);
    await button("Excluir", { exact: true }).click();
    await button("Excluir de vez").click();
    await page.waitForURL(/\/inteligencia\/relatorios$/);
    await until(async () => (await links.count()) === before, "a saída do relatório da lista");
  });
  await step("o relatório de uma conta não abre em outra", async () => {
    expected(/404/);
    const file = `${base}/api/v1/market-reports/${world.report}/export`;
    const visitor = await openAs(null);
    await visitor.go(`${REPORTS}/${world.report}`);
    equal(new URL(visitor.page.url()).pathname, "/entrar", "sem entrar");
    equal((await visitor.context.request.get(`${file}?formato=pdf`, { maxRedirects: 0 })).ok(), false, "arquivo sem entrar");
    const caio = await openAs("caio");
    equal((await caio.go(`${REPORTS}/${world.report}`)).status(), 404, "página em outra conta");
    equal((await caio.context.request.get(`${file}?formato=csv`)).status(), 404, "arquivo em outra conta");
  });
}
