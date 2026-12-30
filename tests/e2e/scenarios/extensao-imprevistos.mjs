import { openExtension, PAGES } from "../support/extension.mjs";

/** Quando o envio pela fila não termina bem: a candidatura não sai duas vezes nem some em silêncio. */
export const sizes = ["desktop"];
export const weight = 4;

export async function run(tools) {
  const { step, equal, prepare, db, world } = tools;
  await prepare("extension");
  const extension = await openExtension(tools);
  const { posts } = extension;
  const panel = await extension.panelTab();
  await extension.connect(panel);
  const fill = panel.getByRole("button", { name: /^Preencher/ });
  const submissions = () => db(`SELECT s.status, s.evidence FROM "ApplicationSubmission" s JOIN "Application" a ON a.id = s."applicationId" WHERE a."matchId" = $1 ORDER BY s."createdAt"`, world.jobs.e3);
  const last = async () => (await submissions()).at(-1)?.status;
  const queued = async () => (await extension.ask("contexto")).queue.length;
  const application = async () => (await extension.ask("pagina", { url: PAGES.direct })).application;

  /** Aprova a vaga sem pendências e começa a fila. Volta com a página dela aberta, na contagem regressiva. */
  const start = async () => {
    await prepare("approve", { keys: ["e3"] });
    await panel.bringToFront();
    await panel.getByRole("tab", { name: /Fila/ }).click();
    await panel.getByText("1 candidatura aprovada").waitFor();
    const [job] = await Promise.all([extension.context.waitForEvent("page"), panel.getByRole("button", { name: "Começar a fila" }).click()]);
    await panel.getByText(/Enviando em \d s/).waitFor({ timeout: 45_000 });
    return job;
  };
  /** O clique da extensão em Enviar fica sem resposta: sem clicar (false) ou logo depois de clicar (true). */
  const loseAnswer = (clicks) =>
    panel.evaluate((clicks) => {
      globalThis.__real ??= chrome.scripting.executeScript.bind(chrome.scripting);
      chrome.scripting.executeScript = async (options) => {
        if (options.args?.[0] !== "submit") return globalThis.__real(options);
        if (clicks) await globalThis.__real(options);
        throw new Error("Frame with ID 0 was removed.");
      };
    }, clicks);
  const recover = () => panel.evaluate(() => void (chrome.scripting.executeScript = globalThis.__real));

  await step("fechar a aba na contagem devolve o envio à fila", async () => {
    const job = await start();
    await job.close();
    await panel.getByText(/1 candidatura aprovada/).waitFor();
    equal([await queued(), await last(), posts.length], [1, "QUEUED", 0], "na fila, situação e envios");
  });
  await step("cancelar na contagem deixa o envio com a pessoa", async () => {
    const job = await start();
    await panel.bringToFront();
    // A contagem se redesenha a cada segundo: o clique demorado passa por um redesenho e vale do mesmo jeito.
    await panel.getByRole("button", { name: "Cancelar" }).click({ delay: 1_200 });
    await panel.getByText(/Sua vez\. Envio automático cancelado/).waitFor();
    equal([await last(), posts.length], ["QUEUED", 0], "situação e envios");
    await job.close();
    await panel.getByText(/1 candidatura aprovada/).waitFor();
  });
  const doubted = await step("sem sinal do clique, o envio fica em dúvida e não se repete", async () => {
    await start();
    await loseAnswer(false);
    await panel.getByText("A candidatura saiu?").waitFor({ timeout: 45_000 });
    equal([await last(), await queued(), posts.length], ["UNCERTAIN", 0, 0], "situação, na fila e envios");
    equal((await extension.ask("permissao", { application: (await application()).id })).reason, "unresolved", "permissão para enviar de novo");
    equal(await fill.count(), 0, "botões de preencher durante a dúvida");
  });
  if (!doubted) return;
  await step("“Não saiu” fecha a dúvida e pede aprovação nova", async () => {
    // Com a vaga à frente, o painel é uma aba de fundo, que não anima: o clique vai direto ao botão.
    await panel.getByRole("button", { name: "Não saiu" }).dispatchEvent("click");
    await fill.first().waitFor();
    equal([await last(), (await application()).unconfirmed], ["FAILED", null], "situação e dúvida");
    await panel.getByRole("button", { name: "Pular" }).dispatchEvent("click");
    await recover();
  });
  await step("sem resposta, mas com a confirmação do site, fica registrada uma vez", async () => {
    await start();
    await loseAnswer(true);
    await panel.getByText(/1 enviada/).waitFor({ timeout: 45_000 });
    equal((await submissions()).at(-1), { status: "SENT", evidence: "confirmation_page" }, "registro");
    equal(posts.length, 1, "envios");
  });
}
