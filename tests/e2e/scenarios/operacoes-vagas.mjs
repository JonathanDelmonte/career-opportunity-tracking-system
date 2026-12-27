/** Operações de vagas com objetivo, área, países deixados de fora e frequência: criar, buscar, editar e listar. */
import { operationForm } from "../support/operation-form.mjs";

export const linked = true;

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, mobile, db } = tools;
  const action = (name) => button(name, { exact: true });
  const { choose, chosen, clear, authorize, create } = operationForm(tools);
  /** O valor de um critério na página da operação. */
  const criterion = async (name) => (await page.locator("dt", { hasText: new RegExp(`^${name}$`) }).first().locator("xpath=following-sibling::dd[1]").innerText()).replace(/\s+/g, " ").trim();
  const country = async (field, name) => {
    await page.locator(`#${field}`).click();
    await page.getByRole("option", { name }).first().click();
    if (mobile) await action("Concluir").click();
    else await page.keyboard.press("Escape");
  };
  const [name, objective] = ["Primeiro emprego", "Primeiro emprego com uma equipe que ensine."];

  await step("sem palavra-chave nem área: diz o que falta e guarda o que foi escrito", async () => {
    await go("/operacoes/nova");
    await screen("nova");
    await page.fill("#name", name);
    await page.fill("#objective", objective);
    await clear();
    await action("Criar operação").click();
    await see("Informe uma palavra-chave ou marque uma área, um contrato ou um nível.");
    equal(await page.inputValue("#objective"), objective, "objetivo");
  });
  await step("com contrato e área e sem palavra-chave, cria e mostra os critérios", async () => {
    const daily = page.getByRole("radio", { name: "Uma vez por dia" });
    await choose("Contrato", "Estágio");
    await choose("Área", "Dados e IA");
    await choose("Área", "Software e sistemas");
    if (!(await daily.isVisible())) await page.getByRole("switch", { name: /Buscar sozinha/ }).click();
    await daily.click();
    await authorize();
    await screen("preenchida");
    await create();
    equal([await criterion("Objetivo"), await criterion("Área"), await criterion("Contrato")], [objective, "Dados e IA, Software e sistemas", "Estágio"], "critérios");
    await screen("operacao");
  });
  await step("Buscar agora traz só estágios de dados ou de desenvolvimento", async () => {
    await action("Buscar agora").click();
    await page.getByText(/Última execução/).first().waitFor({ timeout: 40_000 });
    const [{ found, other }] = await db(
      `SELECT count(*)::int AS found, count(*) FILTER (WHERE o."contractType" IS DISTINCT FROM 'INTERNSHIP' OR o.area NOT IN ('DATA', 'SOFTWARE'))::int AS other
       FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" JOIN "SearchOperation" s ON s.id = ANY(m."operationIds") WHERE s.name = $1`,
      name,
    );
    equal([found > 0, other], [true, 0], "vagas dentro e fora do pedido");
    equal(await db(`SELECT id FROM "Opportunity" WHERE area IS NULL`), [], "vagas sem área");
    await screen("buscou");
  });
  await step("excluir o único país da busca é recusado no campo; com outro país, salva", async () => {
    await page.getByRole("link", { name: "Editar", exact: true }).first().click();
    await page.waitForURL(/\/editar$/);
    const operation = new URL(page.url()).pathname.replace("/editar", "");
    equal(await page.inputValue("#objective"), objective, "objetivo na edição");
    await country("countries", /^Portugal/);
    await country("excludedCountries", /^Portugal/);
    equal([await chosen("countries"), await chosen("excludedCountries")], [["PT"], ["PT"]], "países");
    await action("Salvar").click();
    await see("Todos os países da busca estão aqui. Tire pelo menos um.");
    await screen("paises");
    await country("countries", /^Brasil/);
    await action("Salvar").click();
    await see("Operação salva. A próxima rodada já usa os critérios novos.");
    await go(operation);
    equal(await criterion("Fora da busca"), "Portugal", "fora da busca");
  });
  await step("a lista das operações diz o que cada uma busca", async () => {
    await go("/operacoes");
    const row = page.getByRole("listitem").filter({ hasText: name }).first();
    await see(row.getByText(/Dados e IA/).first());
    await screen("lista");
  });
  await step("evento: o objetivo é salvo e aparece na página", async () => {
    await go("/operacoes/nova?tipo=eventos&categoria=tecnologia");
    await page.fill("#name", "Palestras");
    await page.fill("#objective", "Conhecer gente da área.");
    await authorize();
    await create();
    equal(await criterion("Objetivo"), "Conhecer gente da área.", "objetivo");
  });
}
