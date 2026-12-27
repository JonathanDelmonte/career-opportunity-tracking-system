import { fillWith, openExtension, PAGES } from "../support/extension.mjs";

/** Formulários difíceis: três sistemas conhecidos, em etapas, com CAPTCHA, dentro de componente e de quadro. */
export const sizes = ["desktop"];
export const weight = 5;

export async function run(tools) {
  const { step, equal, prepare } = tools;
  await prepare("extension");
  const extension = await openExtension(tools);
  let connected = false;
  const open = async (url, title) => {
    const job = await extension.open(url);
    const panel = await extension.panelFor(job);
    if (!connected) await extension.connect(panel);
    connected = true;
    if (title) {
      await panel.fill('input[name="cargo"]', title);
      await panel.waitForTimeout(900);
      equal(await panel.inputValue('input[name="cargo"]'), title, "o digitado depois de o painel se redesenhar");
    }
    await fillWith(panel);
    return { job, panel };
  };
  const value = (page, selector) => page.evaluate((s) => document.querySelector(s)?.value ?? null, selector);
  /** O que ficou escolhido nas listas de mentira dos exemplos. */
  const choice = (page, id) => page.evaluate((i) => document.querySelector(`[data-id="${i}"]`).escolha(), id);
  const digits = (text) => text.replace(/\D/g, "").slice(-11);
  const registered = (panel) => panel.getByText(/Envio registrado/).waitFor();

  await step("Greenhouse", async () => {
    const { job, panel } = await open(PAGES.greenhouse);
    equal([await value(job, "#first_name"), await value(job, "#last_name")], ["Ana", "Beatriz Teste"], "nome dividido");
    equal((await choice(job, "country"))[0], "Brazil +55", "código do país");
    equal(digits(await value(job, "#phone")), "11988880000", "telefone");
    equal((await choice(job, "candidate-location"))[0], "São Paulo, São Paulo, Brazil", "cidade certa entre as parecidas");
    equal((await choice(job, "question_2"))[0], "Yes", "autorização para trabalhar no Brasil");
    equal(await choice(job, "130"), [], "gênero, que nunca é preenchido");
    equal(await job.isChecked('[name="question_5[]"]'), false, "aceite, que é da pessoa");
    await panel.getByText(/CAPTCHA/).first().waitFor();
  });
  await step("Lever", async () => {
    const { job } = await open(PAGES.lever);
    equal(await value(job, '[name="name"]'), "Ana Beatriz Teste", "nome que o site copiou errado do PDF");
    equal(await value(job, "#location-input"), "São Paulo, São Paulo, Brazil", "cidade escolhida nas sugestões");
    equal(await value(job, '[name="org"]'), "Empresa Exemplo Ltda", "empresa atual, do perfil");
    equal(await value(job, '[name="eeo[gender]"]'), "", "gênero");
  });
  await step("Ashby, com a confirmação no mesmo endereço", async () => {
    const { job, panel } = await open(PAGES.ashby);
    equal((await job.locator("#cv").innerText()).includes(".pdf"), true, "currículo no campo certo");
    equal(await job.evaluate(() => document.querySelector(".ashby-application-form-autofill-uploader input").files.length), 0, "arquivos no preenchimento automático do site");
    equal(await value(job, '[role="combobox"]'), "São Paulo, São Paulo, Brazil", "cidade no campo sem nome");
    await job.bringToFront();
    await job.getByRole("button", { name: "No", exact: true }).click();
    await job.getByRole("button", { name: "Submit Application" }).click();
    await registered(panel);
  });
  await step("com CAPTCHA e dados sensíveis", async () => {
    const { job, panel } = await open(PAGES.captcha);
    equal([await value(job, "#raca"), await value(job, "#pcd"), await job.isChecked('[name="termos"]')], ["", "", false], "sensíveis e aceite");
    await panel.getByText(/CAPTCHA/).first().waitFor();
    // Clique sem completar: o navegador recusa, e o painel diz o que falta.
    await job.bringToFront();
    await job.click('button[type="submit"]');
    await panel.getByText("O site pediu para corrigir").waitFor();
    equal(await panel.getByText("Envio registrado").count(), 0, "envio recusado pelo formulário e registrado");
  });
  await step("em etapas", async () => {
    const { job, panel } = await open(PAGES.steps);
    equal([await value(job, "#nome"), digits(await value(job, "#fone"))], ["Ana Beatriz Teste", "11988880000"], "primeira etapa");
    await job.bringToFront();
    await job.click("#avancar");
    await job.waitForFunction(() => document.querySelector("#git")?.value);
    equal((await value(job, "#git")).includes("github.com/ana-teste-farol"), true, "segunda etapa, preenchida sozinha");
    await job.selectOption("#turno", "Noite");
    await job.click('button[type="submit"]');
    await registered(panel);
  });
  await step("dentro de um componente, numa vaga que o Farol não conhecia", async () => {
    const { job, panel } = await open(PAGES.component, "Vaga em componente");
    const inside = (selector) => job.evaluate((s) => document.querySelector("vaga-formulario").shadowRoot.querySelector(s)?.value ?? null, selector);
    equal([await inside('[name="nome"]'), await inside('[name="email"]')], ["Ana Beatriz Teste", "ana@example.com"], "campos do componente");
    await job.bringToFront();
    await job.getByRole("button", { name: "Quero me candidatar" }).click();
    await registered(panel);
  });
  await step("de outro sistema, embutido no site da empresa", async () => {
    const { job } = await open(PAGES.embedded, "Vaga embutida");
    const frame = job.frames().find((f) => f.url().includes("quadro.exemplo.test"));
    equal(await value(frame, "#first_name"), "Ana", "nome no quadro");
    equal((await frame.evaluate(() => document.getElementById("resume").files[0]?.name))?.endsWith(".pdf"), true, "currículo no quadro");
    equal((await choice(frame, "candidate-location"))[0], "São Paulo, São Paulo, Brazil", "cidade no quadro");
    equal(await value(job, '[name="newsletter"]'), "", "campo de novidades do site");
  });
}
