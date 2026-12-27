import { readFileSync } from "node:fs";

/** Lembretes padrão, assinatura do calendário e agendas acompanhadas. */
export const weight = 2;

export async function run({ page, step, go, see, gone, button, screen, equal, copied }) {
  const action = (name) => button(name, { exact: true });
  const read = (url) => fetch(url).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), text: await r.text() }));
  const address = page.getByRole("textbox", { name: "Endereço de assinatura" });
  const created = async () => {
    await see("Copie agora: este endereço não aparece de novo");
    return address.inputValue();
  };
  let url;

  await step("lembretes padrão", async () => {
    await go("/eventos/calendario/configurar");
    const before = page.getByRole("group", { name: "Antes do evento" });
    await before.getByRole("button", { name: "3 dias antes" }).click();
    await page.getByLabel("Hora dos lembretes").fill("08:15");
    await page.getByRole("combobox", { name: /Fuso/ }).or(page.locator("#timeZone")).first().click();
    await screen("fuso", false);
    await page.keyboard.press("Escape");
    await action("Salvar").click();
    await see("Lembretes salvos.");
    await page.reload({ waitUntil: "networkidle" });
    equal(await page.getByLabel("Hora dos lembretes").inputValue(), "08:15", "hora");
    equal(await before.getByRole("button", { pressed: true }).allInnerTexts(), ["7 dias antes", "1 dia antes", "No dia"], "antecedências");
  });
  await step("criar o endereço de assinatura", async () => {
    await action("Criar endereço de assinatura").click();
    url = await created();
    equal(/^http:\/\/localhost:\d+\/api\/v1\/calendario\/[\w-]{20,}\.ics$/.test(url), true, "forma do endereço");
    await screen("endereco");
    const { status, type, text } = await read(url);
    equal([status, type], [200, "text/calendar; charset=utf-8"], "leitura");
    equal(text.includes("SUMMARY:Reunião do grupo de estudos"), true, "evento privado no arquivo");
    equal(/Levar cartões|Entrevista/.test(text), false, "observação ou candidatura no arquivo");
  });
  await step("copiar o endereço", async () => {
    await button(/Copiar/).first().click();
    equal(await copied(), url, "texto copiado");
  });
  await step("incluir as candidaturas sem perder o endereço da tela", async () => {
    await action("Incluir candidaturas").click();
    await see("Entrevistas e tarefas das candidaturas vão junto");
    equal(await address.inputValue(), url, "endereço na tela");
    equal(/SUMMARY:.*(Entrevista|teste)/i.test((await read(url)).text), true, "candidaturas no arquivo");
    await action("Tirar candidaturas").click();
    await see("Só os eventos salvos vão neste endereço.");
  });
  await step("ao recarregar, o endereço some e fica o final dele", async () => {
    await page.reload({ waitUntil: "networkidle" });
    equal(await address.count(), 0, "endereço na tela");
    await see("Endereço ativo, terminado em");
    await see("Última leitura");
  });
  await step("trocar o endereço derruba o antigo", async () => {
    await action("Trocar endereço").click();
    await action("Confirmar: o atual para de funcionar").click();
    const renewed = await created();
    equal([(await read(url)).status, (await read(renewed)).status], [404, 200], "antigo e novo");
    url = renewed;
  });
  await step("desativar, com a mensagem, e criar de novo", async () => {
    await action("Desativar").click();
    await action("Confirmar: desativar").click();
    await see("Endereço desativado.");
    equal((await read(url)).status, 404, "desativado");
    await action("Criar endereço de assinatura").click();
    equal((await read(await created())).status, 200, "novo endereço");
    equal(await page.getByText("Endereço desativado.").count(), 0, "mensagem antiga");
  });
  await step("baixar todos os eventos em arquivo", async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Baixar|arquivo/i }).first().click()]);
    equal(readFileSync(await download.path(), "utf8").includes("BEGIN:VEVENT"), true, "eventos no arquivo");
  });

  const field = page.getByLabel("Endereço da agenda");
  const list = page.getByRole("region", { name: "Agendas acompanhadas" });
  const agenda = (name) => list.getByRole("listitem").filter({ hasText: name });
  await step("endereço que não é agenda", async () => {
    await go("/eventos/agendas");
    await field.fill("https://example.org/");
    await action("Acompanhar").click();
    await see(page.locator("main").getByRole("alert").filter({ hasText: /./ }).first());
    await screen("agenda-erro");
    equal(await field.inputValue(), "https://example.org/", "o endereço digitado");
  });
  await step("agenda que já é acompanhada", async () => {
    await field.fill("luma.com/saopaulo");
    await action("Acompanhar").click();
    await see(/já acompanha|já está/i);
  });
  await step("acompanhar uma cidade do Luma", async () => {
    await field.fill("luma.com/rio");
    await action("Acompanhar").click();
    await see(/Acompanhando .*Rio/);
    equal(await field.inputValue(), "", "campo limpo");
    await screen("agendas");
  });
  await step("ler de novo logo em seguida é recusado, com o motivo", async () => {
    const rio = agenda("Rio de Janeiro");
    await rio.getByRole("button", { name: "Ler agora" }).click();
    await see(rio.getByRole("status").filter({ hasText: /./ }));
  });
  await step("deixar de acompanhar", async () => {
    const before = await list.getByRole("listitem").count();
    const rio = agenda("Rio de Janeiro");
    await rio.getByRole("button", { name: "Deixar de acompanhar" }).click();
    await rio.getByRole("button", { name: "Confirmar: deixar de acompanhar" }).click();
    await gone(rio);
    equal(await list.getByRole("listitem").count(), before - 1, "agendas");
  });
  await step("eventos de uma agenda", async () => {
    await agenda("Agenda da comunidade").getByRole("link", { name: /por vir/ }).click();
    await page.waitForURL(/agenda=/);
    await see("Eventos da agenda");
  });
}
