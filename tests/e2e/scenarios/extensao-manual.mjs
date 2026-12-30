import { fillWith, openExtension, PAGES } from "../support/extension.mjs";

/** A pessoa envia pela página: sem confirmação, com confirmação atrasada e com o formulário devolvido. */
export const sizes = ["desktop"];
export const weight = 4;

export async function run(tools) {
  const { step, equal, prepare, db, world } = tools;
  await prepare("extension");
  const extension = await openExtension(tools);
  const submissions = (key) => db(`SELECT s.status, s.evidence FROM "ApplicationSubmission" s JOIN "Application" a ON a.id = s."applicationId" WHERE a."matchId" = $1`, world.jobs[key]);
  const job = await extension.open(PAGES.direct);
  const panel = await extension.panelFor(job);
  await extension.connect(panel);
  const fill = panel.getByRole("button", { name: /^Preencher/ });

  const asked = await step("clique sem confirmação: o painel pergunta", async () => {
    await fillWith(panel);
    // O site recebe o envio e fica calado: a página não muda.
    await job.evaluate(() => document.querySelector("form").addEventListener("submit", (e) => e.preventDefault()));
    await job.bringToFront();
    await job.click('button[type="submit"]');
    await panel.getByText("Você enviou a candidatura?").waitFor();
    equal(await fill.count(), 0, "botões de preencher durante a pergunta");
  });
  if (!asked) return;
  await step("“Ainda não” não registra nada", async () => {
    // A pergunta se redesenha a cada 2 s: o clique demorado passa por um redesenho e vale do mesmo jeito.
    await panel.getByRole("button", { name: "Ainda não" }).click({ delay: 2_200 });
    await fill.first().waitFor();
    equal(await submissions("e3"), [], "envios");
  });
  await step("a confirmação atrasada registra o envio, uma vez", async () => {
    await job.goto(PAGES.thanks);
    await panel.getByText(/Envio registrado/).waitFor();
    equal(await submissions("e3"), [{ status: "SENT", evidence: "confirmation_page" }], "envios");
  });
  await step("assinar novidades depois não conta como envio", async () => {
    await job.goto(PAGES.news);
    await job.fill("#assina", "ana@example.com");
    await job.evaluate(() => document.getElementById("novidades").addEventListener("submit", (e) => e.preventDefault()));
    await job.click('#novidades button[type="submit"]');
    await panel.waitForTimeout(1500);
    const known = Object.values(await extension.memory()).find((v) => v?.application);
    equal([Boolean(known?.pending), (await submissions("e3")).length], [false, 1], "envio pendente e envios");
  });
  await step("formulário devolvido para corrigir: vale o segundo envio", async () => {
    const other = await extension.open(PAGES.own);
    const second = await extension.panelFor(other);
    await fillWith(second);
    await other.bringToFront();
    await other.evaluate(() => Object.assign(document.getElementById("inscricao"), { noValidate: true, action: "/vagas/101" }));
    await Promise.all([other.waitForEvent("load"), other.click('button[type="submit"]')]);
    await other.waitForTimeout(2500);
    equal(await submissions("e1"), [], "envios depois da devolução");
    await other.evaluate(() => (document.getElementById("inscricao").noValidate = true));
    await Promise.all([other.waitForURL("**/obrigado"), other.click('button[type="submit"]')]);
    await second.getByText(/Envio registrado/).waitFor();
    equal((await submissions("e1")).map((s) => s.status), ["SENT"], "envios");
    equal((await extension.ask("contexto")).limits.today, 2, "enviadas hoje");
  });
}
