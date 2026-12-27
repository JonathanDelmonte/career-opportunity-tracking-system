import { TEST_CRON_SECRET } from "../support/environment.mjs";
import { operationForm } from "../support/operation-form.mjs";

/** Buscas automáticas de vagas: a autorização, a rodada do agendador, "Buscar agora", fonte fora do ar e a revogação na privacidade. */
export const linked = true;

const NAME = "Vagas de front-end";

export async function run(tools) {
  const { page, step, go, see, gone, button, screen, equal, mobile, services, db, base, world } = tools;
  const action = (name) => button(name, { exact: true });
  const form = operationForm(tools);
  /** Chama o agendador como a Vercel: pelo endereço, com o segredo no cabeçalho. */
  const round = async (secret) => {
    const res = await fetch(`${base}/api/v1/tarefas/busca`, { headers: secret ? { authorization: `Bearer ${secret}` } : {} });
    return { status: res.status, text: await res.text() };
  };
  const runs = () => db(`SELECT r.trigger, r.status, r.created FROM "SearchRun" r JOIN "SearchOperation" o ON o.id = r."operationId" WHERE o.name = $1 ORDER BY r."startedAt"`, NAME);
  /** A situação de uma fonte no painel da operação. */
  const source = (name, status) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Fontes", exact: true }) }).getByRole("listitem").filter({ hasText: name }).getByText(status, { exact: true });
  /** A execução mais nova do histórico com essa situação. */
  const history = (status) => page.locator("details").filter({ has: page.getByText(status, { exact: true }) }).first();
  let operation;
  // A Ana do mundo fictício já autorizou as buscas: aqui ela começa do zero.
  await db(`DELETE FROM "Consent" WHERE kind = 'automated_search' AND "profileId" = $1`, world.ana.profileId);

  await step("o agendador só atende quem tem o segredo", async () => {
    equal([(await round()).status, (await round("segredo-errado-com-tamanho")).status], [401, 401], "sem segredo e com o errado");
    await go("/configuracoes/integracoes");
    await see("Agendador configurado nesta instalação.");
    await see(/Nenhuma rodada registrada ainda/);
    await screen("integracoes");
  });
  await step("criar uma busca automática sem autorizar é recusado no campo", async () => {
    await go("/operacoes/nova");
    await page.fill("#name", NAME);
    await form.clear();
    await page.fill("#keywords", "developer");
    await page.keyboard.press("Enter");
    await action("Criar operação").click();
    await see("Para a busca automática, marque a autorização abaixo.");
    equal([await page.inputValue("#name"), await runs()], [NAME, []], "nome mantido e execuções");
    await screen("sem-autorizar");
    await form.authorize();
    await form.create();
    await see("A primeira busca acontece na próxima rodada do agendador");
    operation = new URL(page.url()).pathname;
  });
  await step("a rodada do agendador busca sozinha, e a resposta não leva dados pessoais", async () => {
    const { status, text } = await round(TEST_CRON_SECRET);
    const [run] = await runs();
    equal([status, JSON.parse(text).ok, run.trigger, run.status, run.created > 0], [200, true, "SCHEDULE", "SUCCESS", true], "rodada");
    equal(["ana@example.com", "Ana Beatriz", NAME, world.ana.profileId].filter((value) => text.includes(value)), [], "dados da pessoa na resposta");
    await go(operation);
    await see(/^\d+ vagas compatíveis, \d+ novas$/);
    await history("Concluída").locator("summary").click();
    await see(history("Concluída").getByText(/^\d+ lidas? · \d+ compatíve/).first());
    await screen("rodada");
    await page.getByRole("link", { name: "Ver vagas encontradas" }).click();
    await page.waitForURL(/operacao=/);
    await see("Vaga publicada na Himalayas");
    await go("/notificacoes");
    await see(`${run.created} novas vagas em “${NAME}”`);
    await go("/configuracoes/integracoes");
    await see(/Última rodada/);
  });
  await step("Buscar agora mostra o resultado de cada fonte; repetir logo em seguida é recusado", async () => {
    await go(operation);
    await action("Buscar agora").click();
    const results = page.getByRole("list", { name: "Resultado por fonte" });
    await see(results);
    equal(await results.getByText("Consultada").count() > 0, true, "fontes consultadas");
    await screen("buscou");
    await action("Buscar agora").click();
    await see("Esta operação acabou de ser executada. Aguarde um minuto para buscar de novo.");
  });
  await step("fonte fora do ar: a busca segue com as outras e diz o motivo", async () => {
    const asked = (await services("state")).visits.findLast((url) => url.startsWith("https://himalayas.app/"));
    for (const url of ["https://remotive.com/api/remote-jobs", asked]) await services("web", { url, page: { status: 500, body: "fora do ar" } });
    // Horas depois, as duas fontes vencem de novo.
    await db(`UPDATE "SourceFeed" SET "nextFetchAt" = '2000-01-01' WHERE key = 'remotive'`);
    await db(`UPDATE "SearchOperation" SET "nextRunAt" = '2000-01-01', "sourceState" = "sourceState" - 'himalayas' WHERE name = $1`, NAME);
    equal((await round(TEST_CRON_SECRET)).status, 200, "rodada");
    await go(operation);
    const run = history("Parcial");
    await run.locator("summary").click();
    await see(run.getByText(/Última leitura com erro; usando as vagas lidas em/));
    await see(run.getByText("Himalayas: fonte indisponível no momento (HTTP 500)."));
    equal([await source("Himalayas", "Erro").count(), await source("Remotive", "Consultada").count()], [1, 1], "situação das fontes");
    await screen("fonte-fora");
    await go("/configuracoes/integracoes");
    await see(page.getByRole("listitem").filter({ hasText: "Remotive: fonte indisponível no momento (HTTP 500)." }));
  });
  await step("sem tempo para todas as fontes, a execução aparece como parcial, com o motivo", async () => {
    const sources = [
      { source: "remotive", label: "Remotive", status: "ok", fetched: 20, matched: 1, created: 0 },
      { source: "arbeitnow", label: "Arbeitnow", status: "timed_out", fetched: 0, matched: 0, created: 0, message: "Tempo da execução esgotado; fica para a próxima." },
    ];
    await db(
      `INSERT INTO "SearchRun" (id, "operationId", "profileId", trigger, status, "startedAt", "finishedAt", sources, matched, created)
       SELECT 'sem-tempo', id, "profileId", 'SCHEDULE', 'PARTIAL', now() + interval '1 minute', now() + interval '2 minutes', $2::jsonb, 1, 0 FROM "SearchOperation" WHERE name = $1`,
      NAME, JSON.stringify(sources),
    );
    await go(operation);
    const run = history("Parcial");
    await run.locator("summary").click();
    await see(run.getByText("Tempo da execução esgotado; fica para a próxima."));
    equal([await source("Arbeitnow", "Tempo esgotado").count(), await source("Remotive", "Consultada").count()], [1, 1], "situação das fontes");
    await screen("sem-tempo");
  });
  if (mobile)
    await step("no celular, os botões de cada painel ficam abaixo do texto", async () => {
      const heads = await page.locator("section.surface").evaluateAll((sections) =>
        sections.flatMap(({ firstElementChild: head }) => {
          const [text, actions] = [head?.children[0]?.querySelector("p"), head?.children[1]];
          if (!text || !actions?.querySelector("button, a")) return [];
          return [actions.getBoundingClientRect().top >= text.getBoundingClientRect().bottom - 1];
        }),
      );
      equal([heads.length > 0, heads.every(Boolean)], [true, true], "painéis com botão e botões abaixo do texto");
    });
  await step("revogada a autorização, a operação só busca quando a pessoa pede", async () => {
    const before = (await runs()).length;
    await go("/configuracoes/privacidade");
    const consents = page.getByRole("listitem").filter({ hasText: "Buscas automáticas de vagas" });
    await consents.filter({ hasText: "Vigente" }).getByRole("button", { name: "Revogar" }).click();
    await button("Confirmar: pausa as buscas de vagas").click();
    await gone(consents.filter({ hasText: "Vigente" }));
    await screen("privacidade");
    await db(`UPDATE "SearchOperation" SET "nextRunAt" = '2000-01-01' WHERE name = $1`, NAME);
    equal([(await round(TEST_CRON_SECRET)).status, (await runs()).length - before], [200, 0], "rodada e execuções novas");
    await go(operation);
    for (const text of ["Só manual", "Só quando você pedir"]) await see(text);
    await screen("so-manual");
    await go(`${operation}/editar`);
    await page.getByRole("switch", { name: /Buscar sozinha/ }).click();
    await action("Salvar").click();
    await see("Para a busca automática, marque a autorização abaixo.");
  });
}
