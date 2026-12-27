/** Envio pelo Gmail da pessoa: desligar, gerar o script e recusar endereços que não são do Google. */
export async function run({ page, step, go, see, button, screen, equal }) {
  await step("conectado e desligar", async () => {
    await go("/configuracoes/integracoes/gmail");
    await see("Conectado");
    await screen("gmail-conectado");
    await button("Desligar").click();
    await button("Confirmar: cancela os e-mails na fila").click();
    await see(button("Gerar o script"));
    await screen("gmail-desligado");
  });
  await step("gerar o script pede a autorização", async () => {
    await button("Gerar o script").click();
    await see("Para continuar, marque a autorização de envio.");
    await page.getByLabel(/Autorizo o envio de candidaturas/).check();
    await button("Gerar o script").click();
    await see("Script pronto");
    await screen("gmail-script");
  });
  await step("endereço errado é recusado sem chamar ninguém", async () => {
    for (const url of ["", "https://example.com/exec", "https://script.google.com.golpe.test/macros/s/abc/exec"]) {
      await page.fill("#script-url", url);
      await button("Conectar", { exact: true }).click();
      await see(page.locator('[role="status"]').filter({ hasText: "endereço" }));
      equal(await page.getByText("Script pronto").count(), 1, "script na tela");
      // A mensagem some ao digitar de novo: a próxima volta confere a dela.
      await page.fill("#script-url", "x");
    }
    await screen("gmail-endereco");
  });
  await step("pendente depois de recarregar", async () => {
    await page.reload({ waitUntil: "networkidle" });
    await see("Falta colar o endereço do script");
    await screen("gmail-pendente");
  });
}
