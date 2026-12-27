/** Vagas da ONU e atalhos para outros sites: operação, lista, página da vaga, candidatura e pesquisa. */
import { operationForm } from "../support/operation-form.mjs";

export const linked = true;

export async function run(tools) {
  const { page, step, go, see, button, screen, equal, mobile, services, db, world } = tools;
  const { chosen, choose, clear, onlySource, authorize, create } = operationForm(tools);
  const INTERNSHIP = "Intern - Public Information & Outreach";
  const readings = async () => (await services("state")).visits.filter((url) => new URL(url).host === "careers.un.org").length;
  const search = async (phrase, address) => {
    await go("/oportunidades/pesquisa");
    await page.fill("input[name=q]", phrase);
    await page.keyboard.press("Enter");
    await page.waitForURL(address);
    await page.waitForFunction(() => !/consultando/i.test(document.querySelector("main").innerText), null, { timeout: 40_000 });
  };

  await step("nova operação: a ONU já vem marcada", async () => {
    await go("/operacoes/nova");
    equal((await chosen("sources")).includes("un"), true, "ONU marcada");
    await see("Nações Unidas (ONU)");
  });
  await step("só estágio e só a ONU: cria, busca e conta o que ficou de fora", async () => {
    await page.fill("#name", "Estágio na ONU");
    await clear();
    await choose("Contrato", "Estágio");
    await onlySource("Nações Unidas (ONU)");
    equal(await chosen("sources"), ["un"], "fontes marcadas");
    await authorize();
    await create();
    await button("Buscar agora").first().click();
    await see("Ficaram de fora 2 vagas que só aceitam quem já trabalha na ONU ou está nos cadastros de aprovados dela.");
    equal(await readings(), 1, "leituras");
    await screen("operacao");
  });
  await step("lista de estágios: órgão e lugar no cartão", async () => {
    await go("/oportunidades/categoria/estagios");
    const card = page.locator("main li", { has: page.getByRole("link", { name: INTERNSHIP }) }).last();
    await see(card.getByText(/United Nations Example Programme/).first());
    await see(card.getByText(/Geneva, Suíça/).first());
    await screen("estagios");
  });
  await step("página do estágio: sem pagamento, escolaridade, visto, prazo e pedido do texto", async () => {
    const [{ id }] = await db(`SELECT m.id FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE m."profileId" = $1 AND o.title = $2`, world.ana.profileId, INTERNSHIP);
    await go(`/oportunidades/${id}`);
    for (const text of [
      "Estágio sem pagamento: viagem, visto e moradia ficam por conta de quem vai.",
      "Escolaridade compatível",
      "Exige visto para a Suíça",
      "Vaga publicada no UN Careers, da ONU",
      "Inscrições até",
      "Esta vaga chegou só com um resumo",
    ])
      await see(text);
    await screen("vaga");
  });
  await step("candidatura: o canal é o sistema da ONU, com o aviso de que ela não cobra", async () => {
    await button(/Candidatar|Preparar candidatura/).first().click();
    await page.waitForURL(/\/candidaturas\/[a-z0-9]+/);
    await see(/Inspira, da ONU/);
    await see("A ONU não cobra nada em nenhuma etapa.");
    await screen("candidatura");
  });
  await step("pesquisa avulsa: acha o cargo sem nova leitura, e os atalhos cabem na tela", async () => {
    const before = await readings();
    await search("information systems officer", /palavras=/);
    await see("INFORMATION SYSTEMS OFFICER");
    equal(await readings(), before, "leituras");
    for (const name of ["Direto no site", "Pelo Google"]) await see(page.getByRole("list", { name }));
    await screen("pesquisa");
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 780 });
      await screen("pesquisa-320");
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });
  await step("estágio no Brasil: os atalhos incluem CIEE e Nube e só trazem o que é recente", async () => {
    await search("estágio em marketing no Brasil", /tipo=estagio/);
    const links = await page.getByRole("list", { name: "Pelo Google" }).getByRole("link").evaluateAll((list) => list.map((a) => [a.innerText.trim(), a.href]));
    equal(links.some(([name]) => name === "CIEE e Nube"), true, "atalho do CIEE e do Nube");
    for (const [name, address] of links) {
      const { origin, searchParams } = new URL(address);
      equal([origin, /marketing/i.test(searchParams.get("q")), /^qdr:/.test(searchParams.get("tbs"))], ["https://www.google.com", true, true], `atalho ${name}`);
    }
    await screen("atalhos");
  });
  await step("integrações, dados de mercado e política citam a fonte", async () => {
    await go("/configuracoes/integracoes");
    await see("Nações Unidas (ONU)");
    await go("/inteligencia/fontes");
    await see("Quatro fontes ficam de fora");
    await go("/privacidade");
    await see("do IEL Carreiras, da ONU e dos quadros oficiais");
    await see(world.policy.version);
  });
}
