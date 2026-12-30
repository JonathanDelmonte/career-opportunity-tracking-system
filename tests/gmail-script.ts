import vm from "node:vm";

/**
 * Gmail de mentira para os scripts que leem as respostas das empresas e os alertas de vagas: as mensagens ficam em
 * memória e a busca entende só o que o Farol usa (grupos "{a b}" e "(a OR b)", from:, subject:, frases e newer_than:).
 */

export interface FakeMessage {
  id: string;
  threadId?: string;
  from: string;
  replyTo?: string;
  subject: string;
  at: Date;
  text?: string;
  html?: string;
  labels?: string[];
  authentication?: string;
  /** Corpo como lista de bytes, como o Apps Script às vezes devolve. */
  asBytes?: boolean;
  charset?: "utf8" | "latin1";
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const contains = (text: string, words: string) => ` ${fold(text)} `.includes(` ${fold(words)} `);

/** Separa a busca em termos: `from:x`, `from:(x OR y)`, `"frase"`, `{grupo}`, `-termo`. */
function terms(query: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (const c of query) {
    if (c === '"') quoted = !quoted;
    if (!quoted && "{(".includes(c)) depth++;
    if (!quoted && "})".includes(c)) depth--;
    if (c === " " && !quoted && !depth) {
      if (current) out.push(current);
      current = "";
    } else current += c;
  }
  if (quoted || depth) throw new Error(`Busca malformada: ${query}`);
  if (current) out.push(current);
  return out;
}

export function gmailMatches(query: string, m: FakeMessage, now: Date): boolean {
  return terms(query).every((term) => {
    if (term.startsWith("{")) return terms(term.slice(1, -1)).some((t) => gmailMatches(t, m, now));
    if (term === "-from:me") return !m.labels?.includes("SENT");
    const [, field, raw] = /^(?:(from|subject|newer_than):)?(.*)$/.exec(term)!;
    if (raw!.startsWith("(")) return raw!.slice(1, -1).split(" OR ").some((t) => gmailMatches(`${field}:${t}`, m, now));
    const value = raw!.replace(/^"|"$/g, "");
    if (field === "newer_than") return now.getTime() - m.at.getTime() <= Number.parseInt(value, 10) * 86_400_000;
    if (field === "from") return contains(m.from, value);
    if (field === "subject") return contains(m.subject, value);
    return contains(`${m.from} ${m.subject} ${m.text ?? ""} ${(m.html ?? "").replace(/<[^>]+>/g, " ")}`, value);
  });
}

export interface FakeGmail {
  run: (name?: "lerRespostas" | "enviarAlertasAoFarol" | "instalarFarol") => void;
  messages: FakeMessage[];
  properties: Map<string, string>;
  /** Guardado pelo script, com o prazo de cada item. */
  cache: Map<string, { value: string; seconds: number }>;
  triggers: { handler: string; minutes: number }[];
  opened: string[];
  log: string[];
  now: () => Date;
}

type Answer = { status: number; body: string };

export function fakeGmail(source: string, farol: (request: { url: string; method: string; headers: Record<string, string>; payload: string | null }) => Answer, now: () => Date = () => new Date()): FakeGmail {
  const gmail: FakeGmail = { run: () => undefined, messages: [], properties: new Map(), cache: new Map(), triggers: [], opened: [], log: [], now };
  const encode = (text: string, m: FakeMessage) => {
    const bytes = Buffer.from(text, m.charset ?? "utf8");
    return m.asBytes ? [...bytes].map((b) => (b > 127 ? b - 256 : b)) : bytes.toString("base64url");
  };
  const context = vm.createContext({
    // O script dos alertas usa o serviço simples: conversas inteiras, com todas as mensagens.
    GmailApp: {
      search: (query: string, start: number, max: number) => {
        const thread = (m: FakeMessage) => m.threadId ?? m.id;
        const found = gmail.messages.filter((m) => !m.labels?.some((l) => l === "SPAM" || l === "TRASH") && gmailMatches(query, m, gmail.now()));
        return [...new Set(found.map(thread))].slice(start, start + max).map((id) => ({
          getMessages: () =>
            gmail.messages
              .filter((m) => thread(m) === id)
              .map((m) => ({ getDate: () => m.at, getFrom: () => m.from, isInTrash: () => Boolean(m.labels?.includes("TRASH")), getPlainBody: () => m.text ?? "", getBody: () => (gmail.opened.push(m.id), m.html ?? "") })),
        }));
      },
    },
    Gmail: {
      Users: {
        Messages: {
          list: (user: string, options: { q: string; maxResults: number; includeSpamTrash: boolean }) => {
            if (user !== "me") throw new Error("conta errada");
            const found = gmail.messages
              .filter((m) => options.includeSpamTrash || !m.labels?.some((l) => l === "SPAM" || l === "TRASH"))
              .filter((m) => gmailMatches(options.q, m, gmail.now()))
              .sort((a, b) => b.at.getTime() - a.at.getTime())
              .slice(0, options.maxResults);
            // Sem resultado, o Gmail não devolve a lista.
            return found.length ? { messages: found.map((m) => ({ id: m.id, threadId: m.threadId ?? m.id })) } : { resultSizeEstimate: 0 };
          },
          get: (_: string, id: string) => {
            const m = gmail.messages.find((x) => x.id === id)!;
            gmail.opened.push(id);
            const parts = [
              ...(m.text === undefined ? [] : [{ mimeType: "text/plain", filename: "", body: { data: encode(m.text, m) } }]),
              ...(m.html === undefined ? [] : [{ mimeType: "text/html", filename: "", body: { data: encode(m.html, m) } }]),
              { mimeType: "application/pdf", filename: "anexo.pdf", body: { attachmentId: "x", size: 10 } },
            ];
            const headers = Object.entries({ From: m.from, "Reply-To": m.replyTo, Subject: m.subject, "Authentication-Results": m.authentication }).flatMap(([name, value]) => (value === undefined ? [] : [{ name, value }]));
            return { id, threadId: m.threadId ?? id, labelIds: m.labels ?? ["INBOX"], internalDate: String(m.at.getTime()), payload: { mimeType: "multipart/mixed", filename: "", headers, body: { size: 0 }, parts } };
          },
        },
      },
    },
    UrlFetchApp: {
      fetch: (url: string, options: { method: string; headers: Record<string, string>; payload?: string }) => {
        const answer = farol({ url, method: options.method, headers: options.headers, payload: options.payload ?? null });
        return { getResponseCode: () => answer.status, getContentText: () => answer.body };
      },
    },
    ScriptApp: {
      getProjectTriggers: () => gmail.triggers.map((t) => ({ getHandlerFunction: () => t.handler, t })),
      deleteTrigger: ({ t }: { t: FakeGmail["triggers"][number] }) => void gmail.triggers.splice(gmail.triggers.indexOf(t), 1),
      newTrigger: (handler: string) => ({ timeBased: () => ({ everyMinutes: (minutes: number) => ({ create: () => void gmail.triggers.push({ handler, minutes }) }) }) }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => gmail.properties.get(k) ?? null,
        setProperty: (k: string, v: string) => {
          if (Buffer.byteLength(v) > 9 * 1024) throw new Error("Argument too large: value");
          gmail.properties.set(k, v);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => gmail.cache.get(k)?.value ?? null,
        put: (k: string, value: string, seconds: number) => {
          if (Buffer.byteLength(value) > 100 * 1024 || seconds > 21_600) throw new Error("Argument too large");
          gmail.cache.set(k, { value, seconds });
        },
      }),
    },
    Utilities: {
      base64DecodeWebSafe: (s: string) => [...Buffer.from(s, "base64url")].map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes: number[]) => ({ getDataAsString: (charset: string) => Buffer.from(bytes.map((b) => b & 0xff)).toString(charset === "UTF-8" ? "utf8" : "latin1") }),
    },
    console: { log: (m: string) => void gmail.log.push(m), warn: (m: string) => void gmail.log.push(m) },
  });
  vm.runInContext(source, context);
  gmail.run = (name = "lerRespostas") => (vm.runInContext(name, context) as () => void)();
  return gmail;
}
