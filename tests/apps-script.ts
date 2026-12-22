import { createHmac } from "node:crypto";
import vm from "node:vm";

/** Conta do Google de mentira: roda o script gerado pelo Farol com os serviços do Apps Script simulados. */

export interface SentMail {
  to: string;
  subject: string;
  body: string;
  options: { name?: string; replyTo?: string; attachments: { data: Buffer; type: string; name: string }[] };
}

export interface FakeGoogle {
  /** Executa doPost com o corpo recebido e devolve o JSON de resposta. */
  post: (contents: string) => Record<string, unknown>;
  sent: SentMail[];
  properties: Map<string, string>;
  quota: number;
  /** Próximo envio lança este erro, depois de o e-mail sair ou antes. */
  fail: string | null;
}

export function fakeGoogle(source: string): FakeGoogle {
  const google: FakeGoogle = { post: () => ({}), sent: [], properties: new Map(), quota: 100, fail: null };
  const properties = {
    getProperty: (k: string) => google.properties.get(k) ?? null,
    setProperty: (k: string, v: string) => void google.properties.set(k, String(v)),
    deleteProperty: (k: string) => void google.properties.delete(k),
    getProperties: () => Object.fromEntries(google.properties),
  };
  const context = vm.createContext({
    Utilities: {
      Charset: { UTF_8: "utf8" },
      // O Apps Script devolve bytes com sinal.
      computeHmacSha256Signature: (value: string, key: string) => [...createHmac("sha256", key).update(value, "utf8").digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (bytes: number[]) => Buffer.from(bytes.map((b) => b & 0xff)).toString("base64"),
      base64Decode: (s: string) => [...Buffer.from(s, "base64")],
      newBlob: (data: number[], type: string, name: string) => ({ data: Buffer.from(data), type, name }),
    },
    MailApp: {
      getRemainingDailyQuota: () => google.quota,
      sendEmail: (to: string, subject: string, body: string, options: SentMail["options"]) => {
        if (google.fail) throw new Error(google.fail);
        google.quota--;
        google.sent.push({ to, subject, body, options });
      },
    },
    PropertiesService: { getScriptProperties: () => properties },
    LockService: { getScriptLock: () => ({ waitLock: () => undefined, releaseLock: () => undefined }) },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (text: string) => {
        const output = { text, setMimeType: () => output };
        return output;
      },
    },
    Date,
    JSON,
    Math,
    Number,
    String,
    Object,
  });
  vm.runInContext(source, context);
  google.post = (contents) => JSON.parse((vm.runInContext("doPost", context) as (e: unknown) => { text: string })({ postData: { contents } }).text) as Record<string, unknown>;
  return google;
}

export const SCRIPT_URL = `https://script.google.com/macros/s/${"A".repeat(40)}/exec`;

/** `fetch` que entrega o pedido ao script e responde pelo redirecionamento do Google. */
export function googleFetch(google: FakeGoogle, opts: { dropReply?: () => boolean } = {}): typeof fetch {
  const replies = new Map<string, string>();
  let n = 0;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === SCRIPT_URL) {
      const reply = JSON.stringify(google.post(String(init?.body)));
      const target = `https://script.googleusercontent.com/macros/echo?user_content_key=${++n}`;
      replies.set(target, reply);
      return new Response(null, { status: 302, headers: { location: target } });
    }
    const reply = replies.get(url);
    if (!reply) throw new Error(`fetch inesperado: ${url}`);
    if (opts.dropReply?.()) throw new TypeError("conexão perdida");
    return new Response(reply, { headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}
