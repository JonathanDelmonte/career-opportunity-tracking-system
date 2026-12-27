/** Envios que ninguém sabe como terminaram: o Farol pergunta em vez de mandar de novo. */
export async function run({ page, step, go, see, gone, button, screen, equal, prepare, world }) {
  const { applications: app } = world;
  await prepare("unresolvedSends");

  await step("reserva vencida vira pergunta ao abrir a tela", async () => {
    await go(`/candidaturas/${app.a3}`);
    await see("A candidatura saiu?");
    await see("O navegador foi fechado durante o envio.");
    equal(await button(/^Aprovar/).count(), 0, "botões de aprovar");
    await screen("vencida");
    await go("/candidaturas");
    await screen("vencida-lista");
  });
  await step("mudar de etapa responde à dúvida", async () => {
    await go(`/candidaturas/${app.a3}`);
    await button("Sim, a candidatura saiu").click();
    await gone("A candidatura saiu?");
    await see("O que foi enviado");
    await screen("vencida-saiu");
  });
  await step("encerrada com dúvida: a pergunta fica no registro", async () => {
    await go(`/candidaturas/${app.c3}`);
    await see("O que foi enviado");
    await see("A candidatura saiu?");
    await screen("encerrada-duvida");
    await button("Sim, a candidatura saiu").click();
    await gone("A candidatura saiu?");
    await page.reload({ waitUntil: "networkidle" });
    await see("Encerrada");
    await screen("encerrada-saiu");
  });
  await step("desligar o modo automático devolve o e-mail da regra", async () => {
    await go(`/candidaturas/${app.a6}`);
    await screen("regra-fila");
    await go("/configuracoes/automacao?aba=automatico");
    await page.getByText("Modo automático", { exact: true }).last().click();
    await button("Salvar", { exact: true }).click();
    await see("Modo automático desligado.");
    await see("1 e-mail que ia sair sem confirmação voltou a esperar a sua aprovação.");
    await screen("regra-desligada");
    await go(`/candidaturas/${app.a6}`);
    await see("O envio sem confirmação foi desligado.");
    await screen("regra-devolvida");
  });
}
