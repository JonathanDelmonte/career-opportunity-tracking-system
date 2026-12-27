import { readFileSync } from "node:fs";
import { day } from "../dates.ts";

/** A página de um evento: situação, observações, lembretes, outros calendários, presença e cancelamento. */
export async function run({ page, step, go, see, button, screen, equal, expected, world }) {
  const { events } = world;
  const action = (name) => button(name, { exact: true });
  const open = (key) => go(`/eventos/${events[key]}`);
  const reminder = page.getByLabel("Data e hora do lembrete 1");

  await step("salvar, interesse, inscrição e tirar", async () => {
    await open("night");
    await action("Salvar").click();
    await see("Evento salvo no calendário.");
    await action("Confirmar interesse").click();
    await see("Interesse confirmado.");
    await see(action("Só salvar"));
    await action("Marcar como inscrito").click();
    await see("Marcado como inscrição feita.");
    equal(await action("Registrar presença").count(), 0, "presença antes de começar");
    await screen("inscrito");
    await action("Tirar dos salvos").click();
    await see("Evento removido dos salvos.");
    await see("Quer acompanhar?");
  });
  await step("observações", async () => {
    const notes = "Levar portfólio.\nPerguntar sobre estacionamento.";
    await open("women");
    await page.getByLabel("Suas observações").fill(notes);
    await action("Salvar observações").click();
    await see("Observações salvas.");
    await page.reload({ waitUntil: "networkidle" });
    equal(await page.getByLabel("Suas observações").inputValue(), notes, "texto");
  });
  await step("lembretes só deste evento, com a mensagem à vista", async () => {
    const when = `${day(5)}T18:15`;
    await page.locator("summary", { hasText: "Lembretes deste evento" }).click();
    await page.getByRole("group", { name: "Antes do evento" }).getByRole("button", { name: "7 dias antes" }).click();
    await page.getByRole("group", { name: "No próprio dia" }).getByRole("button").first().click();
    await action("Marcar data e hora").click();
    await reminder.fill(when);
    await action("Salvar lembretes").click();
    await see("Lembretes deste evento salvos.");
    await see("Escolhidos só para este evento");
    await page.waitForTimeout(1500);
    await see("Lembretes deste evento salvos.");
    equal(await reminder.inputValue(), when, "data marcada");
    await screen("lembretes");
  });
  await step("data que já passou é recusada, e o que foi escolhido continua", async () => {
    const past = `${day(-300)}T10:00`;
    await reminder.fill(past);
    await action("Salvar lembretes").click();
    await see("O lembrete precisa ser numa data que ainda não passou.");
    equal(await reminder.inputValue(), past, "valor digitado");
  });
  await step("voltar aos lembretes padrão", async () => {
    await action("Voltar aos lembretes padrão do perfil").click();
    await see("Este evento voltou aos lembretes padrão do perfil.");
    await see("Usando os lembretes padrão do perfil");
    equal(await reminder.count(), 0, "datas marcadas");
    equal(await page.getByRole("group", { name: "Antes do evento" }).getByRole("button", { pressed: true }).count(), 4, "7, 3 e 1 dias antes e no dia");
  });
  await step("não tenho interesse", async () => {
    await open("data");
    await action("Não tenho interesse").click();
    await action("Mostrar de novo").click();
    await see(action("Não tenho interesse"));
  });
  await step("presença depois do evento", async () => {
    await open("past");
    await action("Registrar presença").click();
    await see("Presença registrada.");
    await see(action("Participei"));
  });
  await step("arquivo .ics e links de outros calendários", async () => {
    await open("cafe");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Arquivo .ics" }).click()]);
    const text = readFileSync(await download.path(), "utf8");
    const parts = ["BEGIN:VCALENDAR", "SUMMARY:Café com Startups: pitch aberto e networking", "BEGIN:VALARM", "END:VCALENDAR"];
    equal(parts.filter((part) => !text.includes(part)), [], "faltam no arquivo");
    equal(text.includes("Levar cartões"), false, "observações no arquivo");
    const google = new URL(await page.getByRole("link", { name: "Google Agenda" }).getAttribute("href"));
    equal([google.hostname.endsWith("google.com"), google.searchParams.get("action")], [true, "TEMPLATE"], "link do Google Agenda");
  });
  await step("evento cancelado: aviso e lembretes parados", async () => {
    await open("meetup");
    await see("O evento foi cancelado");
    await see("Os lembretes estão parados porque o evento foi cancelado.");
    await screen("cancelado");
  });
  await step("evento que não existe", async () => {
    expected(/404/);
    equal((await go("/eventos/naoexiste123")).status(), 404, "resposta");
    await see(page.getByRole("heading", { level: 1 }));
    await screen("nao-existe");
  });
}
