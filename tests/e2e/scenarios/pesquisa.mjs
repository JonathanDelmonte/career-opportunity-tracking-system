/** Pesquisa avulsa de vagas: a frase vira filtros, as fontes são consultadas na hora, e a busca vira operação. */
import { operationForm } from "../support/operation-form.mjs";

export const weight = 2;
export const linked = true;

const SCREEN = "/oportunidades/pesquisa";

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, mobile, services, db } = tools;
  const action = (name) => button(name, { exact: true });
  const { chosen, authorize, create } = operationForm(tools);
  const result = (text) => page.getByRole("list", { name: "Vagas encontradas" }).getByRole("listitem").filter({ hasText: text }).first();
  const filters = () => page.getByRole("list", { name: "Filtros em vigor" }).getByRole("link", { name: /^Tirar/ }).allInnerTexts();
  const visits = async () => (await services("state")).visits;
  const asking = () => page.waitForFunction(() => /consultando/i.test(document.querySelector("main").innerText));
  const answered = () => page.waitForFunction(() => !/consultando/i.test(document.querySelector("main").innerText), null, { timeout: 40_000 });
  const search = async (phrase) => {
    await page.fill("input[name=q]", phrase);
    await page.keyboard.press("Enter");
  };
  // Tempo para ver a tela enquanto as fontes respondem.
  await services("web", { delay: 300 });

  await step("sem busca: caixa, exemplos e o que é pesquisado; nenhuma fonte é lida", async () => {
    await go("/oportunidades");
    await page.getByRole("link", { name: "Pesquisar vagas", exact: true }).last().click();
    await page.waitForURL((u) => u.pathname === SCREEN);
    await see("Experimente:");
    await see("Não é a internet inteira");
    await screen("inicio");
    equal(await visits(), [], "consultas");
  });
  await step("a frase vira filtros, e as fontes são consultadas com a página aberta", async () => {
    await search("estágio em marketing em Belo Horizonte");
    await page.waitForURL(/tipo=estagio/);
    await asking();
    await screen("consultando");
    // Quem pede uma cidade quer trabalhar nela: a busca deixa de fora o que é só remoto.
    equal((await filters()).sort(), ["Belo Horizonte, MG", "Estágio", "Híbrido", "Marketing e comunicação", "Presencial"], "filtros");
    await answered();
    await screen("resultado");
    equal((await visits()).length > 0, true, "consultas feitas");
  });
  await step("fontes de consulta: só as primeiras combinações, e diz que foi uma parte", async () => {
    await search("suporte técnico remoto no Brasil");
    await page.waitForURL(/modo=remoto/);
    await answered();
    await see("(gravada 1)");
    await page.locator("summary", { hasText: /Fontes desta busca|Consultadas em parte/ }).click();
    await screen("remoto");
  });
  await step("Consultar mais faz as combinações seguintes, sem repetir nenhuma", async () => {
    const before = (await visits()).length;
    await action("Consultar mais").click();
    await asking();
    await answered();
    const after = await visits();
    equal(after.length > before, true, "consultas novas");
    equal(new Set(after).size, after.length, "consultas sem repetição");
  });
  await step("salvar guarda a vaga no perfil; o cartão muda sem sair da página", async () => {
    const card = result("(gravada 1)");
    const link = card.getByRole("link").first();
    const title = (await link.innerText()).trim();
    equal(await link.getAttribute("target"), "_blank", "o título abre o anúncio");
    await card.getByRole("button", { name: "Salvar", exact: true }).click();
    await see(card.getByText("Salva", { exact: true }));
    await see(card.getByRole("button", { name: "Tirar das salvas" }));
    equal((await link.getAttribute("href")).startsWith("/oportunidades/"), true, "o título abre a página da vaga");
    equal(await db(`SELECT m.status FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE o.title = $1`, title), [{ status: "SAVED" }], "vaga guardada");
    await screen("salva", false);
  });
  await step("Candidatar-se direto da pesquisa salva a vaga e abre a candidatura", async () => {
    await result("(gravada 2)").getByRole("button", { name: /Candidatar-se/ }).click();
    await page.waitForURL(/\/candidaturas\/[a-z0-9]+$/);
    await see("(gravada 2)");
  });
  await step("tirar um filtro refaz a busca; os do formulário vão para o endereço", async () => {
    await go(`${SCREEN}?area=software&nivel=junior&pais=EUROPE`);
    await answered();
    await page.getByRole("link", { name: "Tirar o filtro Europa" }).click();
    await page.waitForURL((u) => !u.search.includes("pais="));
    await page.locator("summary", { hasText: "Filtros" }).click();
    await screen("filtros");
    await page.getByRole("group", { name: "Modalidade", exact: true }).getByRole("button", { name: "Remoto", exact: true }).click();
    await page.getByRole("radio", { name: "1 semana" }).click();
    await page.locator("#f-out").click();
    await page.getByRole("option", { name: /^Brasil/ }).first().click();
    if (mobile) await action("Concluir").click();
    else await page.keyboard.press("Escape");
    await button(/^(Aplicar|Buscar|Ver)/).last().click();
    await page.waitForURL((u) => u.searchParams.get("modo") === "remoto" && u.searchParams.get("dias") === "7" && u.searchParams.get("fora") === "BR");
    await answered();
    await screen("filtrado");
  });
  await step("busca ampla: ordem, páginas e o que ficou de fora", async () => {
    await go(`${SCREEN}?area=software`);
    await answered();
    await see("das mais recentes às mais antigas");
    await screen("ampla");
  });
  await step("Salvar como operação leva a busca para o formulário", async () => {
    await go(`${SCREEN}?area=marketing&tipo=estagio&cidade=Belo+Horizonte,+MG&pais=EUROPE&fora=PT&dias=30`);
    await answered();
    await page.getByRole("link", { name: "Salvar como operação" }).click();
    await page.waitForURL(/\/operacoes\/nova\?origem=pesquisa/);
    await see("Os campos já vêm da busca que você fez");
    equal([await chosen("cities"), await chosen("excludedCountries"), await chosen("areas"), await chosen("contractTypes")], [["Belo Horizonte, MG"], ["PT"], ["MARKETING"], ["INTERNSHIP"]], "campos");
    await screen("operacao");
    await page.fill("#name", "Estágio em marketing");
    await authorize();
    await create();
  });
}
