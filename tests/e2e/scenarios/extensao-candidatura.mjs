import { fillWith, openExtension, PAGES } from "../support/extension.mjs";

/** O fluxo completo no site de uma empresa: começar, preencher, responder pelo painel, enviar e registrar. */
export const sizes = ["desktop"];
export const weight = 3;

export async function run(tools) {
  const { step, equal, expected, prepare } = tools;
  await prepare("extension");
  const extension = await openExtension(tools);
  const job = await extension.open(PAGES.own);
  const panel = await extension.panelFor(job);
  await extension.connect(panel);
  const read = () =>
    job.evaluate(() => Object.fromEntries([...new FormData(document.querySelector("#inscricao"))].map(([k, v]) => [k, v instanceof File ? `${v.name}:${v.size}` : v])));

  const filled = await step("preenche com o que o perfil sabe", async () => {
    await fillWith(panel);
    await panel.getByText("Falta você").first().waitFor();
    const { cv, cidade, linkedin, ...rest } = await read();
    equal(rest, { nome: "Ana Beatriz Teste", email: "ana@example.com", celular: "(11) 98888-0000", ingles: "2", projeto: "", website2: "" }, "formulário");
    equal(cidade.startsWith("São Paulo"), true, `cidade ${cidade}`);
    equal(linkedin.includes("linkedin.com/in/ana-teste-farol"), true, `LinkedIn ${linkedin}`);
    equal(/\.pdf:\d{4,}/.test(cv), true, `currículo ${cv}`);
  });
  if (!filled) return;
  await step("a resposta dada no painel vai para a página", async () => {
    const group = panel.locator("details", { hasText: "Falta você" });
    await group.locator("select").selectOption("Sim");
    await group.getByRole("button", { name: "Usar esta resposta" }).click();
    await job.waitForFunction(() => document.querySelector('[name="inicio"][value="s"]').checked);
  });
  await step("preencher de novo preserva o que a pessoa escreveu", async () => {
    await job.fill("#projeto", "Um projeto que escrevi à mão.");
    await panel.waitForTimeout(2500);
    await panel.getByRole("button", { name: "Preencher de novo" }).click();
    await panel.waitForTimeout(2500);
    const { projeto, inicio } = await read();
    equal([projeto, inicio], ["Um projeto que escrevi à mão.", "s"], "o que a pessoa escreveu");
  });
  await step("textos para copiar: sem resposta, avisa uma vez e espera a pessoa pedir de novo", async () => {
    expected(/ERR_FAILED/);
    let asked = 0;
    await panel.route("**/extensao/textos", (route) => ((asked += 1), route.abort()));
    await panel.getByText("Textos para copiar").click();
    await panel.getByText("Sem resposta do Farol").waitFor();
    await panel.waitForTimeout(2_500);
    equal(asked, 1, "pedidos ao Farol");
    await panel.unroute("**/extensao/textos");
    await panel.getByRole("button", { name: "Tentar de novo" }).click();
    await panel.getByRole("button", { name: "Copiar" }).first().click();
    await panel.getByRole("button", { name: "Copiado" }).waitFor();
    await panel.getByRole("button", { name: "Copiado" }).waitFor({ state: "hidden" });
    await panel.getByText("Textos para copiar").click();
  });
  await step("o envio pela página fica registrado no Farol", async () => {
    await job.bringToFront();
    await job.click('button[type="submit"]');
    await job.waitForURL("**/obrigado");
    await panel.getByText(/Envio registrado/).waitFor();
    const { application } = await extension.ask("pagina", { url: PAGES.own });
    equal([application?.open, Boolean(application?.sentAt)], [false, true], "candidatura");
  });
}
