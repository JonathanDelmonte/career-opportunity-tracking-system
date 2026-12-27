import { FAKE_ACCOUNT, FAKE_KEYS } from "../../fake-ai.ts";

/** Provedores de IA: chaves, servidor próprio, ordem, cota esgotada, pausa e retomada, consumo e remoção. */
export const weight = 2;
export const linked = true;

const SCREEN = "/configuracoes/provedores-ia";

export async function run({ page, step, go, see, button, screen, equal, answered, services, prepare, farol, db, world }) {
  const { userId } = world.ana;
  const server = new URL(farol.services).host;
  const card = (provider) => page.locator(`section[aria-labelledby="ai-${provider}-title"]`);
  const analysis = page.locator("#analise");
  const analyse = (job) => go(`/oportunidades/${world.jobs[job]}`).then(() => analysis.getByRole("button", { name: /Analisar/ }).first().click());
  /** Abre um item da lista de provedores, se ainda estiver fechado. */
  const open = async (name) => {
    const summary = page.locator("summary", { hasText: name }).first();
    if (!(await summary.evaluate((e) => e.parentElement.open))) await summary.click();
  };
  const save = (provider) => page.locator("form").filter({ has: page.locator(`#ai-${provider}-key`) }).getByRole("button", { name: /^Salvar/ }).click();
  const marked = (field) => page.locator(field).evaluate((e) => Boolean(e.closest("[data-invalid]")));
  const pause = async (provider) => {
    await card(provider).getByRole("button", { name: "Pausar" }).click();
    await see(card(provider).getByText("Pausado", { exact: true }));
  };
  const settings = async () => (await db(`SELECT "providerOrder" AS "order", "monthlyLimitMicroUsd"::int AS "limit" FROM "AiSettings" WHERE "userId" = $1`, userId))[0];
  const trouble = (provider, kind) => services("ai", { trouble: { provider, kind } });
  await prepare("aiConsent");

  await step("sem provedor: por onde começar e a lista para escolher", async () => {
    await go(SCREEN);
    await see("Para começar sem pagar nada");
    await see("Escolha um provedor");
    for (const name of ["Groq", "Cloudflare Workers AI", "OpenRouter", "Vercel AI Gateway", "Anthropic", "OpenAI"]) await see(page.locator("summary", { hasText: name }).first());
    await screen("inicio");
  });
  await step("Groq: chave recusada fica no formulário; a certa vira um provedor em uso", async () => {
    await page.fill("#ai-groq-key", `gsk_${"x".repeat(40)}`);
    await save("groq");
    await see("Nada foi salvo.");
    equal(await marked("#ai-groq-key"), true, "campo marcado");
    equal(await db(`SELECT id FROM "AiCredential" WHERE "userId" = $1`, userId), [], "chaves salvas");
    await screen("chave-recusada");
    await page.fill("#ai-groq-key", FAKE_KEYS.groq);
    await save("groq");
    await see(card("groq").getByText("Groq: chave aceita."));
    await see(card("groq").getByText("Conectado"));
    equal((await page.content()).includes(FAKE_KEYS.groq), false, "a chave de volta na tela");
  });
  await step("Cloudflare: o Account ID errado é apontado no campo; com o certo, conecta", async () => {
    await open("Cloudflare Workers AI");
    await page.fill("#ai-cloudflare-account", "f".repeat(32));
    await page.fill("#ai-cloudflare-key", FAKE_KEYS.cloudflare);
    await save("cloudflare");
    await see("não reconheceu o Account ID");
    equal(await marked("#ai-cloudflare-account"), true, "campo marcado");
    equal(await page.inputValue("#ai-cloudflare-key"), FAKE_KEYS.cloudflare, "a chave digitada");
    await screen("cloudflare");
    await page.fill("#ai-cloudflare-account", FAKE_ACCOUNT);
    await save("cloudflare");
    await see(card("cloudflare").getByText("chave aceita."));
    await see(card("cloudflare").getByText("de cerca de 10.000 neurônios gratuitos"));
  });
  await step("Vercel: só os modelos com resposta estruturada e que não treinam, e o saldo", async () => {
    await open("Vercel AI Gateway");
    await page.fill("#ai-vercel-key", FAKE_KEYS.vercel);
    await button("Ver os modelos", { exact: true }).click();
    await see("Modelos com resposta estruturada (2)");
    await page.selectOption("#ai-vercel-model-list", "google/gemini-3.8-flash");
    equal(await page.inputValue("#ai-vercel-model"), "google/gemini-3.8-flash", "modelo escolhido");
    await screen("vercel");
    await save("vercel");
    await see(card("vercel").getByText("Saldo na Vercel: US$ 4,72."));
  });
  await step("modelo no computador: lista, teste e contexto", async () => {
    await open("Modelo local ou outro servidor");
    await page.fill("#ai-compatible-address", "192.168.0.10:11434");
    await save("compatible");
    await see("AI_LOCAL_HOSTS");
    await page.fill("#ai-compatible-address", server);
    await button("Ver os modelos do servidor").click();
    await see("Modelos do servidor (2)");
    await page.selectOption("#ai-compatible-model-list", "qwen3:14b");
    await save("compatible");
    await see(card("compatible").getByText("Servidor conectado."));
    await see(card("compatible").getByText("Contexto carregado: 32.768 tokens."));
    await screen("servidor");
  });
  await step("ordem: as setas do teclado mudam, e a escolha fica guardada", async () => {
    const first = () => page.waitForFunction(() => document.querySelector("#ai-cloudflare-title")?.textContent.startsWith("1."));
    await card("cloudflare").getByRole("button", { name: /Cloudflare/ }).first().focus();
    await answered(() => page.keyboard.press("ArrowUp"));
    await first();
    equal((await settings()).order.slice(0, 2), ["cloudflare", "groq"], "ordem guardada");
    await go(SCREEN);
    await first();
    await screen("ordem");
  });
  await step("cota esgotada: a análise segue com o próximo, e a tela diz quando a cota volta", async () => {
    await trouble("cloudflare", "quota");
    await analyse("a1");
    await see(analysis.getByText("A favor"));
    await see(analysis.getByText("Groq · GPT-OSS 120B"));
    await screen("analise");
    await go(SCREEN);
    await see(card("cloudflare").getByText("Cota esgotada"));
    await see(card("cloudflare").getByText("voltam a usar este provedor em"));
    await screen("cota");
    const calls = (await services("state")).ai.filter((c) => c.prompt && c.provider !== "server");
    equal(calls.map((c) => c.provider), ["cloudflare", "groq"], "provedores chamados");
    for (const data of ["Ana", "ana@example.com", "98888"]) equal(calls.some((c) => c.prompt.includes(data)), false, `“${data}” enviado à IA`);
  });
  await step("todos sem cota: a tarefa espera, e um provedor que volta destrava a fila", async () => {
    for (const provider of ["groq", "vercel"]) await trouble(provider, "quota");
    await go(SCREEN);
    await pause("compatible");
    await analyse("a2");
    await see(analysis.getByText(/nova tentativa/).first());
    await screen("espera");
    await go(SCREEN);
    await card("compatible").getByRole("button", { name: "Voltar a usar" }).click();
    await see("1 tarefa que esperava volta a rodar agora.");
    await go(`/oportunidades/${world.jobs.a2}`);
    await see(analysis.getByText("A favor"));
    await see(analysis.getByText(/qwen3:14b/));
  });
  await step("tudo pausado: a página da vaga diz o motivo e leva aos provedores", async () => {
    const providers = ["cloudflare", "groq", "vercel", "compatible"];
    await go(SCREEN);
    for (const provider of providers) await pause(provider);
    await screen("pausados");
    await go(`/oportunidades/${world.jobs.a3}`);
    await see(analysis.getByText(/pausados/));
    await go("/painel");
    await see("Provedores de IA pausados");
    await go(SCREEN);
    for (const provider of providers) {
      await card(provider).getByRole("button", { name: "Voltar a usar" }).click();
      await see(card(provider).getByRole("button", { name: "Pausar" }));
    }
  });
  await step("consumo: cotas de hoje, por modelo e por tarefa", async () => {
    await go(`${SCREEN}/consumo`);
    for (const title of ["Limites conhecidos", "Por modelo", "Por tarefa"]) await see(title);
    await screen("consumo");
  });
  await step("limite do mês e rota própria de uma tarefa", async () => {
    const route = page.locator("#route-analysis-0");
    await go(SCREEN);
    await page.fill('input[name="monthlyLimit"]', "2,50");
    await open("Análise de compatibilidade");
    await route.selectOption({ label: await route.locator("option", { hasText: "Groq · GPT-OSS 20B" }).first().innerText() });
    await button("Salvar preferências").click();
    await see(page.locator("form").filter({ has: page.locator("#ai-monthly-limit") }).getByRole("status").filter({ hasText: /salv/i }));
    await see("Sua escolha: Groq · GPT-OSS 20B");
    await screen("rotas");
    const { limit, order } = await settings();
    equal([limit, order[0]], [2_500_000, "cloudflare"], "limite e o primeiro da ordem");
  });
  await step("remover pede confirmação, e o histórico conta", async () => {
    await card("vercel").getByRole("button", { name: "Remover", exact: true }).click();
    await card("vercel").getByRole("button", { name: "Remover a chave" }).click();
    await see("Removido: Vercel AI Gateway.");
    equal(await card("vercel").count(), 0, "cartão da Vercel");
    await go("/atividades");
    await see("Provedor de IA removido");
    await see("Provedor de IA pausado");
  });
}
