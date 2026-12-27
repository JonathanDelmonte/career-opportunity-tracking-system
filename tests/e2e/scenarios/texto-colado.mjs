/** O texto completo da vaga colado pela pessoa: vaga por link, erros, dados pessoais fora, candidatura, correção e volta ao original. */
export const linked = true;

const JOB_URL = "https://www.linkedin.com/jobs/view/3999000113/";
const AD = `Estágio em Dados
Procuramos estudante de computação para apoiar a equipe de dados. Kubernetes é um diferencial.
Requisitos: Python e SQL. Exige inglês fluente.
Envie o currículo para vagas@empresa.example até sexta-feira.`;

export async function run({ page, step, go, see, gone, button, screen, equal, answered, mobile, db }) {
  const action = (name) => button(name, { exact: true });
  const panel = page.getByRole("dialog");
  const field = panel.getByLabel("Texto da vaga");
  const detail = (name) => page.locator("dt", { hasText: name }).locator("xpath=following-sibling::dd[1]").first().innerText();
  const asked = "Esta vaga chegou sem a descrição";
  let job;

  await step("link do LinkedIn: a vaga entra sem descrição, e a página pede o texto", async () => {
    await go("/oportunidades");
    await action("Registrar por link").first().click();
    for (const [id, value] of Object.entries({ url: JOB_URL, title: "Estágio em Dados", company: "Empresa Exemplo", location: "Recife, PE (híbrido)" })) await page.fill(`#${id}`, value);
    await action("Registrar").click();
    await page.waitForURL(/\/oportunidades\/[a-z0-9]+\?registrada=sem-dados/);
    job = new URL(page.url()).pathname;
    await see(asked);
    equal([await detail("Local"), await detail("Modalidade")], ["Recife, PE (híbrido)", "Híbrido"], "local e modalidade");
    equal(await action("Colar o texto da vaga").count(), 1, "botões para colar");
    await screen("sem-texto");
  });
  await step("texto vazio ou curto: o erro aparece no painel, uma vez, e nada se perde", async () => {
    const error = panel.getByText("Cole o texto da vaga, com pelo menos uma frase.");
    await action("Colar o texto da vaga").click();
    await see(field);
    await action("Guardar o texto").click();
    await see(error.first());
    equal(await error.count(), 1, "avisos do erro");
    await field.fill("Estágio");
    await answered(() => action("Guardar o texto").click());
    await see(error.first());
    equal(await field.inputValue(), "Estágio", "texto mantido");
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 640 });
      equal(await panel.evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth), 0, "sobra do painel a 320");
      await screen("painel-320", false);
      await page.setViewportSize({ width: 390, height: 844 });
    }
  });
  await step("texto completo: a página usa o texto, e os dados da pessoa ficam de fora", async () => {
    await field.fill(`Ana Beatriz Teste\nana@example.com\n${AD}`);
    await action("Guardar o texto").click();
    await gone(panel);
    for (const text of ["Texto guardado.", "Texto que você colou em", "Kubernetes é um diferencial."]) await see(text);
    equal(await page.getByText(asked).count(), 0, "pedido do texto");
    const shown = await page.locator("main").innerText();
    equal(["[nome]", "[e-mail]", "vagas@empresa.example", "ana@example.com"].map((text) => shown.includes(text)), [true, true, true, false], "o que aparece no texto");
    await see(page.locator("main li", { hasText: /inglês/i }).first());
    await screen("com-texto");
  });
  await step("candidatura: o endereço do anúncio vira o caminho por e-mail", async () => {
    await button(/Candidatar|Preparar candidatura/).first().click();
    await page.waitForURL(/\/candidaturas\/[a-z0-9]+/);
    equal(await db(`SELECT channel FROM "Application" WHERE "jobUrl" = $1`, JOB_URL), [{ channel: "EMAIL" }], "canal");
    equal(await page.locator("input[name=to]").first().inputValue(), "vagas@empresa.example", "para");
    await screen("candidatura");
    // De volta ao site, o endereço do anúncio continua a um clique.
    await action("A candidatura é pelo site").click();
    await action("O anúncio pede currículo por e-mail").click();
    equal(await page.locator("#switch-to").inputValue(), "vagas@empresa.example", "endereço sugerido");
  });
  await step("corrigir: o painel abre com o texto, e fechar com mudança pergunta antes", async () => {
    await go(job);
    await action("Corrigir o texto").click();
    equal((await field.inputValue()).includes("Kubernetes"), true, "texto no painel");
    await field.press("Control+End");
    await field.pressSequentially(" Bolsa e vale-transporte.");
    await page.keyboard.press("Escape");
    await panel.getByRole("button", { name: /Continuar|Voltar a editar/ }).first().click();
    await action("Guardar o texto").click();
    await gone(panel);
    await see("Bolsa e vale-transporte.");
  });
  await step("voltar ao original: pede confirmação, apaga o texto e a página volta a pedi-lo", async () => {
    await action("Corrigir o texto").click();
    await action("Voltar ao original").click();
    await screen("apagar", false);
    await action("Apagar o texto").click();
    await gone(panel);
    await see("Texto apagado. A vaga voltou ao que a fonte mandou.");
    await see(asked);
    equal((await page.locator("main").innerText()).includes("Kubernetes"), false, "texto na página");
    await go("/atividades");
    await see("Texto colado da vaga apagado");
    await see("Texto completo da vaga colado");
  });
  await step("vaga encerrada não pede o texto", async () => {
    await db(`UPDATE "Opportunity" SET "closedAt" = now() WHERE url = $1`, JOB_URL);
    await go(job);
    await see("A vaga saiu da fonte");
    equal([await page.getByText(asked).count(), await action("Colar o texto da vaga").count()], [0, 1], "pedido e botão da descrição");
  });
  await step("a política e a análise automática explicam o texto colado", async () => {
    await go("/privacidade");
    await see("o texto de vagas colado pelo titular");
    await go("/configuracoes/provedores-ia");
    await see("esperam você colar o texto");
  });
}
