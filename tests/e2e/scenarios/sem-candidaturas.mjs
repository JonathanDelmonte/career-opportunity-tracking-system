/** Um perfil sem vaga nenhuma, e depois com vagas e nenhuma candidatura: as telas dizem o que fazer. */
import { operationForm } from "../support/operation-form.mjs";

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, mobile, prepare, db, world } = tools;
  const { chosen } = operationForm(tools);
  await prepare("secondProfile");

  await step("trocar de perfil pelo menu", async () => {
    await go("/painel");
    if (mobile) await button(/menu/i).first().click();
    await page.locator('button[aria-haspopup="listbox"]').filter({ visible: true }).click();
    await page.getByRole("option", { name: /Bia Exemplo/ }).click();
    await see(/Perfil ativo: Bia Exemplo/);
    await screen("painel", false);
  });
  await step("sem vaga nenhuma: uma tela só, que diz o que fazer", async () => {
    await go("/oportunidades");
    await see(/Nenhuma (vaga encontrada|operação de busca) ainda/);
    equal(await page.getByRole("searchbox", { name: "Cargo ou empresa" }).count(), 0, "busca");
    await screen("vagas");
    await go("/oportunidades/categoria/programas-de-formacao");
    await see("Nenhum programa de formação encontrado ainda");
    await page.getByRole("link", { name: "Criar operação" }).click();
    await page.waitForURL(/\/operacoes\/nova\?origem=pesquisa/);
    equal(await chosen("contractTypes"), ["APPRENTICESHIP", "TRAINEE"], "contratos na operação");
    await go("/oportunidades/categoria/internacionais");
    await see("Nenhuma vaga fora do Brasil encontrada ainda");
    await page.getByRole("link", { name: "Pesquisar no exterior" }).first().click();
    await page.waitForURL(/fora=BR/);
    await go("/candidaturas");
    await see("Nenhuma candidatura ainda");
    equal(await page.getByRole("navigation", { name: "Visão" }).count(), 0, "abas");
    await screen("candidaturas");
  });

  const [{ id }] = await db(`SELECT id FROM "Profile" WHERE "userId" = $1 AND label = 'Bia Exemplo'`, world.ana.userId);
  await prepare("jobs", { profile: id, rows: [{ category: "INTERNSHIP", area: "MARKETING", workMode: "ONSITE", countryCodes: ["BR"], amount: 3 }] });
  await step("com vagas e nenhuma candidatura: o funil, as abas e os números já aparecem", async () => {
    await go("/candidaturas");
    await see("Nenhuma candidatura ainda");
    await see("Encontradas");
    equal(await page.getByPlaceholder("Cargo ou empresa").count(), 0, "filtros de candidatura");
    await page.getByRole("navigation", { name: "Visão" }).getByRole("link", { name: "Números" }).click();
    await page.waitForURL(/ver=numeros/);
    await see("Nenhum envio nas últimas 12 semanas");
    const charts = page.locator("section.surface", { has: page.getByRole("heading", { name: "Vagas encontradas" }) });
    equal((await charts.locator("li a").allInnerTexts()).map((text) => text.replace(/\s+/g, " ")), ["Estágios 3", "No Brasil 3", "Marketing e comunicação 3"], "gráficos");
    await screen("numeros");
  });
  await step("aba sem vagas", async () => {
    for (const rest of ["", "&tipo=estagios"]) {
      await go(`/oportunidades?aba=saved${rest}`);
      await see("Nenhuma vaga salva");
    }
    await screen("aba");
  });
}
