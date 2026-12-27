/** Limites de envio e modo automático: validação, autorização e critérios. */
export async function run({ page, step, go, see, button, screen, equal, prepare }) {
  const save = () => button("Salvar", { exact: true }).click();
  const consent = () => page.getByLabel(/Autorizo o modo automático/);
  const autoSwitch = () => page.getByText("Modo automático", { exact: true }).last();

  await step("limites inválidos", async () => {
    await go("/configuracoes/automacao");
    await page.fill("#dailyLimit", "99");
    await page.fill("#weeklyLimit", "3");
    await page.fill("#minIntervalMinutes", "abc");
    await save();
    await see("Revise os campos");
    await screen("limites-erro");
    equal([await page.inputValue("#dailyLimit"), await page.inputValue("#minIntervalMinutes")], ["99", "abc"], "o digitado");
  });
  await step("limites válidos", async () => {
    const values = { dailyLimit: "8", weeklyLimit: "30", sourceDailyLimit: "4", operationDailyLimit: "4", minIntervalMinutes: "5", windowStart: "09:00", windowEnd: "18:30" };
    for (const [id, value] of Object.entries(values)) await page.fill(`#${id}`, value);
    await page.getByText("Dom", { exact: true }).click();
    await page.selectOption("#timeZone", "Europe/Lisbon");
    await save();
    await see("Limites salvos");
    const shown = async () => [await page.inputValue("#dailyLimit"), await page.inputValue("#windowStart"), await page.inputValue("#windowEnd"), await page.inputValue("#timeZone")];
    equal(await shown(), ["8", "09:00", "18:30", "Europe/Lisbon"], "logo depois de salvar");
    await screen("limites-salvos");
    await page.reload({ waitUntil: "networkidle" });
    equal(await shown(), ["8", "09:00", "18:30", "Europe/Lisbon"], "depois de recarregar");
    equal(await page.locator('input[name="weekdays"]:checked, input[type="hidden"][name="weekdays"]').count(), 6, "dias");
    await see("de 8");
  });
  await step("sair sem salvar avisa", async () => {
    await page.fill("#dailyLimit", "9");
    await page.getByRole("link", { name: "Modo automático" }).click();
    await see("Sair sem salvar?");
    await screen("limites-sair", false);
    await button("Sair sem salvar").click();
    await page.waitForURL(/aba=automatico/);
  });
  await step("modo automático sem IA", async () => {
    await autoSwitch().click();
    await save();
    await see("configure um provedor");
    await screen("automatico-sem-ia");
  });
  await step("modo automático pede autorização", async () => {
    await prepare("ai");
    await go("/configuracoes/automacao?aba=automatico");
    await autoSwitch().click();
    await see("Autorizo o modo automático neste perfil");
    await save();
    await see("marque a autorização");
    await screen("automatico-sem-aceite");
  });
  await step("critérios com erro e salvos", async () => {
    await consent().check();
    await page.fill("#minScore", "80");
    for (const [id, value] of [["blockedCompanies", "Empresa Que Não Quero"], ["cities", "São Paulo"]]) {
      await page.fill(`#${id}`, value);
      await page.press(`#${id}`, "Enter");
    }
    await page.fill("#salaryMin", "2500");
    await page.getByText("Estágio", { exact: true }).first().click();
    await save();
    await see("Escolha a moeda");
    equal(await consent().isChecked(), true, "autorização continua marcada");
    await page.getByText("R$ Real", { exact: true }).click();
    await page.getByText("por mês", { exact: true }).click();
    await save();
    await see("Modo automático ligado");
    await screen("automatico-salvo");
  });
  await step("critérios depois de recarregar", async () => {
    await page.reload({ waitUntil: "networkidle" });
    equal([await page.inputValue("#minScore"), await page.inputValue("#salaryMin")], ["80", "2500"], "critérios");
    await see("Empresa Que Não Quero");
    await see("São Paulo");
    equal(await consent().count(), 0, "pedido de autorização");
    await screen("automatico-ligado");
  });
  await step("a privacidade lista a autorização", async () => {
    await go("/configuracoes/privacidade");
    await see("Modo automático");
    await screen("privacidade");
  });
}
