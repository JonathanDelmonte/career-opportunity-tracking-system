import { MICROSOFT_APP } from "../../fake-calendars.ts";
import { at, day, shortDate } from "../dates.ts";

/** Respostas das empresas: o script do Gmail, a conferência, colar um e-mail, o Outlook, a privacidade e o desligamento. */
export const weight = 3;
export const linked = true;

const SCREEN = "/configuracoes/integracoes/respostas";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const INVITE = {
  id: "18f0a1b2c3d4e001", from: "Agência Fantasia <rh@agenciafantasia.test>", subject: "Convite para entrevista: QA Júnior", minutesAgo: 90,
  text: `Olá, Ana! Gostaríamos de convidar você para uma entrevista para a vaga de QA Júnior.\n\nData: ${shortDate(at(12, "14:00"))} às 14h (horário de Brasília).\nLink: https://meet.google.com/abc-defg-hij\n\nAgência Fantasia`,
};
const RECEIVED = { id: "18f0a1b2c3d4e003", from: "TechFicção <vagas@techficcao.test>", subject: "Sua candidatura foi recebida", minutesAgo: 600, text: "Olá, Ana! Recebemos a sua candidatura para a vaga de Desenvolvedor(a) React Pleno na TechFicção." };
const REFUSED = { id: "18f0a1b2c3d4e004", from: "Logística Teste Brasil <vagas@logisticateste.test>", subject: "Estágio em Dados e BI: retorno do processo seletivo", minutesAgo: 900, labels: ["SPAM"], text: "Olá, Ana. Agradecemos o interesse, mas infelizmente não seguiremos com a sua candidatura para a vaga de Estágio em Dados e BI." };
const INBOX = [
  INVITE,
  { id: "18f0a1b2c3d4e002", from: "Seguros Modelo <no-reply@hire.lever.co>", subject: "Recebemos a sua candidatura", minutesAgo: 300, text: "Olá, Ana! Recebemos a sua candidatura para a vaga de Analista de Sistemas Júnior na Seguros Modelo. Obrigado pelo interesse." },
  RECEIVED,
  REFUSED,
  { id: "18f0a1b2c3d4e006", from: "Escola Modelo <selecao@escolamodelo.test>", subject: "Confirmação de inscrição", minutesAgo: 1200, text: "Olá, Ana! Recebemos a sua candidatura para a vaga de Pessoa Desenvolvedora Back-end Júnior. Boa sorte!" },
  { id: "18f0a1b2c3d4e005", from: "Bruno <bruno@example.com>", subject: "Almoço", minutesAgo: 30, text: "Vamos?" },
];

