import { openExtension, PAGES } from "../support/extension.mjs";

/** A fila: três candidaturas aprovadas, e a extensão só envia sozinha a que não depende da pessoa. */
export const sizes = ["desktop"];
export const weight = 4;

export async function run(tools) {
  const { step, equal, prepare } = tools;
  await prepare("extension");
  await prepare("approve", { keys: ["e3", "e1", "e4"] });
  const extension = await openExtension(tools);
  const { posts } = extension;
  const panel = await extension.panelTab();
  await extension.connect(panel);
  const next = () => extension.context.waitForEvent("page");
  const yourTurn = () => panel.getByText(/Sua vez/).waitFor({ timeout: 45_000 });
  let job;

  const started = await step("a vaga sem pendências entra na contagem regressiva", async () => {
    await panel.getByRole("tab", { name: /Fila/ }).click();
    await panel.getByText("3 candidaturas aprovadas").waitFor();
    [job] = await Promise.all([next(), panel.getByRole("button", { name: "Começar a fila" }).click()]);
    await panel.getByText(/Enviando em \d s/).waitFor({ timeout: 45_000 });
    equal(job.url(), PAGES.direct, "vaga aberta");
  });
  if (!started) return;
  await step("a extensão envia, e a próxima espera a pessoa", async () => {
    const second = next();
    await job.waitForURL("**/obrigado");
    job = await second;
    await yourTurn();
    equal([job.url(), posts.length], [PAGES.own, 1], "vaga aberta e envios");
  });
  await step("com CAPTCHA, a extensão nunca envia", async () => {
    await job.bringToFront();
    await job.check('[name="inicio"][value="s"]');
    const third = next();
    await job.click('button[type="submit"]');
    job = await third;
    await panel.getByText(/Fila: 3 de 3/).waitFor();
    await yourTurn();
    equal([job.url(), posts.length], [PAGES.captcha, 2], "vaga aberta e envios");
  });
  await step("pular deixa a candidatura na fila", async () => {
    await panel.getByRole("button", { name: "Pular" }).click();
    await panel.getByText(/1 candidatura aprovada/).waitFor();
    const { limits, queue } = await extension.ask("contexto");
    equal([limits.today, queue.length], [2, 1], "enviadas hoje e na fila");
  });
}
