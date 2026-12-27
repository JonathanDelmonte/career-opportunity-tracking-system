/** Vagas do IEL Carreiras e a escolaridade que cada uma pede: operação, lista, página da vaga, pesquisa e candidatura. */
import { operationForm } from "../support/operation-form.mjs";

export const linked = true;

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, services, db, world } = tools;
  const { chosen, choose, group, clear, onlySource, authorize, create } = operationForm(tools);
  const [HIGHER, SECONDARY, APPRENTICE] = ["ESTÁGIO EM ENGENHARIA ELÉTRICA", "Gabinete do Desembargador", "Jovem Aprendiz - Recepção"];
  const visits = async () => (await services("state")).visits;
  const openJob = async (title) => {
    const [{ id }] = await db(`SELECT m.id FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE m."profileId" = $1 AND o.title LIKE $2`, world.ana.profileId, `${title}%`);
    await go(`/oportunidades/${id}`);
  };
  /** A lista de estágios diz que há impedimento para a vaga? */
  const blocked = async (title) => /Impedimento/.test(await page.locator("main li", { has: page.getByRole("link", { name: title }) }).last().innerText());
  const setLevel = (level) => db(`UPDATE "Education" SET level = $2 WHERE "profileId" = $1`, world.ana.profileId, level);

  await step("nova operação: quem estuda já vem com o IEL marcado", async () => {
    await go("/operacoes/nova");
    equal((await chosen("sources")).includes("iel"), true, "IEL marcado");
    await see("IEL Carreiras");
  });
  await step("só com o tipo da vaga e o IEL: cria, busca e conta o que achou", async () => {
    await page.fill("#name", "Estágio e aprendiz");
    await clear();
    await choose("Contrato", "Estágio");
    await group("Contrato").getByRole("button", { name: /aprendiz/i }).first().click();
    await onlySource("IEL Carreiras");
    equal(await chosen("sources"), ["iel"], "fontes marcadas");
    await authorize();
    await create();
    await button("Buscar agora").first().click();
    await see("3 compatíveis · 3 novas · Estados com vagas no portal agora: ES.");
    equal((await visits()).map((url) => new URL(url).host), Array(3).fill("carreiras.iel.org.br"), "páginas lidas");
    await screen("operacao");
  });
  await step("lista de estágios: o do ensino superior serve, o do ensino médio tem impedimento", async () => {
    await go("/oportunidades/categoria/estagios");
    await see(HIGHER);
    equal([await blocked(HIGHER), await blocked(new RegExp(SECONDARY))], [false, true], "impedimentos");
    await screen("estagios");
  });
  await step("página da vaga: o que ela pede, a conferência com o perfil e a base legal", async () => {
    await openJob(HIGHER);
    for (const text of ["Escolaridade pedida", "Ensino superior em andamento", "Escolaridade compatível", "R$ 1.200 – 1.701/mês"]) await see(text);
    await screen("vaga");
    await openJob(SECONDARY);
    for (const text of ["Do ensino médio ao curso técnico, em andamento", "Pede escolaridade do ensino médio ao curso técnico, em andamento", "O estágio faz parte de um curso, que precisa ser do nível que a vaga aceita."]) await see(text);
    await screen("impedimento");
  });
  await step("vaga de aprendiz: valor por hora com centavos e aviso para quem já passou da etapa", async () => {
    await openJob(APPRENTICE);
    for (const text of ["R$ 9,32/hora", "Do ensino fundamental completo ao ensino médio em andamento", "Confirme se a vaga aceita."]) await see(text);
    await screen("aprendiz");
  });
  await step("a formação mudou: a lista e a página se refazem", async () => {
    await setLevel("MEDIO");
    await go("/oportunidades/categoria/estagios");
    equal(await blocked(HIGHER), true, "impedimento de quem está no ensino médio");
    await openJob(HIGHER);
    await see("Pede ensino superior em andamento");
    await see("O perfil tem ensino médio em andamento.");
    await setLevel("GRADUACAO");
  });
  await step("pesquisa avulsa: acha a vaga do IEL sem ler o portal outra vez", async () => {
    const before = (await visits()).filter((url) => url.includes("iel.org.br")).length;
    await go("/oportunidades/pesquisa");
    await page.fill("input[name=q]", "estágio em engenharia elétrica");
    await page.keyboard.press("Enter");
    await page.waitForURL(/tipo=estagio/);
    await see(page.getByRole("list", { name: "Vagas encontradas" }).getByText(HIGHER));
    await page.waitForFunction(() => !/consultando/i.test(document.querySelector("main").innerText), null, { timeout: 40_000 });
    equal((await visits()).filter((url) => url.includes("iel.org.br")).length, before, "leituras do portal");
    await screen("pesquisa");
  });
  await step("candidatura: o canal é o portal do IEL", async () => {
    await openJob(HIGHER);
    await button(/Candidatar|Preparar candidatura/).first().click();
    await page.waitForURL(/\/candidaturas\/[a-z0-9]+/);
    await see(/IEL Carreiras/);
    await screen("candidatura");
  });
  await step("integrações e política citam a fonte", async () => {
    await go("/configuracoes/integracoes");
    await see("IEL Carreiras");
    await go("/privacidade");
    await see("do IEL Carreiras, da ONU e dos quadros oficiais");
    await see(world.policy.version);
  });
}
