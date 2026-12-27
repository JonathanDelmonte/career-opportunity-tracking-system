/** Dois perfis na mesma conta, política nova no caminho, revogação e os eventos de uma pessoa menor de idade. */
export const weight = 2;

export async function run(tools) {
  const { page, step, go, see, gone, button, screen, equal, mobile, prepare, openAs, db, world } = tools;
  const { events, operations, policy } = world;
  const action = (name) => button(name, { exact: true });
  await prepare("secondProfile");
  await db(`UPDATE "Consent" SET version = '2026-12-22.2' WHERE kind = 'privacy_policy' AND "userId" = $1`, world.ana.userId);
  await db(`UPDATE "SearchOperation" SET sources = array_append(sources, 'web') WHERE id = $1`, operations.active);

  await step("quem aceitou a política anterior vê o que mudou e volta para onde ia", async () => {
    await go("/eventos?categoria=empreendedorismo;startups&cidade=São Paulo, SP");
    equal(new URL(page.url()).pathname, "/consentimento", "caminho");
    await see(`A política de privacidade foi atualizada (versão ${policy.version})`);
    equal(await page.locator("ul.list-disc li").count(), policy.changes["2026-12-22.2"], "mudanças");
    await screen("consentimento");
    await page.getByRole("checkbox").first().click();
    await page.locator('form button[type="submit"]').first().click();
    await page.waitForURL((u) => u.pathname === "/eventos" && u.searchParams.get("categoria") === "empreendedorismo;startups" && u.searchParams.get("cidade") === "São Paulo, SP");
  });
  await step("cada aviso diz de quem é", async () => {
    const title = "Em 3 dias: Encontro de Ciência de Dados";
    await go("/notificacoes");
    const notice = page.getByRole("listitem").filter({ hasText: title });
    await see(notice.getByText(/Eventos · Bia Exemplo/));
    await screen("avisos");
    await notice.getByRole("button", { name: "Abrir" }).click();
    await page.waitForURL(new RegExp(`/eventos/${events.data}`));
    await see(page.getByRole("heading", { level: 1, name: "Encontro de Ciência de Dados" }));
  });
  await step("o aviso abre no perfil da pessoa certa", async () => {
    // A inscrição é do segundo perfil: o primeiro não tem esse evento.
    await see(page.getByRole("button", { name: "Inscrição feita", pressed: true }));
    if (!mobile) await see(page.locator("aside").getByText("Bia Exemplo").first());
    await screen("outro-perfil");
    await go("/eventos/calendario");
    equal((await page.locator("main").innerText()).includes("Café com Startups"), false, "evento do outro perfil no calendário");
    await screen("outro-calendario");
  });
  await step("o evento privado de outro perfil da conta abre nele, com o nome à vista", async () => {
    await go(`/eventos/${events.private}`);
    await see(page.getByRole("link", { name: "Calendário · Ana Beatriz Teste" }));
  });
  await step("volta ao primeiro perfil pelo aviso dele", async () => {
    await go("/notificacoes");
    await page.getByRole("listitem").filter({ hasText: "Cancelado: Meetup de Design" }).getByRole("button", { name: "Abrir" }).click();
    await page.waitForURL(/\/eventos\/(?!calend)/);
    await see(page.getByRole("heading", { level: 1, name: "Meetup de Design de Produto" }));
  });
  await step("não lidas e marcar todas", async () => {
    await go("/notificacoes?filtro=nao-lidas");
    await action("Marcar todas como lidas").click();
    await see("Nenhuma notificação não lida");
  });
  await step("tirar da lista uma página da web", async () => {
    await go(`/operacoes/${operations.active}`);
    const title = "Feira do empreendedor confirma próxima edição";
    await page.getByRole("listitem").filter({ hasText: title }).last().getByRole("button", { name: "Tirar da lista" }).click();
    await gone(title);
  });
  await step("revogar as buscas automáticas de eventos", async () => {
    await go("/configuracoes/privacidade");
    const consent = page.getByRole("listitem").filter({ hasText: "Buscas automáticas de eventos" }).first();
    await consent.getByRole("button", { name: "Revogar" }).click();
    await consent.getByRole("button").last().click();
    await see(/Revogado em/);
    await screen("privacidade");
    await go(`/operacoes/${operations.active}`);
    equal(/Só quando você buscar|manual/i.test(await page.locator("main").innerText()), true, "a operação deixou de ser automática");
    await screen("operacao-manual");
  });

  const caio = await openAs("caio");
  await step("menor: a idade mínima dos eventos", async () => {
    await caio.go("/eventos?cidade=São Paulo, SP&categoria=negocios");
    await caio.see("Só a partir de 18 anos");
    await caio.screen("menor-lista");
    await caio.go(`/eventos/${events.night}`);
    await caio.see("O evento é a partir de 18 anos");
    await caio.screen("menor-evento");
  });
  await step("menor: a busca automática espera o responsável, e a manual funciona", async () => {
    await caio.go("/operacoes/nova?tipo=eventos");
    await caio.see(/respons[áa]vel/i);
    const automatic = caio.page.getByRole("switch", { name: /Buscar sozinha/ });
    await automatic.click();
    equal(await automatic.getAttribute("aria-checked"), "false", "busca automática");
    await caio.page.getByLabel("Nome da operação").fill("Feiras de profissões");
    await caio.page.getByRole("group", { name: "Tipos de evento", exact: true }).last().getByRole("button", { name: /Feiras/ }).first().click();
    await caio.screen("menor-operacao");
    await caio.button("Criar operação", { exact: true }).click();
    await caio.page.waitForURL(/criada=1/);
    await caio.see(caio.page.getByRole("heading", { level: 1, name: "Feiras de profissões" }));
  });
}
