/** Aprovar candidaturas em lote, conferir e trocar o e-mail, mudar etapas pelo menu e arrastando. */
export const sizes = ["desktop"];

export async function run({ page, step, go, see, gone, button, screen, equal, world }) {
  const column = (name) => page.locator(`[data-column="${name}"]`);
  const card = (name, title) => column(name).locator("li").filter({ hasText: title });

  await step("pausar envios", async () => {
    await go("/configuracoes/automacao");
    await button("Pausar envios").click();
    await see("Retomar envios");
    await screen("limites-pausa");
  });
  await step("o quadro mostra a pausa", async () => {
    await go("/candidaturas");
    await see("Retomar envios");
    await screen("quadro-pausa");
  });
  await step("lista de aprovação", async () => {
    await button("Aprovar 2").click();
    await see("Em preparação, sem nada faltando");
    equal(await page.locator('input[name="id"]:checked').count(), 2, "marcadas");
    await screen("aprovar", false);
    await page.getByLabel("Aprovar Auxiliar Administrativo com TI").check();
    await button("Aprovar 3 candidaturas").click();
    await see("3 candidaturas aprovadas");
    await screen("aprovar-depois", false);
    await button("Fechar").last().click();
    await see("E-mail na fila");
    equal(await page.getByText("Na fila da extensão").count(), 3, "na fila da extensão");
  });
  await step("e-mail aprovado: texto fixo e desfazer", async () => {
    await go(`/candidaturas/${world.applications.a6}`);
    await see("Aprovada: o e-mail está na fila");
    equal(await page.locator("#email-subject").count(), 0, "editor");
    await screen("email-fila");
    await button("Desfazer aprovação").click();
    await see(page.locator("#email-subject"));
  });
  await step("Enter não aprova; aprovar salva o que está na tela", async () => {
    equal(await button("Salvar e-mail").count(), 0, "salvar antes de mexer");
    await page.fill("#email-subject", "Auxiliar TI: assunto novo");
    await page.press("#email-subject", "Enter");
    await see(button("Salvar e-mail"));
    await screen("email-editado");
    await button("Aprovar e enviar").click();
    await see("Aprovada: o e-mail está na fila");
    await see("Auxiliar TI: assunto novo");
    await see("E-mail da candidatura editado.");
  });
  await step("salvar e refazer a partir da carta", async () => {
    await button("Desfazer aprovação").click();
    await page.fill("#email-body", "Texto só salvo.\n");
    await button("Salvar e-mail").click();
    await see("E-mail salvo.");
    await gone(button("Salvar e-mail"));
    await button("Refazer a partir da carta").click();
    await page.waitForFunction(() => document.querySelector("#email-subject")?.value.startsWith("Auxiliar TI — "));
    equal(await button("Refazer a partir da carta").count(), 0, "refazer some");
  });
  await step("e-mail inválido mostra o erro no campo", async () => {
    await page.fill("#email-to", "sem arroba");
    await button("Aprovar e enviar").click();
    await see("Confira o endereço de e-mail");
    equal(await page.inputValue("#email-to"), "sem arroba", "o digitado fica");
  });
  await step("trocar o caminho: site e e-mail", async () => {
    await button("A candidatura é pelo site").click();
    await button("O anúncio pede currículo por e-mail").click();
    await page.fill("#switch-to", "nada");
    await button("Usar e-mail").click();
    await see("Confira o endereço de e-mail");
    await page.fill("#switch-to", "rh@clinicaexemplo.test");
    await button("Usar e-mail").click();
    await page.waitForFunction(() => document.querySelector("#email-to")?.value === "rh@clinicaexemplo.test");
  });
  await step("mudar etapa pelo menu pede a data", async () => {
    await go("/candidaturas");
    await button("Opções de Desenvolvedor(a) React Pleno").click();
    await page.getByRole("menuitem", { name: "Enviada" }).or(page.getByText("Enviada", { exact: true })).last().click();
    await see("Quando você se candidatou?");
    await screen("etapa-data", false);
    await button("Registrar envio").click();
    await see(card("sent", "Desenvolvedor(a) React Pleno"));
  });
  await step("arrastar entre colunas", async () => {
    // O cartão de cima cresce quando o servidor responde: espera a tela parar antes de mirar.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(900);
    await card("sent", "QA Júnior").dragTo(column("interview"), { targetPosition: { x: 80, y: 60 } });
    await see(card("interview", "QA Júnior"));
    await page.waitForTimeout(1500);
    await card("interview", "QA Júnior").dragTo(column("result"), { targetPosition: { x: 80, y: 60 } });
    await see("Como terminou?");
    await screen("resultado", false);
    await page.getByText("Reprovada", { exact: true }).last().click();
    await button("Salvar", { exact: true }).click();
    await see(card("result", "QA Júnior"));
  });
  await step("retomar envios", async () => {
    await button("Retomar envios").click();
    await gone(button("Retomar envios"));
  });
}
