/** Inteligência de mercado: gráficos, área, ranking com pesos da pessoa, comparação de países e atalhos. */
export const weight = 2;

const MARKET = "/inteligencia";

export async function run({ page, context, step, go, see, gone, button, screen, equal, mobile }) {
  const charts = page.locator('figure svg[role="img"]');
  const chart = charts.first();
  const label = (of = chart) => of.getAttribute("aria-label");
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
  /** Um lugar do gráfico: a parte da largura, a partir da esquerda, na metade da altura. */
  const spot = async (of, part) => {
    const { x, y, width, height } = await of.boundingBox();
    return { x: x + width * part, y: y + height / 2 };
  };
  /** O período lido no gráfico ("fevereiro de 2023"), depois de um instante para ele se firmar. */
  const period = async (of = chart) => {
    await page.waitForTimeout(150);
    return (await label(of)).split(": ")[1].split(",")[0];
  };
  /** Dedo ou mouse, conforme o aparelho: aponta um lugar e, no celular, já tira o dedo. */
  const point = async (of, part) => {
    const { x, y } = await spot(of, part);
    await (mobile ? page.touchscreen.tap(x, y) : page.mouse.move(x, y));
  };
  const away = () => (mobile ? page.getByText("100 é o nível de").first().tap() : page.mouse.move(5, 5));

  await step("gráfico: apontar um lugar mostra o período dele em todos, e sair volta ao mais recente", async () => {
    await go(MARKET);
    await chart.scrollIntoViewIfNeeded();
    const latest = await period();
    await point(chart, 0.5);
    const middle = await period();
    equal(middle === latest, false, "o período do meio");
    await see(page.locator("figure p").filter({ hasText: middle }).first());
    equal(await period(charts.nth(1)), middle, "o mesmo período no gráfico ao lado");
    await screen("grafico", false);
    await point(charts.nth(1), 0.25);
    const earlier = await period();
    equal([latest, middle].includes(earlier), false, "outro lugar, no gráfico ao lado");
    equal(await period(charts.nth(1)), earlier, "o mesmo período nos dois");
    await away();
    equal(await period(), latest, "depois de sair");
  });
  if (mobile)
    await step("gráfico no celular: deslizar percorre os períodos, e rolar a página não mexe nele", async () => {
      const device = await context.newCDPSession(page);
      const touch = async (type, at) => {
        await device.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
        await page.waitForTimeout(16);
      };
      const latest = await period();
      await touch("touchStart", await spot(chart, 0.8));
      for (const part of [0.7, 0.6, 0.5]) await touch("touchMove", await spot(chart, part));
      const middle = await period();
      equal(middle === latest, false, "o período sob o dedo");
      await touch("touchEnd");
      equal(await period(), middle, "depois de tirar o dedo");
      /** O dedo sobe a partir do gráfico: quem anda é a página. */
      const scroll = async () => {
        const { x, y } = await spot(chart, 0.3);
        const top = await page.evaluate(() => scrollY);
        await touch("touchStart", { x, y });
        for (const up of [5, 20, 40, 60, 80]) await touch("touchMove", { x, y: y - up });
        await touch("touchEnd");
        equal((await page.evaluate(() => scrollY)) > top, true, "a página rolou com o dedo no gráfico");
      };
      await scroll();
      equal(await period(), middle, "o período escolhido, depois de rolar");
      await page.reload({ waitUntil: "networkidle" });
      await chart.scrollIntoViewIfNeeded();
      await scroll();
      equal(await period(), latest, "sem período escolhido, rolar não escolhe");
    });
  await step("gráfico das candidaturas por semana: reage do mesmo jeito", async () => {
    await go("/candidaturas?ver=numeros");
    const weekly = page.locator("section", { hasText: "Candidaturas por semana" }).locator('figure svg[role="img"]').first();
    const balloon = page.getByRole("presentation").filter({ hasText: /enviadas/ });
    await weekly.scrollIntoViewIfNeeded();
    await point(weekly, 0.55);
    await page.waitForTimeout(150);
    const week = (await balloon.innerText()).split("\n")[0];
    await see(page.locator(`rect[aria-label^="Semana de ${week}:"]`));
    await screen("semanas", false);
    await point(weekly, 0.95);
    await page.waitForTimeout(150);
    equal((await balloon.innerText()).split("\n")[0] === week, false, "a semana ao lado");
    await (mobile ? page.getByText("Envios e entrevistas nas últimas 12 semanas.").tap() : page.mouse.move(5, 5));
    await balloon.waitFor({ state: "hidden" });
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
