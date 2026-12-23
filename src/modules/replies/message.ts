import { decodeEntities, tidyText } from "@/modules/sources/text";

/** Uma mensagem recebida, já no formato que o reconhecimento lê. */
export interface IncomingMessage {
  /** Identificação da mensagem (cabeçalho Message-ID ou o número dado pelo serviço). */
  id: string;
  /** "Nome <endereço>". */
  from: string;
  replyTo?: string | null;
  subject: string;
  receivedAt: Date;
  text: string;
  /** Conferência feita pelo servidor que recebeu (cabeçalho Authentication-Results). */
  authentication?: string | null;
  spam?: boolean;
  /** Página da mensagem no serviço de e-mail. */
  url?: string | null;
}

export interface Address {
  name: string;
  address: string;
  /** Domínio inteiro ("mail.acme.com"). */
  domain: string;
}

/** Assuntos e nomes com acento viajam codificados ("=?UTF-8?Q?Sele=C3=A7=C3=A3o?="). */
export function decodeWords(value: string): string {
  return value
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(/=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi, (whole, charset: string, mode: string, body: string) => {
      const bytes = /b/i.test(mode) ? Buffer.from(body, "base64") : Buffer.from(body.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1");
      if (/^utf-?8$/i.test(charset)) return bytes.toString("utf8");
      return /^(iso-8859-1|iso-8859-15|windows-1252|us-ascii)$/i.test(charset) ? bytes.toString("latin1") : whole;
    });
}

/** Lê "Acme Talentos <no-reply@acme.com>". Nulo quando não há endereço. */
export function parseAddress(raw: string | null | undefined): Address | null {
  if (!raw) return null;
  const value = decodeWords(raw).replace(/\s+/g, " ").trim();
  const m = /<([^<>\s]+@[^<>\s]+)>/.exec(value) ?? /([^\s<>"',;:]+@[^\s<>"',;:]+)/.exec(value);
  const address = m?.[1]?.toLowerCase().replace(/[.,;]+$/, "");
  const domain = address?.split("@").pop();
  if (!address || !domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return null;
  const name = value
    .slice(0, m!.index)
    .replace(/^["'\s]+|["'\s(<]+$/g, "")
    .replace(/\\"/g, '"');
  return { name: name.toLowerCase() === address ? "" : name, address, domain };
}

const QUOTE_START = [
  /^\s*>/m,
  /^\s*-{2,}\s*(?:original message|mensagem original|mensaje original|message d'origine|messaggio originale|urspr[üu]ngliche nachricht|forwarded message|mensagem encaminhada)/im,
  // "Em ter., 5 de jan. de 2027 às 10:12, Fulano <a@b.com> escreveu:" — o endereço pode cair na linha de baixo.
  /^\s*(?:em|on|el|le|il|am)\b[^\n]{0,200}(?:\n[^\n]{0,200}){0,2}?\b(?:escreveu|wrote|escribi[óo]|a [ée]crit|ha scritto|schrieb)\s*:/im,
  // Cabeçalho do Outlook, no lugar da citação.
  /^\s*_{10,}\s*$/m,
  /^\s*\*?(?:de|from|von|da)\s*:\*?\s[^\n]+\n\s*\*?(?:enviad[oa](?: em)?|sent|data|date|gesendet|inviato|envoy[ée]|enviado el)\s*:/im,
];

/** O que a pessoa escreveu antes, citado embaixo da resposta, não é resposta da empresa. */
export function withoutQuote(text: string): string {
  let end = text.length;
  for (const re of QUOTE_START) {
    const at = text.search(re);
    // Uma citação logo no começo é uma mensagem encaminhada: aí o conteúdo é ela.
    if (at > 0 && text.slice(0, at).trim().length >= 15) end = Math.min(end, at);
  }
  return text.slice(0, end).trim();
}

export const TEXT_MAX = 6_000;

/** Texto limpo: sem entidades, sem endereços compridos no meio das frases e com as quebras em ordem. */
export function cleanText(raw: string): string {
  return tidyText(decodeEntities(raw).replace(/\[image:[^\]]*\]/gi, " ")).slice(0, TEXT_MAX);
}

const aligned = (domain: string, other: string) => domain === other || domain.endsWith(`.${other}`) || other.endsWith(`.${domain}`);

/** Resultado da conferência do remetente feita por quem recebeu: nulo quando não dá para dizer. */
export function senderVerified(header: string | null | undefined, domain: string): boolean | null {
  if (!header) return null;
  const h = header.toLowerCase();
  const dmarc = /\bdmarc=(\w+)/.exec(h)?.[1];
  if (dmarc === "pass" || dmarc === "bestguesspass") return true;
  if (dmarc === "fail") return false;
  // Sem DMARC no domínio, vale a assinatura ou o servidor autorizado por ele mesmo.
  const signed = [...h.matchAll(/\bdkim=pass\b[^;]*?\bheader\.[di]=[^\s;@]*@?([a-z0-9.-]+)/g), ...h.matchAll(/\bspf=pass\b[^;]*?\bsmtp\.mailfrom=(?:[^\s;@]*@)?([a-z0-9.-]+)/g)];
  if (signed.some((m) => aligned(domain, m[1]!))) return true;
  return /\b(?:spf|dkim)=fail\b/.test(h) ? false : null;
}

const HEADER_LINE = /^\s*\*?(de|from|von|da|remetente|assunto|subject|asunto|objet|oggetto|betreff|para|to|an|a|cc|data|date|enviad[oa](?: em)?|sent|gesendet|responder para|reply-to)\s*:\*?\s*(.*)$/i;

/** E-mail colado pela pessoa: separa as linhas "De:" e "Assunto:", quando vieram junto. */
export function parsePasted(raw: string): { from: string; subject: string; text: string } {
  const lines = raw.replace(/\r\n?/g, "\n").trim().split("\n");
  let from = "";
  let subject = "";
  let i = 0;
  for (; i < lines.length && i < 12; i++) {
    const line = lines[i]!;
    if (!line.trim()) {
      if (from || subject) break;
      continue;
    }
    const m = HEADER_LINE.exec(line);
    if (!m) break;
    const key = m[1]!.toLowerCase();
    if (/^(de|from|von|da|remetente)$/.test(key)) from ||= m[2]!.trim();
    else if (/^(assunto|subject|asunto|objet|oggetto|betreff)$/.test(key)) subject ||= m[2]!.trim();
  }
  const text = cleanText(lines.slice(i).join("\n"));
  return { from: decodeWords(from).slice(0, 300), subject: decodeWords(subject).slice(0, 300), text };
}