export async function run({ page, context, step, go, see, gone, button, screen, equal, services, farol, db, base, world }) {
  const { a5, b1, b2, b3, b4, b5 } = world.applications;
  const drawer = page.getByRole("dialog");
  const confirm = drawer.locator('button[form="reply-confirm"]');
  const open = (subject) => button(`Conferir: ${subject}`).click();
  const stages = async (...ids) => {
    const rows = await db(`SELECT id, stage FROM "Application" WHERE id = ANY($1)`, ids);
    return ids.map((id) => rows.find((r) => r.id === id).stage);
  };
  const replies = (status) => db(`SELECT "contentEnc" IS NULL AS erased FROM "CompanyReply" WHERE "profileId" = $1 AND status = $2`, world.ana.profileId, status);
  const outlook = (input = {}) => services("account", { name: "microsoft", ...input });
  const runScript = () => services("gmail", { script, messages: INBOX });
  const signIn = async (name) => {
    await button(name).click();
    await page.waitForURL(`${farol.services}/**`);
    await see("Mail.Read");
    await page.getByRole("link", { name: "Permitir" }).click();
    await page.waitForURL(`${base}/**`);
    equal((await context.cookies()).filter((c) => c.name.includes("oauth")).length, 0, "cookies do pedido de login");
  };
  let script = "";

  await step("Integrações mostra as respostas, ainda desligadas", async () => {
    await go("/configuracoes/integracoes");
    const link = page.locator(`a[href="${SCREEN}"]`, { hasText: "Não ligado" });
    await screen("integracoes");
    await link.click();
    await see("Sem ligar o e-mail");
    await screen("inicio");
  });
  await step("Gmail: sem autorizar, não gera; com a autorização, o script e o manifesto", async () => {
    await button("Gerar o script").click();
    await see("arque a autorização");
    await page.getByText("Autorizo o reconhecimento das respostas no meu Gmail").click();
    await button("Gerar o script").click();
    await see("Script pronto");
    script = await page.locator("textarea").first().inputValue();
    const manifest = JSON.parse(await page.locator("textarea").nth(1).inputValue());
    equal(manifest.oauthScopes.filter((s) => /gmail|mail\.google/.test(s)), [GMAIL_SCOPE], "permissões do Gmail");
    equal([script.includes(`${base}/api/v1/respostas`), /farol_resposta_[\w-]{43}/.test(script)], [true, true], "endereço e token no script");
    await screen("script");
  });
  await step("o script roda, e a tela percebe sozinha", async () => {
    const { opened, error } = await runScript();
    equal([error, opened.includes("18f0a1b2c3d4e005"), opened.length], [null, false, 5], "erro, mensagem pessoal aberta e mensagens abertas");
    await page.getByText("O script está funcionando").waitFor({ timeout: 20_000 });
    await see("5 mensagens conferidas, 5 respostas reconhecidas");
    equal((await page.content()).includes(/farol_resposta_[\w-]{43}/.exec(script)[0]), false, "o token de volta na tela");
    await screen("ligado");
  });
  await step("Visão geral e Candidaturas avisam, e nada mudou ainda", async () => {
    await go("/painel");
    await see("5 respostas de empresas para conferir");
    await go("/candidaturas");
    await see("5 respostas de empresas para conferir");
    await see("Nada muda na candidatura até você confirmar.");
    equal(await stages(a5, b2, b3, b5), ["RESUME_READY", "SENT", "UNDER_REVIEW", "CONFIRMED"], "etapas");
    await button("Ver mais 2").click();
    await see("Mostrar menos");
    await screen("candidaturas");
  });
  await step("convite: lê a data e o link; sem a data, reclama e guarda o que foi escolhido", async () => {
    const fields = async (...ids) => Promise.all(ids.map((id) => page.inputValue(`#reply-${id}`)));
    const place = "https://meet.google.com/abc-defg-hij";
    await open(INVITE.subject);
    await see(drawer.getByText("Por que o Farol ligou a esta vaga"));
    equal(await fields("application", "stage", "when", "place"), [b2, "INTERVIEW", `${day(12)}T14:00`, place], "sugestões");
    await screen("convite", false);
    await page.selectOption("#reply-stage", "UNDER_REVIEW");
    await page.fill("#reply-when", "");
    await confirm.click();
    await see(drawer.getByText(/data e (a )?hora/i).last());
    equal(await fields("stage", "place"), ["UNDER_REVIEW", place], "o que foi escolhido");
    await page.selectOption("#reply-stage", "INTERVIEW");
    await page.fill("#reply-when", `${day(12)}T14:00`);
    await confirm.click();
    await gone(drawer);
    await see("4 respostas de empresas para conferir");
    equal(await stages(b2), ["INTERVIEW"], "etapa");
    equal(await db(`SELECT kind, "dueAt" FROM "ApplicationReminder" WHERE "applicationId" = $1`, b2), [{ kind: "INTERVIEW", dueAt: at(12, "14:00") }], "entrevista");
  });
  await step("dois recebimentos de uma vez; o da vaga em preparação é conferido à parte e registra o envio", async () => {
    await button("Confirmar 2 recebimentos").click();
    await see("2 respostas de empresas para conferir");
    equal(await stages(b1, b5, a5), ["INTERVIEW", "CONFIRMED", "RESUME_READY"], "etapas");
    await open(RECEIVED.subject);
    await see(drawer.getByText("Quando você se candidatou?"));
    await screen("sem-registro");
    await confirm.click();
    await gone(drawer);
    await see("1 resposta de empresa para conferir");
    equal(await db(`SELECT stage, "sentAt" IS NOT NULL AS sent FROM "Application" WHERE id = $1`, a5), [{ stage: "CONFIRMED", sent: true }], "etapa e envio");
  });
  await step("mensagem do spam vem com alerta; descartar apaga o texto e não volta", async () => {
    await open(REFUSED.subject);
    await see(drawer.getByText("Há motivo para desconfiar desta mensagem"));
    await screen("alerta", false);
    await drawer.getByRole("button", { name: "Não é de uma candidatura" }).click();
    await drawer.getByRole("button", { name: "Confirmar: descartar" }).click();
    await gone(drawer);
    await gone("1 resposta de empresa para conferir");
    equal(await replies("DISMISSED"), [{ erased: true }], "mensagens descartadas");
    equal(await stages(b3), ["UNDER_REVIEW"], "etapa");
    await runScript();
    await go("/candidaturas");
    equal(await page.getByText("para conferir").count(), 0, "a mensagem de volta");
  });
  await step("na página da candidatura: a mensagem guardada, que dá para ler e apagar", async () => {
    const read = button(`Ler: ${INVITE.subject}`);
    await go(`/candidaturas/${b2}`);
    await see("E-mails da empresa");
    await screen("candidatura");
    await read.click();
    await see(drawer.getByText("Gostaríamos de convidar você para uma entrevista"));
    equal(await drawer.getByRole("link", { name: /Abrir no Gmail/ }).getAttribute("href"), `https://mail.google.com/mail/u/0/#all/${INVITE.id}`, "link");
    await drawer.getByRole("button", { name: "Apagar do Farol" }).click();
    await drawer.getByRole("button", { name: "Confirmar: apagar" }).click();
    await gone(drawer);
    await gone(read);
    equal(await stages(b2), ["INTERVIEW"], "etapa depois de apagar");
  });
  await step("colar um e-mail: vazio reclama; com texto, sugere e espera a confirmação", async () => {
    const read = drawer.getByRole("button", { name: "Ler o e-mail" });
    await go(`/candidaturas/${b4}`);
    await button("Colar um e-mail").click();
    await read.click();
    await see(drawer.getByText("Cole o texto do e-mail, com pelo menos uma frase."));
    await page.fill("#paste-text", `De: Instituto Exemplo <pessoas@institutoexemplo.test>\nAssunto: Teste técnico\n\nOlá, Ana! O próximo passo é um teste técnico online. Responda até ${shortDate(at(16, "12:00"))}: https://app.hackerrank.com/teste/abc`);
    await read.click();
    await see(drawer.getByText("O próximo passo é um teste técnico online"));
    equal(await page.inputValue("#reply-application"), b4, "candidatura");
    await screen("colado", false);
    await confirm.click();
    await gone(drawer);
    await see(button("Ler: Teste técnico"));
    await screen("colado-guardado");
  });
  await step("Outlook: cadastra o aplicativo e só sai do Farol com a autorização", async () => {
    await go(SCREEN);
    await page.getByText("Cadastrar o aplicativo de login").click();
    await see("Precisa de uma conta do Azure com assinatura ativa");
    await screen("outlook");
    await page.fill("#clientId", MICROSOFT_APP.clientId);
    await page.fill("#clientSecret", MICROSOFT_APP.clientSecret);
    await button("Salvar aplicativo").click();
    await button("Conectar o Outlook").click();
    await see("arque a autorização");
    equal(new URL(page.url()).origin, base, "origem");
    await outlook({
      mail: [
        { id: "m1", from: { name: "Agência Fantasia", address: "rh@agenciafantasia.test" }, subject: "QA Júnior: segunda entrevista", minutesAgo: 60, text: `Olá, Ana! Queremos marcar uma segunda conversa sobre a vaga de QA Júnior no dia ${shortDate(at(19, "10:00"))} às 10h.` },
        { id: "m2", from: { name: "Logística Teste Brasil", address: "vagas@logisticateste.test" }, subject: "Estágio em Dados e BI: retorno", minutesAgo: 120, text: "Infelizmente, não seguiremos com a sua candidatura para a vaga de Estágio em Dados e BI." },
        ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, from: { name: "Loja", address: `ofertas${i}@loja.example` }, subject: `Oferta ${i}`, minutesAgo: 200 + i, text: "Promoção" })),
      ],
    });
    await page.getByText("Autorizo o reconhecimento das respostas no meu Outlook").click();
    await signIn("Conectar o Outlook");
    await see("Conta conectada. O Farol está lendo as mensagens dos últimos 14 dias.");
    await see("42 mensagens conferidas, 2 respostas reconhecidas");
    equal((await outlook()).opened.sort(), ["m1", "m2"], "mensagens abertas");
    await screen("outlook-ligado");
  });
  await step("Ler agora traz só o que é novo", async () => {
    await outlook({ mail: [{ id: "m3", from: { name: "Instituto Exemplo", address: "pessoas@institutoexemplo.test" }, subject: "Desenvolvedor(a) JavaScript: proposta", minutesAgo: 0, text: "Olá, Ana! Temos o prazer de oferecer a vaga de Desenvolvedor(a) JavaScript. Segue a proposta." }] });
    await button("Ler agora").click();
    await see("3 respostas reconhecidas");
    equal((await outlook()).opened.sort(), ["m1", "m2", "m3"], "mensagens abertas");
  });
  await step("autorização retirada na Microsoft: avisa e reconecta de onde parou", async () => {
    await outlook({ revoke: true });
    await button("Ler agora").click();
    await see("O Outlook precisa ser conectado de novo");
    await go("/configuracoes/integracoes");
    await see(page.locator(`a[href="${SCREEN}"]`, { hasText: "Outlook: conectar de novo" }));
    await go(SCREEN);
    await signIn("Conectar de novo");
    await see("Última leitura");
    equal((await outlook()).opened.length, 3, "mensagens abertas de novo");
  });
  await step("desligar apagando também o que não foi conferido", async () => {
    await go("/candidaturas");
    await see("3 respostas de empresas para conferir");
    await go(SCREEN);
    await page.getByText("Apagar também as 3 mensagens que ainda não conferi").click();
    await button("Desligar").last().click();
    await button("Confirmar: desligar").click();
    await see("Outlook desligado. 3 mensagens não conferidas apagadas.");
    equal(await replies("PENDING"), [], "mensagens por conferir");
  });
  await step("privacidade: com o Gmail revogado, o script é recusado", async () => {
    const consent = page.getByRole("listitem").filter({ hasText: "Respostas das empresas no Gmail" });
    await go("/configuracoes/privacidade");
    await consent.filter({ hasText: "Vigente" }).getByRole("button", { name: "Revogar" }).click();
    await button("Confirmar: o script passa a ser recusado").click();
    await see(consent.filter({ hasText: "Revogado em" }).first());
    await screen("privacidade");
    equal(/O Farol recusou o acesso/.test((await runScript()).error), true, "script recusado");
    await go("/privacidade");
    await see("Respostas das empresas no Outlook:");
    await screen("politica");
  });
  await step("cabe em 320 px", async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const address of [SCREEN, "/configuracoes/integracoes", "/candidaturas", "/configuracoes/privacidade", `/candidaturas/${b4}`]) {
      await go(address);
      await screen(`320${address.replaceAll("/", "-")}`);
    }
    await button("Ler: Teste técnico").click();
    await see(drawer);
    await screen("320-gaveta", false);
  });
}
