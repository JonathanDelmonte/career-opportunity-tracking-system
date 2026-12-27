import { GOOGLE_APP, MICROSOFT_APP } from "../../fake-calendars.ts";

/** Google Agenda e Outlook: cadastro do aplicativo, login, gravação, mudanças, falhas, privacidade e desconexão. */
export const weight = 2;
export const linked = true;

const SCREEN = "/configuracoes/integracoes/agenda/";

export async function run({ page, context, step, go, see, button, screen, equal, until, services, farol, db, base, world }) {
  const { profileId } = world.ana;
  const google = (input = {}) => services("account", { name: "google", ...input });
  const events = async () => (await google()).calendars[0].events;
  const consentText = (name) => page.getByText(`Autorizo a gravação no ${name}`);
  const register = async ({ clientId, clientSecret }) => {
    await page.fill("#clientId", clientId);
    await page.fill("#clientSecret", clientSecret);
    await button("Salvar aplicativo").click();
  };
  /** Vai à página de login de mentira e escolhe Permitir ou Cancelar. */
  const signIn = async (name, choice = "Permitir") => {
    await button(name).click();
    await page.waitForURL(`${farol.services}/**`);
    await page.getByRole("link", { name: choice }).click();
    await page.waitForURL(`${base}/**`);
    equal((await context.cookies()).filter((c) => c.name.includes("oauth")).length, 0, "cookies do pedido de login");
  };
  const integration = (name, state) => see(page.locator(`a[href="${SCREEN}${name}"]`, { hasText: state }));
  const [{ saved }] = await db(`SELECT count(*)::int AS saved FROM "SavedEvent" s JOIN "Event" e ON e.id = s."eventId" WHERE s."profileId" = $1 AND e."lastsUntil" > now()`, profileId);
  const complete = async (name) => equal((await services("account", { name })).calendars[0].events.length >= saved, true, `os ${saved} eventos salvos no calendário`);

  await step("Integrações mostra as duas agendas, ainda sem conexão", async () => {
    await go("/configuracoes/integracoes");
    for (const name of ["google", "microsoft"]) await integration(name, "Não conectado");
    await screen("integracoes");
  });
  await step("cadastro do aplicativo: passo a passo e trocas comuns", async () => {
    await page.click(`a[href="${SCREEN}google"]`);
    await see("criação do aplicativo no modo pessoal");
    equal(await page.inputValue("#returnUrl"), `${base}/api/v1/integracoes/google/retorno`, "endereço de retorno");
    await screen("aplicativo");
    await register({ clientId: GOOGLE_APP.clientSecret, clientSecret: GOOGLE_APP.clientId });
    await see("O ID do cliente do Google termina em .apps.googleusercontent.com.");
    await register({ ...GOOGLE_APP, clientSecret: GOOGLE_APP.clientId });
    await see("Este é o ID do cliente. Aqui vai a chave secreta.");
    equal(await page.inputValue("#clientId"), GOOGLE_APP.clientId, "o ID digitado");
    await register(GOOGLE_APP);
    await see(button("Conectar o Google Agenda"));
    equal((await page.content()).includes(GOOGLE_APP.clientSecret), false, "a chave secreta de volta na tela");
    await screen("conectar");
  });
  await step("sem autorizar aqui, não sai do Farol; recusar lá volta com o motivo", async () => {
    await button("Conectar o Google Agenda").click();
    await see("Marque a autorização");
    equal(new URL(page.url()).origin, base, "origem");
    await consentText("Google Agenda").click();
    await signIn("Conectar o Google Agenda", "Cancelar");
    await see("A permissão não foi dada na página do Google, então nada foi conectado.");
  });
  await step("conecta e grava os eventos salvos sozinho", async () => {
    await signIn("Conectar o Google Agenda");
    await see("Conta conectada. Os eventos salvos estão indo para o calendário.");
    await see("Conectado: calendário “Farol: Ana Beatriz Teste”");
    await see("compromissos gravados");
    const { calendars } = await google();
    equal([calendars.length, calendars[0].name, calendars[0].timeZone], [1, "Farol: Ana Beatriz Teste", "America/Sao_Paulo"], "calendário");
    await complete("google");
    await screen("conectado");
  });

  // Um evento salvo dos próximos dias, com horário.
  const [event] = await db(`SELECT e.id, e.title FROM "SavedEvent" s JOIN "Event" e ON e.id = s."eventId" WHERE s."profileId" = $1 AND s.status = 'SAVED' AND e."startsAt" > now() + interval '1 day' AND NOT e."allDay" AND e.status = 'SCHEDULED' ORDER BY e."startsAt" LIMIT 1`, profileId);
  await step("na página do evento, o link que duplicaria some; a mudança chega em segundos", async () => {
    await go(`/eventos/${event.id}`);
    await see("Este evento já vai sozinho para o Google Agenda.");
    equal([await page.getByRole("link", { name: "Google Agenda" }).count(), await page.locator('a[href^="https://outlook"]').count()], [0, 1], "links do Google e do Outlook");
    await screen("evento");
    await button(/inscri/i).first().click();
    await until(async () => (await events()).find((e) => e.summary === event.title)?.transparency === "opaque", "a inscrição no calendário");
  });
  await step("opções: entrevistas e tarefas entram e saem", async () => {
    const option = page.getByRole("switch", { name: "Incluir entrevistas e tarefas das candidaturas" });
    const interviews = async () => (await events()).some((e) => (e.description ?? "").includes("/candidaturas/"));
    await go(`${SCREEN}google`);
    await option.click();
    await button("Salvar opções").click();
    await see("Salvo. O calendário acompanha em instantes.");
    await until(interviews, "a entrevista no calendário");
    await option.click();
    await button("Salvar opções").click();
    await until(async () => !(await interviews()), "a saída da entrevista");
  });
  await step("o que a pessoa apagou por lá não volta", async () => {
    await google({ deleteEvent: event.title });
    await db(`UPDATE "Event" SET organizer = 'Outra organização', "updatedAt" = now() WHERE id = $1`, event.id);
    await go(`${SCREEN}google`);
    await button("Gravar agora").click();
    await see("que você apagou por lá não volta");
    equal((await events()).some((e) => String(e.summary).includes(event.title)), false, "o evento de volta");
  });
  await step("calendário apagado por lá: para, avisa e recria a pedido", async () => {
    const notice = "O calendário do Farol foi apagado no Google Agenda";
    await google({ deleteCalendars: true });
    await button("Gravar agora").click();
    await see(notice);
    await screen("apagado");
    equal((await google()).calendars.length, 0, "calendários recriados sem pedir");
    await go("/notificacoes");
    await see(notice);
    await go(`${SCREEN}google`);
    await button("Criar de novo").click();
    await see("Conectado: calendário");
    await until(async () => (await google()).calendars.length, "o calendário novo");
    await complete("google");
  });
  await step("autorização retirada lá: pede para conectar de novo e segue no mesmo calendário", async () => {
    await google({ revoke: true });
    await button("Gravar agora").click();
    await see("O Google Agenda precisa ser conectado de novo");
    await screen("vencida");
    await go("/configuracoes/integracoes");
    await integration("google", "Conectar de novo");
    await go(`${SCREEN}google`);
    await signIn("Conectar de novo");
    await see("Conectado: calendário");
    equal((await google()).calendars.length, 1, "calendários");
  });
  await step("privacidade: revogar a autorização desconecta", async () => {
    const consent = page.getByRole("listitem").filter({ hasText: "Gravação no Google Agenda" });
    await go("/configuracoes/privacidade");
    await consent.filter({ hasText: "Vigente" }).getByRole("button", { name: "Revogar" }).click();
    await button("Confirmar: desconecta o Google Agenda").click();
    await see(consent.filter({ hasText: "Revogado em" }).first());
    const { revoked, calendars } = await google();
    equal([revoked, calendars.length], [1, 1], "autorizações devolvidas ao Google e calendários");
    equal(await db(`SELECT id FROM "OAuthGrant" WHERE "profileId" = $1`, profileId), [], "autorizações guardadas");
    await go("/eventos/calendario/configurar");
    await integration("google", "Não conectado");
    await screen("calendario");
  });
  await step("Outlook: cadastra, conecta, grava e desconecta apagando o calendário", async () => {
    await go(`${SCREEN}microsoft`);
    await see("Precisa de uma conta do Azure com assinatura ativa");
    await screen("outlook");
    await register(MICROSOFT_APP);
    await consentText("Outlook").click();
    await signIn("Conectar o Outlook");
    await see("Conectado: calendário");
    await see("compromissos gravados");
    await complete("microsoft");
    await page.getByText("Apagar também o calendário").click();
    await button("Desconectar", { exact: true }).click();
    await button("Confirmar: desconectar").click();
    await see("Outlook desconectado e calendário do Farol apagado.");
    equal((await services("account", { name: "microsoft" })).calendars.length, 0, "calendários");
    await see(button("Conectar o Outlook"));
  });
  await step("cabe em 320 px", async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const address of [`${SCREEN}google`, `${SCREEN}microsoft`, "/configuracoes/integracoes", "/eventos/calendario/configurar"]) {
      await go(address);
      await screen(`320${address.replaceAll("/", "-")}`);
    }
  });
}
