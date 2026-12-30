/** Alertas de vagas por e-mail: autorizar, o script no Gmail, as vagas que chegam, trocar o token, exportar, desativar e revogar. */
export const linked = true;

const SCREEN = "/configuracoes/integracoes/alertas";
const NEWS = { id: "18f0a1b2c3d4f001", from: "LinkedIn <jobs-noreply@linkedin.com>", subject: "Complete o seu perfil", minutesAgo: 300, text: "Dicas para o seu perfil.", html: `<p>Dicas</p><a href="https://www.linkedin.com/comm/jobs/search/?keywords=dev">Ver vagas</a>` };
const ALERT = {
  id: "18f0a1b2c3d4f002", from: "Alertas de vagas do LinkedIn <jobalerts-noreply@linkedin.com>", subject: "2 novas vagas de desenvolvedor", minutesAgo: 60, text: "",
  html: `<p>Olá, Ana! Novas vagas para “desenvolvedor”</p>
    <a href="https://www.linkedin.com/comm/jobs/view/3912345678/?trackingId=a&amp;refId=b"><table><tr><td>Desenvolvedor(a) Python Júnior</td></tr><tr><td>Empresa Exemplo · São Paulo, SP (Híbrido)</td></tr></table></a>
    <a href="https://empresaexemplo.gupy.io/jobs/7654321?jobBoardSource=gupy_public_page">Estágio em Dados na nuvem</a>
    <a href="https://www.linkedin.com/comm/jobs/search/?keywords=desenvolvedor">Ver todas as vagas</a>`,
};
/** Na mesma conversa do alerta: o que a Ana respondeu e encaminhou. */
const REPLY = { ...ALERT, id: "18f0a1b2c3d4f004", from: "Ana Teste <ana@example.com>", subject: "Re: 2 novas vagas de desenvolvedor", minutesAgo: 50, text: "Obrigada!", labels: ["SENT"] };
const FORWARD = { ...REPLY, id: "18f0a1b2c3d4f005", subject: "Fwd: 2 novas vagas de desenvolvedor", minutesAgo: 45, text: "Olha essa vaga" };
const PERSONAL = { id: "18f0a1b2c3d4f003", from: "Bruno <bruno@example.com>", subject: "Vaga na garagem", minutesAgo: 30, text: "Olha https://empresaexemplo.gupy.io/jobs/7654399" };

