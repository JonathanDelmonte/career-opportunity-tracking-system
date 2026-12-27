/** Operações de eventos: criar, buscar agora, editar, duplicar, pausar e excluir. */
export async function run({ page, step, go, see, gone, button, screen, equal, world }) {
  const action = (name) => button(name, { exact: true });
  const group = (name) => page.getByRole("group", { name, exact: true }).last();
  const name = page.getByLabel("Nome da operação");
  const pressed = (title) => group(title).getByRole("button", { pressed: true });
  const more = () => button(/Mais opções de/).click();
  const paused = page.getByText("Pausada", { exact: true }).first();

  await step("escolher o tipo ao criar", async () => {
    await go("/operacoes/nova");
    await screen("nova");
    await page.getByRole("link", { name: /Eventos/ }).first().click();
    await page.waitForURL(/tipo=eventos/);
    await see(group("Assuntos"));
  });
  await step("sem nome nem critério, os erros aparecem", async () => {
    await name.fill("");
    for (const title of ["Assuntos", "Tipos de evento"]) while (await pressed(title).count()) await pressed(title).first().click();
    await action("Criar operação").click();
    await see("Dê um nome à operação");
    await screen("erros");
  });
  await step("criar", async () => {
    await name.fill("Oficinas no Rio");
    await group("Tipos de evento").getByRole("button", { name: "Workshops" }).click();
    await page.getByLabel("Cidades", { exact: true }).fill("Rio de Janeiro, RJ");
    await page.keyboard.press("Enter");
    await page.getByRole("radiogroup", { name: "Eventos nos próximos" }).getByRole("radio", { name: "90 dias" }).click();
    const automatic = page.getByRole("switch", { name: /Buscar sozinha/ });
    if ((await automatic.getAttribute("aria-checked")) === "false") await automatic.click();
    const terms = page.getByRole("checkbox").or(page.getByRole("switch", { name: /autorizo/i }));
    if (await terms.count()) await terms.first().click();
    await action("Criar operação").click();
    await page.waitForURL(/criada=1/);
    await see(page.getByRole("heading", { level: 1, name: "Oficinas no Rio" }));
    await screen("criada");
  });
  await step("buscar agora", async () => {
    await action("Buscar agora").click();
    await page.getByText(/Busca concluída|Busca parcial/).first().waitFor({ timeout: 60_000 });
    await see(page.getByRole("list", { name: "Resultado por fonte" }));
    await screen("buscou");
    await page.getByRole("link", { name: "Ver os eventos" }).click();
    await page.waitForURL(/operacao=/);
    await see("Oficina de audiovisual com celular");
  });
  await step("editar", async () => {
    await page.goBack();
    await page.waitForURL(/operacoes\//);
    await more();
    await page.getByRole("dialog").getByRole("link", { name: "Editar" }).click();
    await page.waitForURL(/editar/);
    await name.fill("Oficinas e cursos no Rio");
    await page.getByRole("switch", { name: /Só eventos gratuitos/ }).click();
    await action("Salvar").click();
    await see("Operação salva. A próxima rodada já usa os critérios novos.");
  });
  await step("duplicar abre a cópia, pausada, para editar", async () => {
    await go("/operacoes");
    await page.getByRole("link", { name: /Oficinas e cursos no Rio/ }).first().click();
    await page.waitForURL(/operacoes\/[a-z0-9]+$/);
    await more();
    await action("Duplicar").click();
    await page.waitForURL(/copia=1/);
    equal(/cópia/i.test(await name.inputValue()), true, "nome da cópia");
    await see("Cópia criada pausada. Ajuste o que precisar e retome em Operações quando quiser que ela rode.");
    await screen("copia");
    await go(new URL(page.url()).pathname.replace("/editar", ""));
    await see(paused);
  });
  await step("pausar, retomar e excluir", async () => {
    await go(`/operacoes/${world.operations.active}`);
    await more();
    await action("Pausar").click();
    await see(paused);
    await more();
    await action("Retomar").click();
    await gone(paused);
    await more();
    await action("Excluir").click();
    await see("Os eventos já encontrados continuam em Eventos.");
    await page.getByRole("alertdialog").getByRole("button", { name: "Excluir" }).click();
    await page.waitForURL(/excluida=eventos/);
    equal(await page.getByRole("link", { name: /Eventos de empreendedorismo em São Paulo/ }).count(), 0, "ainda na lista");
    await see(/excluída/);
  });
  await step("operação em pausa", async () => {
    await go(`/operacoes/${world.operations.paused}`);
    await see(paused);
    await screen("pausada");
  });
}
