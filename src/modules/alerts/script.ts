/**
 * Script do Google Apps Script que a pessoa instala na própria conta do Google. Ele procura no
 * Gmail só os alertas de vagas (pela BUSCA abaixo) e envia cada um ao Farol. Nada sai da conta
 * além desses e-mails, e o Farol não guarda o e-mail: só as vagas extraídas dele.
 */

export const ALERT_ENDPOINT_PATH = "/api/v1/alertas/email";

/** Remetentes dos alertas de vagas mais comuns no Brasil (a pessoa pode editar no script). */
export const DEFAULT_GMAIL_QUERY =
  "from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com OR indeed.com OR glassdoor.com OR glassdoor.com.br OR gupy.io OR catho.com.br OR infojobs.com.br OR vagas.com.br) newer_than:3d";

export const TOKEN_PLACEHOLDER = "COLE_AQUI_O_TOKEN";

export function alertScript(appUrl: string, token: string | null): string {
  const endpoint = `${appUrl.replace(/\/+$/, "")}${ALERT_ENDPOINT_PATH}`;
  return `/**
 * Farol — envio dos alertas de vagas do Gmail.
 *
 * Roda na sua conta do Google, a cada 15 minutos. Procura os e-mails de alerta de vagas pela
 * BUSCA abaixo e envia cada um ao Farol, que extrai as vagas e descarta o resto do e-mail.
 * Nenhum outro e-mail sai da sua conta.
 *
 * Para instalar: salve, escolha a função "instalarFarol" no topo e clique em Executar.
 * Para parar: Acionadores (ícone de relógio) › exclua o acionador, ou desative no Farol.
 */

const FAROL_URL = ${JSON.stringify(endpoint)};
// O token só permite enviar alertas para um perfil do Farol; não dá acesso a nada lá dentro.
const FAROL_TOKEN = ${JSON.stringify(token ?? TOKEN_PLACEHOLDER)};
// Edite para incluir outros remetentes de alertas (mesma sintaxe da busca do Gmail).
const BUSCA = ${JSON.stringify(DEFAULT_GMAIL_QUERY)};

function enviarAlertasAoFarol() {
  const props = PropertiesService.getScriptProperties();
  const ultimo = Number(props.getProperty("farolUltimo") || 0);
  const mensagens = [];
  GmailApp.search(BUSCA, 0, 50).forEach(function (conversa) {
    conversa.getMessages().forEach(function (m) {
      if (m.getDate().getTime() > ultimo) mensagens.push(m);
    });
  });
  mensagens.sort(function (a, b) {
    return a.getDate().getTime() - b.getDate().getTime();
  });

  let enviados = 0;
  for (const m of mensagens.slice(0, 40)) {
    const resposta = UrlFetchApp.fetch(FAROL_URL, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + FAROL_TOKEN },
      payload: JSON.stringify({ html: m.getBody(), texto: m.getPlainBody() }),
      muteHttpExceptions: true,
    });
    const codigo = resposta.getResponseCode();
    if (codigo === 401 || codigo === 403) throw new Error("O Farol recusou o envio: " + resposta.getContentText());
    if (codigo !== 200) {
      console.warn("O Farol não recebeu agora (" + codigo + "); tento de novo na próxima execução.");
      break;
    }
    props.setProperty("farolUltimo", String(m.getDate().getTime()));
    enviados++;
  }
  console.log(enviados + " alerta(s) enviado(s) ao Farol.");
}

function instalarFarol() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "enviarAlertasAoFarol") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("enviarAlertasAoFarol").timeBased().everyMinutes(15).create();
  enviarAlertasAoFarol();
}
`;
}