export async function run({ page, context, step, go, see, gone, button, copied, screen, equal, services, db, base, world }) {
  const action = (name) => button(name, { exact: true });
  const consent = page.locator("input[name=consent]");
  const number = async (label) => (await page.locator("dt", { hasText: label }).locator("xpath=following-sibling::dd[1]").innerText()).trim();
  /** A situação que a lista de Integrações mostra ao lado do nome. */
  const situation = async () => {
    await go("/configuracoes/integracoes");
    return (await page.locator(`a[href="${SCREEN}"]`).first().innerText()).split("\n").slice(0, 2).join(" ").replace("Alertas de vagas por e-mail", "").trim();
  };
  const numbers = () => Promise.all(["E-mails recebidos", "Vagas extraídas", "E-mails sem vagas reconhecidas"].map(number));
  /** Instala o script no Gmail de mentira e o deixa rodar mais uma vez, 15 minutos depois. */
  const install = (script, messages) => services("gmail", { script, messages, run: ["instalarFarol", "enviarAlertasAoFarol"] });
  const send = async (authorization) => (await fetch(`${base}/api/v1/alertas/email`, { method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) }, body: JSON.stringify({ html: ALERT.html }) })).status;
  const inboxes = () => db(`SELECT "emailsReceived" FROM "EmailAlertInbox" WHERE "profileId" = $1`, world.ana.profileId);
  /** O script que aparece na tela uma vez só, com o token dentro. */
  const generated = async () => {
    await see("Token gerado");
    const script = await page.getByLabel("Script do Google Apps Script").inputValue();
    return { script, token: /farol_alerta_[\w-]{43}/.exec(script)[0] };
  };
  let first;

  await step("sem autorizar, o script não é gerado", async () => {
    equal(await situation(), "Não ligado", "situação em Integrações");
    await page.locator(`a[href="${SCREEN}"]`).first().click();
    await see("Autorizo o recebimento dos meus alertas de vagas");
    await see("Este Farol está rodando só no seu computador");
    await action("Ativar e gerar o script").click();
    equal([await consent.evaluate((box) => box.matches(":invalid")), await inboxes()], [true, []], "autorização pedida e nada gravado");
    await screen("inicio");
  });
  await step("com a autorização, o script aparece pronto, uma vez só", async () => {
    await consent.check();
    await action("Ativar e gerar o script").click();
    first = await generated();
    equal([first.script.includes(`${base}/api/v1/alertas/email`), first.script.includes("everyMinutes(15)")], [true, true], "endereço e intervalo no script");
    await action("Copiar script").click();
    equal(await copied(), first.script, "script copiado");
    await action("Copiar só o token").click();
    equal(await copied(), first.token, "token copiado");
    await screen("script");
    await go(SCREEN);
    await see(`…${first.token.slice(-4)}`);
    equal([(await page.content()).includes(first.token), await number("Último alerta")], [false, "Nenhum ainda"], "token de volta na tela e último alerta");
    equal(await situation(), "À espera do primeiro alerta", "situação em Integrações");
  });
  await step("um e-mail do site sem nenhuma vaga conta à parte, e a página avisa", async () => {
    const { error, triggers } = await install(first.script, [NEWS]);
    equal([error, triggers], [null, [{ handler: "enviarAlertasAoFarol", minutes: 15 }]], "erro e agendamento");
    await go(SCREEN);
    equal(await numbers(), ["1", "0", "1"], "números");
    await see("Nenhum dos e-mails recebidos trazia links de vagas reconhecidos.");
  });
  await step("o script manda só os alertas, uma vez cada, e as vagas entram em Oportunidades", async () => {
    const { error, opened, log } = await install(first.script, [ALERT, { ...REPLY, threadId: ALERT.id }, { ...FORWARD, threadId: ALERT.id }, PERSONAL]);
    equal([error, opened, log], [null, [ALERT.id], ["1 alerta(s) enviado(s) ao Farol.", "0 alerta(s) enviado(s) ao Farol."]], "erro, e-mails lidos e envios");
    await go(SCREEN);
    equal(await numbers(), ["2", "2", "1"], "números");
    await gone("Nenhum dos e-mails recebidos trazia links de vagas reconhecidos.");
    await see("Ligado");
    await gone("Troque o script na sua conta do Google");
    await screen("ativo");
    equal(await situation(), "Ligado", "situação em Integrações");
    await screen("integracoes");
    await go("/oportunidades?aba=all&fonte=email");
    await see("Estágio em Dados na nuvem");
    equal(await db(`SELECT DISTINCT m."profileId" FROM "OpportunityMatch" m JOIN "Opportunity" o ON o.id = m."opportunityId" WHERE o.source = 'email'`), [{ profileId: world.ana.profileId }], "perfis com as vagas do alerta");
    await screen("oportunidades");
    await page.getByRole("link", { name: "Desenvolvedor(a) Python Júnior" }).first().click();
    await page.waitForURL(/\/oportunidades\/[a-z0-9]+$/);
    await see("Empresa Exemplo · São Paulo, SP (Híbrido)");
    await screen("vaga");
  });
  await step("a mesma vaga registrada por link é a que já estava lá", async () => {
    await go("/oportunidades");
    await action("Registrar por link").first().click();
    await page.fill("#url", "https://br.linkedin.com/jobs/view/desenvolvedor-python-at-empresa-exemplo-3912345678?trackingId=xyz");
    await action("Registrar").click();
    await page.waitForURL(/registrada=existente/);
    await see("Esta vaga já estava no Farol");
    await see(page.getByRole("heading", { level: 1, name: "Desenvolvedor(a) Python Júnior" }));
  });
  await step("quem instalou o script antigo é avisado para trocar", async () => {
    // O primeiro script não dizia a versão.
    equal(await send(`Bearer ${first.token}`), 200, "alerta do script antigo");
    equal(await situation(), "Troque o script", "situação em Integrações");
    await go(SCREEN);
    await see("Troque o script na sua conta do Google");
    await screen("script-antigo");
  });
  await step("token novo: pede confirmação, e o antigo deixa de valer na hora", async () => {
    await go(SCREEN);
    await button("Gerar novo token").click();
    await button("Confirmar: o token atual deixa de valer").click();
    const second = await generated();
    equal(first.token === second.token, false, "o mesmo token");
    equal(/O Farol recusou o envio: .*Gere um novo token/.test((await install(first.script, [ALERT])).error), true, "script antigo recusado");
    equal([await send(), await send("Bearer farol_alerta_inventado"), await send(`Bearer ${first.token}`), await send(`Bearer ${second.token}`)], [401, 401, 401, 200], "sem token, inventado, antigo e novo");
    first = second;
  });
  await step("a exportação dos dados leva os alertas, sem o token", async () => {
    const text = await (await context.request.get(`${base}/api/v1/account/export`)).text();
    const mine = JSON.parse(text).profiles.find((p) => p.alertInbox);
    equal([mine.alertInbox.emailsReceived, /farol_alerta_|tokenHash/.test(text)], [4, false], "e-mails recebidos e token no arquivo");
  });
  await step("desativar: o script passa a ser recusado, e as vagas ficam", async () => {
    await go(SCREEN);
    await action("Desativar").click();
    await button("Confirmar desativação").click();
    await see("Alertas por e-mail desativados. O script deste perfil passa a ser recusado.");
    equal([await send(`Bearer ${first.token}`), await inboxes()], [401, []], "resposta ao script e token no banco");
    await see("Autorizo o recebimento dos meus alertas de vagas");
    await go("/oportunidades?aba=all&fonte=email");
    await see("Estágio em Dados na nuvem");
  });
  await step("revogar na privacidade também recusa o script", async () => {
    await go(SCREEN);
    await consent.check();
    await action("Ativar e gerar o script").click();
    const { token } = await generated();
    equal(await send(`Bearer ${token}`), 200, "script aceito");
    await go("/configuracoes/privacidade");
    const consents = page.getByRole("listitem").filter({ hasText: "Alertas de vagas por e-mail" });
    await consents.filter({ hasText: "Vigente" }).getByRole("button", { name: "Revogar" }).click();
    await button("Confirmar: o script passa a ser recusado").click();
    await gone(consents.filter({ hasText: "Vigente" }));
    await screen("privacidade");
    equal(await send(`Bearer ${token}`), 401, "script recusado");
    await go("/atividades");
    for (const text of ["Recebimento de alertas por e-mail autorizado", "Recebimento de alertas por e-mail revogado", "Endereço de alertas por e-mail gerado", "Vaga registrada por link"]) await see(text);
  });
}
