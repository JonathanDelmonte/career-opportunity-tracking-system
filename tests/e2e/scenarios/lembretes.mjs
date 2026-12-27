import { agendaDate, at, day } from "../dates.ts";

/** Agenda e observações de uma candidatura, envio incerto, empresa bloqueada e exclusão. */
export async function run({ page, step, go, see, gone, button, screen, equal, world }) {
  const { applications: app } = world;
  const save = () => page.getByRole("dialog").getByRole("button", { name: "Salvar", exact: true }).click();
  const when = `${day(14)}T10:30`;

  await step("novo lembrete, com erro e depois certo", async () => {
    await go(`/candidaturas/${app.b1}`);
    await button("Adicionar").click();
    await page.getByText("Tarefa", { exact: true }).click();
    await screen("lembrete", false);
    await save();
    await see("Revise os campos");
    await screen("lembrete-erro", false);
    await page.fill("#reminder-title", "Estudar a empresa");
    await page.fill("#reminder-when", when);
    await page.selectOption("#reminder-lead", "60");
    await save();
    await gone(page.locator("#reminder-title"));
    await see(`${agendaDate(at(14, "10:30"))} às 10:30`);
  });
  await step("editar, concluir e excluir", async () => {
    await button("Opções de Estudar a empresa").click();
    await screen("lembrete-menu", false);
    await page.getByText("Editar", { exact: true }).last().click();
    equal(await page.inputValue("#reminder-when"), when, "hora local");
    await page.fill("#reminder-title", "Estudar bem a empresa");
    await save();
    await see("Estudar bem a empresa");
    await button("Concluir Estudar bem a empresa").click();
    await see(button("Reabrir Estudar bem a empresa"));
    await button("Opções de Estudar bem a empresa").click();
    await page.getByText("Excluir", { exact: true }).last().click();
    await see("Excluir “Estudar bem a empresa”?");
    await screen("lembrete-excluir", false);
    await button("Excluir", { exact: true }).last().click();
    await gone(button("Reabrir Estudar bem a empresa"));
  });
  await step("observações", async () => {
    const notes = page.locator('textarea[name="notes"]');
    await notes.fill("Falar com a pessoa do RH na sexta.");
    await page.locator("form").filter({ has: notes }).getByRole("button", { name: "Salvar" }).click();
    await see("Observações salvas");
    await page.reload({ waitUntil: "networkidle" });
    equal(await notes.inputValue(), "Falar com a pessoa do RH na sexta.", "observações");
  });
  await step("envio incerto: não saiu", async () => {
    await go(`/candidaturas/${app.c3}`);
    await see("A candidatura saiu?");
    await screen("incerto");
    await button("Não saiu").click();
    await gone("A candidatura saiu?");
    await screen("incerto-depois");
  });
  await step("bloquear a empresa", async () => {
    await go(`/candidaturas/${app.a4}`);
    await button("Bloquear a empresa no modo automático").click();
    await button("Bloquear Banco de Teste").click();
    await see("O modo automático não prepara candidaturas para esta empresa.");
  });
  await step("excluir a candidatura", async () => {
    await go(`/candidaturas/${app.b9}`);
    await button("Excluir candidatura").click();
    await button("Excluir tudo desta candidatura").click();
    await page.waitForURL((u) => u.pathname === "/candidaturas");
    await see("Candidaturas");
    equal(await page.getByText("Analista de Produto Júnior").count(), 0, "ainda no quadro");
  });
  await step("Gupy, LinkedIn e fila", async () => {
    for (const key of ["a2", "a4", "a5"]) {
      await go(`/candidaturas/${app[key]}`);
      await screen(`vaga-${key}`);
    }
  });
}
