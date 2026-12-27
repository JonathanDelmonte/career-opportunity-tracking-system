/** Termos alternativos com IA numa operação de vagas: autorizar, sugerir, escolher o que entra e o limite de termos. */
export const linked = true;

export async function run({ page, step, go, see, button, screen, equal, answered, services, prepare, db, world }) {
  const operation = `/operacoes/${world.operations.jobs}`;
  const panel = page.locator("section").filter({ has: page.getByRole("heading", { name: "Termos alternativos com IA" }) });
  const box = (name) => panel.locator(`input[value="${name}"]`);
  const chosen = () => panel.locator("input:checked").evaluateAll((boxes) => boxes.map((box) => box.value));
  const words = async () => (await db(`SELECT keywords, "excludedKeywords" AS excluded FROM "SearchOperation" WHERE id = $1`, world.operations.jobs))[0];
  const before = await words();

  await step("sem provedor e sem autorização, o painel leva a cada passo", async () => {
    await go(`${operation}/editar`);
    await see(panel.getByRole("link", { name: "Configurar" }));
    await prepare("aiKey");
    await go(`${operation}/editar`);
    await panel.getByRole("link", { name: "Autorizar" }).click();
    await page.waitForURL(/\/configuracoes\/privacidade#ia$/);
    const form = page.locator("#ia form");
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Autorizar o uso de IA" }).click();
    await see(page.locator("#ia").getByText(/^Uso de IA autorizado em/));
    await screen("autorizada");
  });
  await step("sugestões: só o que a operação ainda não busca, com o idioma e o motivo de cada termo", async () => {
    await go(`${operation}/editar`);
    await panel.getByRole("button", { name: "Sugerir termos com IA" }).click();
    await see(panel.getByRole("group", { name: "Termos para buscar" }));
    await see(panel.getByText("Alemão · Vaga de estudante na Alemanha."));
    // A IA também sugeriu dois que a operação já tem. Os que tiram vagas da lista só entram se a pessoa quiser.
    equal(await chosen(), ["Desenvolvedor Front-end Júnior", "Graduate Software Engineer", "Trainee de Tecnologia", "Desarrollador Frontend Junior", "Werkstudent Softwareentwicklung"], "termos marcados");
    equal(await box("Sênior").isChecked(), false, "exclusão marcada sozinha");
    await screen("sugestoes");
  });
  await step("nenhum marcado: o Farol pede ao menos um", async () => {
    for (const name of await chosen()) await box(name).uncheck();
    await answered(() => button("Adicionar os marcados à operação").click());
    await see("Marque pelo menos um termo.");
    equal(await words(), before, "termos da operação");
  });
  await step("só os escolhidos entram, e o formulário recomeça com eles", async () => {
    const wanted = ["Trainee de Tecnologia", "Werkstudent Softwareentwicklung", "Tech Lead"];
    for (const name of await panel.locator("input[type=checkbox]").evaluateAll((boxes) => boxes.map((b) => b.value))) await box(name).setChecked(wanted.includes(name));
    await button("Adicionar os marcados à operação").click();
    await see("3 termos adicionados à operação.");
    equal(await words(), { keywords: [...before.keywords, "Trainee de Tecnologia", "Werkstudent Softwareentwicklung"], excluded: ["Tech Lead"] }, "termos da operação");
    await see(panel.getByText("Trainee de Tecnologia (já na operação)"));
    equal(await box("Trainee de Tecnologia").isDisabled(), true, "termo repetido desligado");
    await see(panel.getByText("Tech Lead (já excluída)"));
    await see(button(/^Remover Trainee de Tecnologia/));
    await screen("adicionados");
  });
  await step("no limite de termos, o que não cabe fica de fora, com aviso", async () => {
    await db(`UPDATE "SearchOperation" SET keywords = keywords || '{t1,t2,t3,t4,t5,t6,t7,t8,t9}' WHERE id = $1`, world.operations.jobs);
    await go(`${operation}/editar`);
    await button("Adicionar os marcados à operação").click();
    await see(/^1 termo adicionado à operação\. Alguns ficaram de fora pelo limite de termos\./);
    equal((await words()).keywords.length, 15, "termos da operação");
  });
  await step("o pedido leva os critérios da operação, sem dados pessoais", async () => {
    const [call] = (await services("state")).ai.filter((c) => c.prompt);
    equal([call.prompt.includes("Desenvolvimento web"), call.prompt.includes("Estágio em Desenvolvimento")], [true, true], "objetivo e termos no pedido");
    for (const data of ["Ana Beatriz", "ana@example.com", "98888", "2001", "São Paulo"]) equal(call.prompt.includes(data), false, `“${data}” enviado à IA`);
    await go("/atividades");
    await see(/^Tarefa de IA pedida · termos/i);
  });
}
