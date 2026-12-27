/** Rede lenta: a barra de progresso, o menu do celular e a fonte do currículo, que só baixa inteira quando precisa. */
export async function run({ page, context, step, go, button, equal, mobile }) {
  const devtools = await context.newCDPSession(page);
  await devtools.send("Network.enable");
  const slow = (latency) => devtools.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: latency ? 200e3 : -1, uploadThroughput: latency ? 80e3 : -1 });
  /** A barra acende e apaga com uma transição: espera ela chegar ao fim. */
  const bar = (on) =>
    page.waitForFunction((lit) => "navigating" in document.documentElement.dataset === lit && Number(getComputedStyle(document.querySelector(".nav-progress")).opacity) === Number(lit), on);
  const menu = page.getByRole("dialog");
  const item = (mobile ? menu : page.locator("aside")).getByRole("link", { name: "Todas as oportunidades", exact: true });
  const openMenu = async () => {
    if (!mobile) return;
    await button(/menu/i).first().click();
    await menu.waitFor();
  };

  await go("/painel");
  await step("parada, sem barra", () => bar(false));
  await step("rede lenta: a barra acende e some quando a tela chega", async () => {
    await slow(1200);
    await openMenu();
    await item.click();
    await bar(true);
    if (mobile) equal(await menu.isVisible(), true, "menu aberto até a tela chegar");
    await page.getByRole("heading", { level: 1, name: "Todas as oportunidades", exact: true }).waitFor({ timeout: 30_000 });
    await bar(false);
    if (mobile) await menu.waitFor({ state: "hidden" });
  });
  await step("tocar no item da tela atual não deixa a barra acesa", async () => {
    await openMenu();
    await item.click();
    if (mobile) await menu.waitFor({ state: "hidden" });
    await page.waitForTimeout(3500);
    await bar(false);
  });

  await slow(0);
  const fonts = [];
  page.on("response", (r) => /\.(woff2|ttf)(\?|$)/.test(r.url()) && fonts.push(r.url()));
  const whole = () => fonts.filter((url) => /\.ttf/.test(url)).length;
  await step("currículos: só o recorte leve da fonte", async () => {
    await go("/curriculos");
    equal([whole(), fonts.some((url) => /\.woff2/.test(url))], [0, true], "fontes completas e recorte");
  });
  await step("letras gregas e cirílicas baixam a fonte completa", async () => {
    const full = page.waitForResponse(/\.ttf/);
    await page.evaluate(() => {
      const paper = [...document.querySelectorAll("article, div")].find((e) => /latin/i.test(getComputedStyle(e).fontFamily));
      paper.appendChild(document.createElement("p")).textContent = "Ελληνικά Разработчик";
    });
    equal((await full).ok(), true, "fonte completa");
  });
}
