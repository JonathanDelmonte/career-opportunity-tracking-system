import { day } from "../dates.ts";

/** Registrar um evento por link ou à mão, editar, excluir e andar no calendário. */
export async function run({ page, step, go, see, button, screen, equal }) {
  const action = (name) => button(name, { exact: true });
  const drawer = page.getByRole("dialog");
  const link = drawer.getByLabel("Endereço do evento");
  const typed = (n) => day(n).split("-").reverse().join("/");
  const PAGE = "https://example.org/";

  await step("link vazio e link inválido", async () => {
    await go("/eventos/calendario");
    await action("Registrar por link").click();
    await action("Registrar").click();
    await see(drawer.getByText("Cole o endereço do evento"));
    await link.fill("isto não é um link");
    await action("Registrar").click();
    await see(drawer.getByText("Endereço inválido."));
    await screen("link-erro", false);
  });
  await step("página sem dados abre o formulário no mesmo painel", async () => {
    await link.fill(PAGE);
    await action("Registrar").click();
    await see(drawer.getByText("Completar o evento"));
    equal(await drawer.getByLabel("Página oficial").inputValue(), PAGE, "link preenchido");
    await screen("completar", false);
    await action("Salvar evento").click();
    await see(drawer.getByRole("alert").filter({ hasText: /./ }).first());
    await drawer.getByLabel("Nome").fill("Encontro registrado por link");
    await drawer.getByRole("textbox", { name: /^Data/ }).first().fill(typed(9));
    await drawer.getByLabel("Começa às").fill("19:30");
    await drawer.getByLabel("Cidade").fill("Juiz de Fora, MG");
    await action("Salvar evento").click();
    await page.waitForURL(/registrado=1/);
    await see("Evento registrado e salvo no calendário");
    await see(page.getByRole("heading", { level: 1, name: "Encontro registrado por link" }));
    await see("Só este perfil vê.");
    await screen("registrado");
  });
  await step("editar o evento registrado", async () => {
    await page.getByRole("link", { name: "Editar" }).click();
    await page.waitForURL(/editar/);
    await page.getByLabel("Local", { exact: true }).fill("Teatro Exemplo");
    await page.getByRole("radiogroup", { name: "Situação" }).getByRole("radio", { name: /Adiado/ }).click();
    await action("Salvar").click();
    await see("Evento salvo.");
    await page.getByRole("link", { name: "Voltar ao evento" }).click();
    await see("O evento foi adiado");
    await see("Teatro Exemplo");
  });
  await step("excluir com confirmação", async () => {
    await action("Excluir").click();
    await action("Confirmar: excluir evento").click();
    await page.waitForURL(/excluido=1/);
    await see("Evento excluído.");
  });
  await step("cadastrar a partir de um dia do calendário", async () => {
    await go(`/eventos/calendario?ver=dia&data=${day(14)}`);
    await see("Nada marcado neste dia");
    await page.getByRole("link", { name: "Cadastrar" }).click();
    await page.waitForURL(/novo\?data=/);
    equal(await page.getByRole("textbox", { name: /^Data/ }).first().inputValue(), typed(14), "data preenchida");
    await action("Cadastrar evento").click();
    await see(page.locator("main").getByRole("alert").filter({ hasText: /./ }).first());
    await page.getByLabel("Nome").fill("Palestra na escola");
    await page.getByLabel("Começa às").fill("08:00");
    await page.getByLabel("Termina às").fill("07:00");
    await action("Cadastrar evento").click();
    await see("O fim vem antes do início. Se termina em outro dia, informe o último dia");
    await screen("novo-erro");
    equal(await page.getByLabel("Nome").inputValue(), "Palestra na escola", "o que foi digitado");
    await page.getByLabel("Termina às").fill("10:00");
    await page.getByRole("group", { name: "Modalidade" }).getByRole("button", { name: "Presencial" }).click();
    await page.getByRole("group", { name: "Assuntos" }).getByRole("button", { name: "Educação" }).click();
    await action("Cadastrar evento").click();
    await page.waitForURL(/registrado=1/);
    await see(page.getByRole("heading", { level: 1, name: "Palestra na escola" }));
  });
  await step("o evento novo aparece no dia, na semana e no mês", async () => {
    for (const view of ["dia", "semana", "mes"]) {
      await go(`/eventos/calendario?ver=${view}&data=${day(14)}`);
      await see(page.getByRole("link", { name: /Palestra na escola/ }).filter({ visible: true }).first());
    }
  });
  await step("setas, hoje e visões", async () => {
    const title = () => page.getByRole("heading", { level: 2 }).first().innerText();
    const view = (name) => page.getByRole("navigation", { name: "Visão" }).getByRole("link", { name }).click();
    const today = page.getByRole("link", { name: "Hoje", exact: true });
    await go("/eventos/calendario");
    const current = await title();
    await page.getByRole("link", { name: "Próximo", exact: true }).click();
    await page.waitForURL(/data=/);
    await see(today);
    equal((await title()) === current, false, "o mês continua o mesmo");
    await today.click();
    await page.waitForFunction((t) => document.querySelector("h2")?.innerText === t, current);
    await view("Semana");
    await page.waitForURL(/ver=semana/);
    await view("Dia");
    await page.waitForURL(/ver=dia/);
    await see("Reunião do grupo de estudos");
  });
  await step("clicar num dia do mês abre o dia", async () => {
    await go("/eventos/calendario");
    await page.getByRole("link", { name: /\d compromissos?/ }).first().click();
    await page.waitForURL(/ver=dia&data=/);
  });
}
