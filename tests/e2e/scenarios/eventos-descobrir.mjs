/** Descobrir eventos: frase, exemplos, filtros, buscas vizinhas, salvar, descartar e desfazer. */
export const weight = 2;

export async function run({ page, step, go, see, gone, button, screen, equal, mobile, world }) {
  const PHRASE = "Eventos de empreendedorismo em São Paulo nos próximos 60 dias";
  const EUROPE = "Workshops gratuitos de inteligência artificial na Europa";
  const box = page.getByRole("textbox", { name: "O que você procura" }).or(page.getByRole("searchbox", { name: "O que você procura" }));
  const chips = () => page.getByRole("list", { name: "Filtros em vigor" }).getByRole("link").allInnerTexts();
  const params = (...keys) => keys.map((k) => new URL(page.url()).searchParams.get(k));
  const row = (title) => page.locator("li").filter({ has: page.getByRole("link", { name: title }) }).last();
  const menu = () => page.getByRole("dialog").last();
  const search = async (phrase) => {
    await go("/eventos");
    await box.fill(phrase);
    await button("Buscar", { exact: true }).click();
    await page.waitForURL(/q=/);
  };
  const openFilters = () => page.locator("summary", { hasText: "Filtros" }).click();
  const apply = (address) => Promise.all([page.waitForURL(address), button("Aplicar filtros").click()]);

  await step("a frase completa vira critérios", async () => {
    await search(PHRASE);
    equal(params("categoria", "cidade", "periodo"), ["empreendedorismo", "São Paulo, SP", "60"], "endereço");
    await see("Encontro de Empreendedorismo Feminino");
    equal(await chips(), ["Empreendedorismo", "São Paulo, SP", "Próximos 60 dias", "Limpar"], "filtros");
    equal(await box.inputValue(), PHRASE, "caixa");
    await screen("frase");
  });
  await step("tirar um filtro pelo x", async () => {
    await page.getByRole("link", { name: "Tirar o filtro Próximos 60 dias" }).click();
    await page.waitForURL((u) => !u.searchParams.has("periodo"));
    equal(await chips(), ["Empreendedorismo", "São Paulo, SP", "Limpar"], "filtros");
    equal(await box.inputValue(), "", "a frase não vale mais e sai da caixa");
  });
  await step("voltar no navegador devolve a busca anterior", async () => {
    await page.goBack();
    await page.waitForURL((u) => u.searchParams.has("periodo"));
    await see(page.getByRole("link", { name: "Tirar o filtro Próximos 60 dias" }));
    equal(await box.inputValue(), PHRASE, "caixa");
  });
  await step("frase com tipo, preço, assunto e região", async () => {
    await search(EUROPE);
    equal(params("categoria", "pais", "gratis"), ["inteligencia-artificial;workshops", "EUROPE", "1"], "endereço");
    equal(await chips(), ["Inteligência artificial", "Workshops", "Europa", "Gratuitos", "Limpar"], "filtros");
    await see("AI Builders Workshop Berlin");
    await screen("europa");
  });
  await step("exemplo clicável", async () => {
    await go("/eventos");
    await page.getByRole("link", { name: EUROPE }).click();
    await page.waitForURL(/gratis=1/);
    equal(params("categoria", "pais", "gratis"), ["inteligencia-artificial;workshops", "EUROPE", "1"], "endereço");
    await see("AI Builders Workshop Berlin");
  });
  await step("formulário de filtros", async () => {
    await go("/eventos?onde=mundo");
    await openFilters();
    const group = (name) => page.getByRole("group", { name, exact: true });
    await group("Assuntos").getByRole("button", { name: "Design" }).click();
    await group("Tipos de evento").getByRole("button").first().click();
    await group("Tipos de evento").getByRole("button", { pressed: true }).first().click();
    await page.getByLabel("Com alguma destas palavras").fill("milano");
    await page.keyboard.press("Enter");
    await group("Modalidade").getByRole("button", { name: "Presencial" }).click();
    await page.getByRole("switch", { name: /Mostrar também os sem categoria/ }).click();
    await apply(/categoria=design/);
    equal(params("palavras", "formato", "todos", "onde"), ["milano", "presencial", "1", "mundo"], "endereço");
    await see("Milano Design Talks");
    equal(await page.locator("details[open] summary", { hasText: "Filtros" }).count(), 0, "painel de filtros aberto");
  });
  await step("cidade, país e datas nos filtros", async () => {
    await go("/eventos?onde=mundo");
    await openFilters();
    await page.getByLabel("Cidades", { exact: true }).fill("Juiz de Fora");
    await page.keyboard.press("Enter");
    await page.locator("#f-places").click();
    await page.getByRole("option", { name: /Portugal/ }).first().click();
    if (mobile) await button("Concluir").click();
    else await page.keyboard.press("Escape");
    await page.getByRole("radiogroup", { name: "Nos próximos" }).getByRole("radio", { name: "30 dias" }).click();
    await page.getByRole("switch", { name: /Só gratuitos/ }).click();
    await apply(/cidade=/);
    equal(params("cidade", "pais", "periodo", "gratis", "onde"), ["Juiz de Fora", "PT", "30", "1", null], "endereço");
    await screen("vazio");
  });
  await step("lista vazia oferece buscas vizinhas, com o número certo", async () => {
    await go("/eventos?categoria=audiovisual&cidade=Juiz de Fora, MG&periodo=60");
    await see("Nenhum evento com estes filtros");
    await screen("vizinhas");
    const brazil = page.getByRole("region", { name: "Resultado da busca" }).getByRole("listitem").filter({ hasText: /^Brasil/ });
    const promised = /(\d+) eventos?$/.exec((await brazil.innerText()).replace(/\s+/g, " ").trim())[1];
    await brazil.getByRole("link").click();
    await page.waitForURL(/pais=BR/);
    await see("Oficina de audiovisual com celular");
    equal(/^(\d+) evento/.exec(await page.getByRole("region", { name: "Eventos encontrados" }).innerText())[1], promised, "tamanho da lista");
    equal(params("periodo"), ["60"], "o resto da busca");
  });
  await step("salvar pela lista", async () => {
    await go("/eventos?q=&cidade=São Paulo, SP");
    const fair = row("Feira de Profissões e Estágios");
    await fair.getByRole("button", { name: "Salvar no calendário" }).click();
    await see(fair.getByRole("button", { name: "Salvo. Remover dos salvos" }));
    await fair.getByRole("button", { name: /Mais opções/ }).click();
    const options = menu();
    await options.getByRole("button", { name: "Marcar como inscrito" }).click();
    await see(fair.getByRole("button", { name: "Inscrição feita. Remover dos salvos" }));
    await gone(options);
    await fair.getByRole("button", { name: /Mais opções/ }).click();
    await menu().getByRole("button", { name: "Tirar dos salvos" }).click();
    await see(fair.getByRole("button", { name: "Salvar no calendário" }));
  });
  const HACKATHON = "Hackathon Cidades Inteligentes";
  const hackathon = page.getByRole("link", { name: HACKATHON });
  const discard = async () => {
    await row(HACKATHON).getByRole("button", { name: /Mais opções/ }).click();
    await menu().getByRole("button", { name: "Não tenho interesse" }).click();
    await see("não aparece mais nas suas listas");
  };
  await step("não tenho interesse, e desfazer", async () => {
    await discard();
    await gone(hackathon);
    await screen("desfazer", false);
    await button("Desfazer").click();
    await see(hackathon);
  });
  await step("o descartado continua fora ao recarregar e volta pela lista de descartados", async () => {
    await discard();
    await page.waitForLoadState("networkidle");
    await page.reload({ waitUntil: "networkidle" });
    equal(await hackathon.count(), 0, "ainda na lista");
    await see("Você tirou 1 evento desta lista.");
    await page.locator("li", { hasText: "Você tirou 1 evento" }).getByRole("link", { name: "Ver" }).click();
    await page.waitForURL(/descartados=1/);
    await button("Mostrar de novo").click();
    await see("Nenhum evento descartado nesta busca");
    await page.getByRole("link", { name: "Voltar aos eventos" }).click();
    await see(hackathon);
  });
  await step("a situação das fontes abre com licença e motivo", async () => {
    await page.locator("summary", { hasText: "Fontes desta busca" }).click();
    await see("confs.tech");
    await screen("fontes");
  });
  await step("a página de categoria continua nela ao filtrar", async () => {
    await go("/eventos/categoria/workshops?onde=mundo");
    await see(page.getByRole("heading", { level: 1, name: "Workshops" }));
    await openFilters();
    await page.getByRole("switch", { name: /Só gratuitos/ }).click();
    await apply(/gratis=1/);
    equal(new URL(page.url()).pathname, "/eventos/categoria/workshops", "caminho");
  });
  await step("a operação mostra os eventos novos e marca todos como vistos", async () => {
    await go(`/eventos?operacao=${world.operations.active}`);
    await see("Eventos encontrados pela operação");
    await see(page.getByRole("img", { name: "Ainda não visto" }).first());
    await button("Marcar todos como vistos").click();
    await gone(page.getByRole("img", { name: "Ainda não visto" }).first());
    await gone(button("Marcar todos como vistos"));
  });
  await step("salvar como operação leva os critérios", async () => {
    await go("/eventos?categoria=empreendedorismo&cidade=São Paulo, SP&periodo=60");
    await page.getByRole("link", { name: "Salvar como operação" }).click();
    await page.waitForURL(/operacoes\/nova/);
    await see(page.getByRole("group", { name: "Assuntos" }).getByRole("button", { name: "Empreendedorismo", pressed: true }));
    await see("São Paulo, SP");
    await see(page.getByRole("radio", { name: "60 dias", checked: true }));
    await screen("operacao");
  });
}
