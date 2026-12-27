/** Perguntas do formulário de uma vaga: responder, conferir, editar e o que isso faz com a aprovação. */
export async function run({ page, step, go, see, gone, button, screen, world }) {
  const group = (title) => page.locator("details").filter({ has: page.locator("summary", { hasText: title }) }).first();
  const total = (title, n) => page.locator("summary").filter({ hasText: new RegExp(`${title}\\s*${n}`) });
  const question = (text) => page.locator("li").filter({ hasText: text });

  await step("resposta por opção", async () => {
    await go(`/candidaturas/${world.applications.a1}`);
    await page.getByText("Site da empresa", { exact: true }).click();
    await button("Salvar resposta").first().click();
    await see(total("Faltam as suas respostas", 1));
  });
  await step("número com valor inválido e válido", async () => {
    const field = page.getByLabel("Qual a sua pretensão salarial?");
    await field.fill("três mil");
    await button("Salvar resposta").first().click();
    await see("Escreva só o número.");
    await field.fill("3500");
    await button("Salvar resposta").first().click();
    await gone(group("Faltam as suas respostas"));
  });
  await step("conferir uma e editar outra", async () => {
    await question("Nível de inglês").getByRole("button", { name: "Está certo" }).click();
    await see(total("Para conferir", 1));
    await button("Editar").first().click();
    await page.getByLabel("Por que você quer trabalhar no Studio Fictício?").fill("Porque o time cuida de acessibilidade.");
    await screen("resposta-editar");
    await button("Salvar resposta").click();
    await gone(group("Para conferir"));
    await see(total("Prontas", 7));
  });
  await step("aprovar para a fila", async () => {
    await button("Aprovar para a fila").click();
    await see("Aprovada: está na fila da extensão");
    await screen("fila");
  });
  await step("mudar a resposta tira da fila", async () => {
    await question("Quantos anos de experiência com React?").getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Quantos anos de experiência com React?").fill("3");
    await button("Salvar resposta").click();
    await gone("Aprovada: está na fila da extensão");
    await see("A candidatura saiu da fila e espera a sua aprovação.");
  });
  await step("trocar a carta", async () => {
    await page.getByLabel("Carta da candidatura").selectOption("");
    await see("Documentos: currículo “Currículo principal”, sem carta.");
  });
  await step("as respostas ficam no banco", async () => {
    await go("/respostas");
    await see("Como você conheceu esta vaga?");
    await see("Por que você quer trabalhar");
    await screen("banco");
  });
}
