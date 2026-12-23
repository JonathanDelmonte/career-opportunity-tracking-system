import { TOKEN_PLACEHOLDER } from "@/modules/alerts/script";
import { REPLIES_ENDPOINT } from "./catalog";

/**
 * Script do Google Apps Script que a pessoa instala na própria conta para o Farol saber das respostas das
 * empresas. A permissão pedida é só de leitura, e quem lê a caixa é o script, na conta da pessoa: o Farol
 * recebe apenas as mensagens que combinam com as candidaturas dela.
 */

/** Limites combinados com a rota: mensagens por envio e tamanho do texto de cada uma. */
export const SCRIPT_BATCH = 20;
export const SCRIPT_TEXT_MAX = 6_000;

/**
 * Manifesto do projeto (appsscript.json). Sem ele, o Google pediria acesso total ao Gmail; com ele, o
 * script só consegue ler.
 */
export const REPLY_MANIFEST = JSON.stringify(
  {
    timeZone: "America/Sao_Paulo",
    dependencies: { enabledAdvancedServices: [{ userSymbol: "Gmail", version: "v1", serviceId: "gmail" }] },
    oauthScopes: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/script.external_request",
      "https://www.googleapis.com/auth/script.scriptapp",
    ],
    exceptionLogging: "STACKDRIVER",
    runtimeVersion: "V8",
  },
  null,
  2,
);

export function replyScript(appUrl: string, token: string | null): string {
  const endpoint = `${appUrl.replace(/\/+$/, "")}${REPLIES_ENDPOINT}`;
  return `/**
 * Farol — respostas das empresas no Gmail.
 *
 * Roda na sua conta do Google, a cada 15 minutos. Pergunta ao Farol quais empresas procurar, busca no
 * Gmail só as mensagens dos últimos 14 dias que combinam com elas e envia ao Farol quem mandou, o
 * assunto, a data e o começo do texto. O Farol guarda só o que reconhecer como resposta a uma
 * candidatura sua. Este script só lê: não envia, não apaga e não muda nada no seu e-mail.
 *
 * Para instalar: salve, escolha a função "instalarFarol" no topo e clique em Executar.
 * Para parar: Acionadores (ícone de relógio) › exclua o acionador, ou desligue no Farol.
 */

const FAROL_URL = ${JSON.stringify(endpoint)};
// O token só permite enviar mensagens para um perfil do Farol e ler as buscas dele.
const FAROL_TOKEN = ${JSON.stringify(token ?? TOKEN_PLACEHOLDER)};

function lerRespostas() {
  const props = PropertiesService.getScriptProperties();
  const vistas = JSON.parse(props.getProperty("farolVistas") || "[]");
  const novas = [];
  for (const busca of buscasDoFarol()) {
    const lista = Gmail.Users.Messages.list("me", { q: busca, maxResults: 50, includeSpamTrash: true });
    for (const m of lista.messages || []) {
      if (vistas.indexOf(m.id) < 0 && novas.indexOf(m.id) < 0) novas.push(m.id);
    }
  }
  if (!novas.length) {
    console.log("Nenhuma mensagem nova para conferir.");
    return;
  }

  const lote = novas.slice(0, ${SCRIPT_BATCH});
  const mensagens = [];
  for (const id of lote) {
    const m = Gmail.Users.Messages.get("me", id, { format: "full" });
    const marcadores = m.labelIds || [];
    // Lixeira, enviados e rascunhos ficam de fora.
    if (["TRASH", "SENT", "DRAFT"].some(function (l) { return marcadores.indexOf(l) >= 0; })) continue;
    mensagens.push({
      id: m.id,
      conversa: m.threadId,
      de: cabecalho(m, "From"),
      responderPara: cabecalho(m, "Reply-To"),
      assunto: cabecalho(m, "Subject"),
      data: Number(m.internalDate),
      // Diz se o Google conseguiu confirmar quem enviou.
      autenticacao: cabecalho(m, "Authentication-Results"),
      spam: marcadores.indexOf("SPAM") >= 0,
      texto: textoDe(m.payload),
    });
  }

  if (mensagens.length) {
    const codigo = falarComFarol("", { method: "post", contentType: "application/json", payload: JSON.stringify({ mensagens: mensagens }) }).getResponseCode();
    if (codigo !== 200) {
      console.warn("O Farol não recebeu agora (" + codigo + "); tento de novo na próxima execução.");
      return;
    }
  }
  props.setProperty("farolVistas", JSON.stringify(vistas.concat(lote).slice(-400)));
  console.log(mensagens.length + " mensagem(ns) enviada(s) ao Farol para conferir.");
}

/** Buscas preparadas pelo Farol, guardadas por 3 horas. */
function buscasDoFarol() {
  const cache = CacheService.getScriptCache();
  const guardadas = cache.get("farolBuscas");
  if (guardadas) return JSON.parse(guardadas);
  const resposta = falarComFarol("/busca", { method: "get" });
  if (resposta.getResponseCode() !== 200) {
    console.warn("O Farol não respondeu agora (" + resposta.getResponseCode() + "); tento de novo na próxima execução.");
    return [];
  }
  const buscas = JSON.parse(resposta.getContentText()).buscas || [];
  cache.put("farolBuscas", JSON.stringify(buscas), 3 * 60 * 60);
  return buscas;
}

function falarComFarol(caminho, opcoes) {
  opcoes.headers = { Authorization: "Bearer " + FAROL_TOKEN };
  opcoes.muteHttpExceptions = true;
  const resposta = UrlFetchApp.fetch(FAROL_URL + caminho, opcoes);
  const codigo = resposta.getResponseCode();
  if (codigo === 401 || codigo === 403) throw new Error("O Farol recusou o acesso: " + resposta.getContentText());
  return resposta;
}

function cabecalho(mensagem, nome) {
  const achado = (mensagem.payload.headers || []).find(function (h) {
    return h.name.toLowerCase() === nome.toLowerCase();
  });
  return achado ? achado.value.slice(0, 1000) : "";
}

/** Começo do texto da mensagem, sem anexos nem imagens. */
function textoDe(payload) {
  let simples = "";
  let html = "";
  (function andar(parte) {
    if (!parte) return;
    if (parte.body && parte.body.data && !parte.filename) {
      if (parte.mimeType === "text/plain") simples += emTexto(parte.body.data) + "\\n";
      if (parte.mimeType === "text/html") html += emTexto(parte.body.data);
    }
    (parte.parts || []).forEach(andar);
  })(payload);
  if (simples.trim().length < 80 && html) {
    simples = html
      .replace(/<(head|style|script|title)\\b[\\s\\S]*?<\\/\\1\\s*>/gi, " ")
      .replace(/\\s+/g, " ")
      .replace(/<br\\s*\\/?>/gi, "\\n")
      .replace(/<\\/(p|div|tr|li|h[1-6]|table)\\s*>/gi, "\\n\\n")
      .replace(/<[^>]+>/g, " ");
  }
  return simples.replace(/[ \\t]+/g, " ").replace(/\\n\\s*\\n\\s*/g, "\\n\\n").trim().slice(0, ${SCRIPT_TEXT_MAX});
}

function emTexto(dados) {
  const bytes = typeof dados === "string" ? Utilities.base64DecodeWebSafe(dados) : dados;
  const texto = Utilities.newBlob(bytes).getDataAsString("UTF-8");
  return texto.indexOf("\\uFFFD") < 0 ? texto : Utilities.newBlob(bytes).getDataAsString("ISO-8859-1");
}

function instalarFarol() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "lerRespostas") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("lerRespostas").timeBased().everyMinutes(15).create();
  lerRespostas();
}
`;
}
