/** Inteligência de mercado: gráficos, área, ranking com pesos da pessoa, comparação de países e atalhos. */
export const weight = 2;

const MARKET = "/inteligencia";

export async function run({ page, context, step, go, see, gone, button, screen, equal, mobile }) {
  const chart = page.locator('figure svg[role="img"]').first();
  const label = () => chart.getAttribute("aria-label");
  const ranking = () => page.locator("ol > li summary").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ").trim().slice(0, 40)));
  const weights = page.getByText("O que pesa na nota").first();

  await step("painel e integrações com as estatísticas", async () => {
    await go("/painel");
    equal(await page.getByText("Módulos", { exact: true }).count(), 0, "lista de módulos");
    await screen("painel");
    await go("/configuracoes/integracoes");
    await see("Estatísticas de mercado");
    await see(/\d+ de \d+ conjuntos de dados lidos/);
    await screen("integracoes");
  });
  await step("gráfico: um ponto mostra o período dele", async () => {
    await go(MARKET);
    await chart.scrollIntoViewIfNeeded();
    const before = await label();
    const { x, y, width, height } = await chart.boundingBox();
    if (mobile) {
      // Deslizar o dedo pelo gráfico, sem soltar.
      const device = await context.newCDPSession(page);
      for (const [type, part] of [["touchStart", 0.8], ["touchMove", 0.65], ["touchMove", 0.5]]) await device.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x: x + width * part, y: y + height / 2 }] });
    } else await page.mouse.move(x + width / 2, y + height / 2);
    await page.waitForFunction((old) => document.querySelector('figure svg[role="img"]').getAttribute("aria-label") !== old, before);
    await screen("grafico", false);
  });
  await step("gráfico: setas do teclado e a mesma informação em tabela", async () => {
    await go(MARKET);
    await chart.focus();
    const before = await label();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    equal((await label()) === before, false, "a seta não moveu");
    await page.getByText("Ver em tabela").first().click();
    equal((await page.locator("figure details[open] tbody tr").count()) >= 5, true, "linhas na tabela");
  });
  await step("área dos anúncios e tecnologias por país", async () => {
    const areas = page.getByRole("navigation", { name: "Área" });
    await go(MARKET);
    await areas.getByRole("link", { name: /Dados/ }).click();
    await page.waitForURL(/area=data/);
    equal(await areas.locator("[aria-current]").innerText(), "Dados e análise", "área atual");
    await go(`${MARKET}?ver=tecnologias`);
    await page.locator("main select").first().selectOption("DE");
    await page.waitForURL(/pais=DE/);
    await see("Alemanha");
  });
  await step("ranking: abrir um país", async () => {
    await go(`${MARKET}/paises`);
    await page.locator("ol > li summary").first().click();
    await see("Salários, vagas e regras de visto");
    await screen("ranking");
  });
  await step("pesos: mudar, ver a ordem mudar e voltar", async () => {
    await go(`${MARKET}/paises`);
    const before = await ranking();
    await weights.click();
    for (const [field, value] of [["language", 0], ["rights", 0], ["pay", 5]]) await page.locator(`#peso-${field}`).fill(String(value));
    await button("Refazer o ranking").click();
    await see("pesos seus");
    equal(JSON.stringify(await ranking()) === JSON.stringify(before), false, "a ordem não mudou");
    if (!(await page.locator("#peso-pay").isVisible())) await weights.click();
    await screen("pesos");
    await button("Voltar aos pesos padrão").click();
    await gone("pesos seus");
    equal(await ranking(), before, "ordem padrão");
  });
  await step("profissão: usar nas comparações", async () => {
    await go(`${MARKET}/profissoes/ciencia-de-dados`);
    await button("Usar nas comparações").click();
    await see("Usada nas suas comparações");
    await go(`${MARKET}/paises?ver=comparar`);
    equal(await page.getByLabel("Profissão dos salários").inputValue(), "ciencia-de-dados", "profissão");
    await screen("lado-a-lado");
  });
  await step("países lado a lado: tirar, incluir pela busca e parar no limite", async () => {
    const field = page.locator("#paises-comparados");
    const compared = page.getByRole("list", { name: "Países comparados" }).getByRole("listitem");
    await go(`${MARKET}/paises?ver=comparar`);
    equal(await compared.count(), 5, "países no começo");
    await button("Tirar União Europeia").click();
    await page.waitForURL(/paises=BR%2CUS%2CCA%2CGB/);
    for (const [typed, code] of [["Portu", "PT"], ["Aleman", "DE"]]) {
      await field.click();
      if (mobile) await page.getByRole("combobox", { name: /Incluir outro país|Buscar/ }).last().tap();
      await page.keyboard.type(typed, { delay: 20 });
      await page.keyboard.press("Enter");
      await page.waitForURL(new RegExp(`paises=.*${code}`));
      await page.keyboard.press("Escape");
    }
    equal(await compared.count(), 6, "países no limite");
    equal(await field.isDisabled(), true, "campo desligado no limite");
    equal(await page.locator("main table").first().locator("tbody").first().locator('th[scope="col"], th[scope="colgroup"]').count(), 7, "colunas");
    await screen("comparar");
  });
  await step("operação de vagas já com o país", async () => {
    await go(`${MARKET}/paises/pt`);
    await page.locator('a[href*="/operacoes/nova?pais="]').first().click();
    await page.waitForURL(/operacoes\/nova\?pais=PT/);
    await see("Portugal");
    await screen("operacao");
  });
  await step("menu: as quatro telas de Inteligência", async () => {
    await go("/painel");
    if (mobile) await button(/menu/i).first().click();
    const items = { "Mercado de trabalho": MARKET, "Análise de países": `${MARKET}/paises`, "Profissões em alta": `${MARKET}/profissoes`, Relatórios: `${MARKET}/relatorios` };
    for (const [name, href] of Object.entries(items)) await see(page.locator(`nav a[href="${href}"]`).filter({ hasText: name, visible: true }).first());
    await page.locator(`nav a[href="${MARKET}/profissoes"]`).last().click();
    await page.waitForURL(/profissoes$/);
  });
}
