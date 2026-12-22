/**
 * Script do Google Apps Script que a pessoa instala na própria conta do Google para enviar as
 * candidaturas aprovadas. Ele só usa o serviço de envio (permissão "enviar e-mails como você"): não
 * consegue ler a caixa de entrada. Cada pedido vem assinado com um segredo que só o script e o Farol têm.
 */

export const EMAIL_SCRIPT_VERSION = 1;
/** Um pedido assinado vale por 10 minutos. */
export const REQUEST_TTL_MS = 10 * 60_000;

export function emailScript(secret: string): string {
  return `/**
 * Farol — envio de candidaturas pelo seu Gmail.
 *
 * Só envia os e-mails que você aprovar no Farol. A permissão pedida é a de enviar e-mails em seu nome:
 * este script não lê, não apaga e não procura nada na sua caixa de entrada.
 *
 * Para instalar: Implantar › Nova implantação › App da Web › Executar como "Eu" › Quem pode acessar
 * "Qualquer pessoa". Copie o endereço que termina em /exec e cole no Farol.
 * Para parar: Implantar › Gerenciar implantações › Arquivar, ou desative no Farol.
 */

// Assinatura dos pedidos. Quem não tem este segredo não consegue enviar nada por aqui: não compartilhe.
const FAROL_SEGREDO = ${JSON.stringify(secret)};
const VERSAO = ${EMAIL_SCRIPT_VERSION};
const VALIDADE_MS = ${REQUEST_TTL_MS};

function doPost(e) {
  try {
    const envelope = JSON.parse(e.postData.contents);
    if (typeof envelope.dados !== "string" || typeof envelope.assinatura !== "string") return responder({ ok: false, erro: "formato" });
    const bytes = Utilities.computeHmacSha256Signature(envelope.dados, FAROL_SEGREDO, Utilities.Charset.UTF_8);
    if (!iguais(Utilities.base64Encode(bytes), envelope.assinatura)) return responder({ ok: false, erro: "assinatura" });
    const pedido = JSON.parse(envelope.dados);
    if (Math.abs(Date.now() - Number(pedido.quando)) > VALIDADE_MS) return responder({ ok: false, erro: "horario" });
    if (pedido.acao === "conferir") return responder({ ok: true, versao: VERSAO, restantes: MailApp.getRemainingDailyQuota() });
    if (pedido.acao === "enviar") return responder(enviar(pedido));
    return responder({ ok: false, erro: "acao" });
  } catch (erro) {
    return responder({ ok: false, erro: "falha", detalhe: String((erro && erro.message) || erro).slice(0, 300) });
  }
}

/** Envia uma vez só: um pedido repetido com o mesmo número devolve o resultado do primeiro. */
function enviar(pedido) {
  const trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    const registro = PropertiesService.getScriptProperties();
    const chave = "envio:" + pedido.id;
    const anterior = registro.getProperty(chave);
    if (anterior === "enviando") return { ok: false, erro: "incerto" };
    if (anterior) return { ok: true, repetido: true, enviadoEm: Number(anterior), restantes: MailApp.getRemainingDailyQuota() };
    if (MailApp.getRemainingDailyQuota() < 1) return { ok: false, erro: "cota" };
    registro.setProperty(chave, "enviando");
    try {
      const opcoes = {
        attachments: (pedido.anexos || []).map(function (a) {
          return Utilities.newBlob(Utilities.base64Decode(a.base64), a.tipo, a.nome);
        }),
      };
      if (pedido.nome) opcoes.name = pedido.nome;
      if (pedido.responderPara) opcoes.replyTo = pedido.responderPara;
      MailApp.sendEmail(pedido.para, pedido.assunto, pedido.texto, opcoes);
    } catch (erro) {
      registro.deleteProperty(chave);
      return { ok: false, erro: "envio", detalhe: String((erro && erro.message) || erro).slice(0, 300) };
    }
    const agora = Date.now();
    registro.setProperty(chave, String(agora));
    limpar(registro, agora);
    return { ok: true, enviadoEm: agora, restantes: MailApp.getRemainingDailyQuota() };
  } finally {
    trava.releaseLock();
  }
}

/** Esquece os envios com mais de 60 dias. */
function limpar(registro, agora) {
  const todos = registro.getProperties();
  Object.keys(todos).forEach(function (chave) {
    if (chave.indexOf("envio:") === 0 && Number(todos[chave]) && agora - Number(todos[chave]) > 60 * 86400000) registro.deleteProperty(chave);
  });
}

/** Compara as assinaturas sem parar na primeira diferença. */
function iguais(a, b) {
  if (a.length !== b.length) return false;
  let diferenca = 0;
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diferenca === 0;
}

function responder(corpo) {
  return ContentService.createTextOutput(JSON.stringify(corpo)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
