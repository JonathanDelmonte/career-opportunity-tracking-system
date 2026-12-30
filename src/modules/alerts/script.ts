/**
 * Script do Google Apps Script que a pessoa instala na própria conta do Google. Ele procura no
 * Gmail só os alertas de vagas, pelo endereço de quem mandou, e envia cada um ao Farol. Nada sai da
 * conta além desses e-mails, e o Farol não guarda o e-mail: só as vagas extraídas dele.
 */

export const ALERT_ENDPOINT_PATH = "/api/v1/alertas/email";

/**
 * Aumenta quando quem já instalou precisa trocar o script. A 1 não dizia a versão, e mandava também as respostas e os
 * encaminhamentos da pessoa que estavam na mesma conversa do alerta.
 */
export const ALERT_SCRIPT_VERSION = 2;

/** Quem manda os alertas de vagas mais comuns no Brasil: endereços ou sites (a pessoa pode editar no script). */
export const ALERT_SENDERS = [
  "jobalerts-noreply@linkedin.com",
  "jobs-noreply@linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "glassdoor.com.br",
  "gupy.io",
  "catho.com.br",
  "infojobs.com.br",
  "vagas.com.br",
];

export const TOKEN_PLACEHOLDER = "COLE_AQUI_O_TOKEN";

export function alertScript(appUrl: string, token: string | null): string {
  const endpoint = `${appUrl.replace(/\/+$/, "")}${ALERT_ENDPOINT_PATH}`;
  return `/**
 * Farol — envio dos alertas de vagas do Gmail.
 *
 * Roda na sua conta do Google, a cada 15 minutos. Procura os e-mails que os REMETENTES abaixo
 * mandaram nos últimos 3 dias e envia cada um ao Farol, que extrai as vagas e descarta o resto.
 * Nenhum outro e-mail sai da sua conta, nem as suas respostas a um alerta.
 *
 * Para instalar: salve, escolha a função "instalarFarol" no topo e clique em Executar.
 * Para parar: Acionadores (ícone de relógio) › exclua o acionador, ou desative no Farol.
 */

const FAROL_URL = ${JSON.stringify(endpoint)};
// O token só permite enviar alertas para um perfil do Farol; não dá acesso a nada lá dentro.
const FAROL_TOKEN = ${JSON.stringify(token ?? TOKEN_PLACEHOLDER)};
// Quem manda os seus alertas: endereços ou sites. Inclua outros aqui, entre aspas e com vírgula.
const REMETENTES = ${JSON.stringify(ALERT_SENDERS, null, 2)};
const VERSAO = ${ALERT_SCRIPT_VERSION};

function enviarAlertasAoFarol() {
  const props = PropertiesService.getScriptProperties();
  const desde = Math.max(Number(props.getProperty("farolUltimo") || 0), Date.now() - 3 * 24 * 60 * 60 * 1000);
  const mensagens = [];
  GmailApp.search("from:(" + REMETENTES.join(" OR ") + ") newer_than:3d", 0, 50).forEach(function (conversa) {
    // A busca devolve a conversa inteira, com o que você respondeu ou encaminhou: só passa o que é alerta.
    conversa.getMessages().forEach(function (m) {
      if (m.getDate().getTime() > desde && !m.isInTrash() && ehAlerta(m.getFrom())) mensagens.push(m);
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
      payload: JSON.stringify({ versao: VERSAO, html: m.getBody(), texto: m.getPlainBody() }),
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

/** O endereço de quem mandou está nos REMETENTES, ou é de um site deles. O nome não conta: qualquer um pode usá-lo. */
function ehAlerta(de) {
  const endereco = de.replace(/^.*<([^<>]*)>\\s*$/, "$1").trim().toLowerCase();
  return REMETENTES.some(function (r) {
    const remetente = r.trim().toLowerCase();
    return endereco === remetente || endereco.endsWith("@" + remetente) || endereco.endsWith("." + remetente);
  });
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
