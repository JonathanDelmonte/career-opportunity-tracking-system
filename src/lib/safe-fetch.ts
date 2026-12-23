import "server-only";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import zlib from "node:zlib";
import { USER_AGENT } from "@/modules/sources/http";

/**
 * Leitura de uma página ou de um calendário a pedido da pessoa (registrar uma vaga ou um evento por link,
 * acompanhar uma agenda .ics), protegida contra SSRF: só http/https nas portas padrão, nenhum endereço
 * interno (checado na conexão, o que também barra DNS rebinding), redirecionamentos revalidados, tempo e
 * tamanho limitados.
 */

export class SafeFetchError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid_url" | "blocked" | "timeout" | "too_large" | "not_html" | "gone" | "http" | "network",
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  PRIVATE.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  // Sem regra para ::ffff:0:0/96: o BlockList confere IPv4 também contra as regras IPv6 (como
  // ::ffff:a.b.c.d), então essa regra bloquearia todo IPv4. IPv4 mapeado em IPv6 já cai nas regras IPv4.
  ["64:ff9b::", 96], // NAT64
  ["100::", 64],
  ["2001::", 32], // Teredo
  ["2001:db8::", 32],
  ["2002::", 16], // 6to4
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE.addSubnet(net, prefix, "ipv6");

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return PRIVATE.check(address, "ipv4");
  if (family === 6) return PRIVATE.check(address, "ipv6");
  return true;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** `lookup` da conexão: resolve e recusa se qualquer endereço for interno. */
function safeLookup(hostname: string, options: { all?: boolean; family?: number }, callback: LookupCallback) {
  dnsLookup(hostname, { family: options.family ?? 0, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) {
      const blocked = Object.assign(new Error("endereço interno bloqueado"), { code: "EBLOCKED" }) as NodeJS.ErrnoException;
      return callback(blocked, "");
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

function parseWebUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError("Endereço inválido.", "invalid_url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SafeFetchError("Só endereços http:// ou https://.", "invalid_url");
  if (url.username || url.password) throw new SafeFetchError("Endereços com usuário e senha não são aceitos.", "invalid_url");
  return url;
}

const hostName = (url: URL) => url.hostname.replace(/^\[|\]$/g, "").toLowerCase();

function isInternalHost(host: string): boolean {
  return !host || /(^|\.)(localhost|local|internal)$/.test(host) || (isIP(host) > 0 && isBlockedAddress(host));
}

/** Confere o endereço antes de qualquer conexão. */
export function checkPublicUrl(raw: string): URL {
  const url = parseWebUrl(raw);
  if (url.port && url.port !== "80" && url.port !== "443") throw new SafeFetchError("Só as portas padrão (80 e 443) são aceitas.", "invalid_url");
  const host = hostName(url);
  if (isInternalHost(host)) throw new SafeFetchError("Endereço interno não é aceito.", "blocked");
  if (!isIP(host) && !host.includes(".")) throw new SafeFetchError("Endereço inválido.", "invalid_url");
  return url;
}

const INTERNAL_ADDRESS = "Endereço interno não liberado nesta instalação.";

/**
 * Endereço de um servidor da própria pessoa (modelo de IA local). Os internos só valem se quem administra a
 * instalação os liberou, como "localhost:11434"; os da internet precisam de HTTPS, porque o pedido leva a chave
 * e dados do perfil.
 */
export function checkServerUrl(raw: string, trusted: readonly string[]): URL {
  const url = parseWebUrl(raw);
  if (trusted.includes(url.host)) return url;
  const host = hostName(url);
  if (isInternalHost(host) || !host.includes(".")) throw new SafeFetchError(INTERNAL_ADDRESS, "blocked");
  if (url.protocol !== "https:") throw new SafeFetchError("Use um endereço https://: o pedido leva dados do seu perfil.", "invalid_url");
  return checkPublicUrl(raw);
}

const SERVER_MAX_BYTES = 8 * 1024 * 1024;

/**
 * `fetch` para o servidor da pessoa: nunca segue redirecionamento e, fora dos endereços liberados, confere na
 * conexão que o nome não aponta para dentro da rede. Usa `http`/`https` porque o fetch do Node desiste depois
 * de 5 minutos sem resposta, e um modelo local pode levar mais que isso.
 */
export function serverFetch(trusted: readonly string[]): typeof fetch {
  return async (input, init = {}) => {
    const url = checkServerUrl(input instanceof Request ? input.url : String(input), trusted);
    const body = typeof init.body === "string" ? Buffer.from(init.body) : undefined;
    const headers = Object.fromEntries(new Headers(init.headers));
    if (body) headers["content-length"] = String(body.length);
    const lookup = trusted.includes(url.host) ? undefined : (safeLookup as unknown as typeof dnsLookup);
    return new Promise<Response>((resolve, reject) => {
      const refuse = (message: string, kind: SafeFetchError["kind"]) => reject(new SafeFetchError(message, kind));
      const req = (url.protocol === "https:" ? https : http).request(url, { method: init.method ?? "GET", headers, lookup, signal: init.signal ?? undefined }, (res) => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.destroy();
          return refuse("O endereço redireciona para outro lugar. Informe o endereço final.", "http");
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > SERVER_MAX_BYTES) {
            res.destroy();
            return refuse("A resposta do servidor é grande demais.", "too_large");
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const received = new Headers();
          for (const [name, value] of Object.entries(res.headers)) if (value !== undefined) received.set(name, String(value));
          resolve(new Response(status === 204 ? null : Buffer.concat(chunks), { status, headers: received }));
        });
        res.on("error", reject);
      });
      req.on("error", (err: NodeJS.ErrnoException) => (err.code === "EBLOCKED" ? refuse(INTERNAL_ADDRESS, "blocked") : reject(err)));
      req.end(body);
    });
  };
}

interface Hop {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer | null;
}

/** O que se espera encontrar no endereço. */
interface Expected {
  accept: string;
  allows: (contentType: string) => boolean;
  /** Mensagem quando o conteúdo é de outro tipo. */
  wrongType: string;
  gone: string;
}

const HTML: Expected = {
  accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
  allows: (type) => type.includes("html") || type.includes("xml"),
  wrongType: "O endereço não leva a uma página (é um arquivo ou outro tipo de conteúdo).",
  gone: "A página não existe mais.",
};

const CALENDAR: Expected = {
  accept: "text/calendar, text/plain;q=0.8, */*;q=0.1",
  // Muitos servidores enviam o .ics como texto simples ou arquivo genérico; o conteúdo é conferido depois.
  allows: (type) => type.includes("calendar") || type.includes("text/plain") || type.includes("octet-stream") || type.includes("force-download"),
  wrongType: "O endereço não devolveu um calendário (.ics).",
  gone: "O calendário não existe mais nesse endereço.",
};

function requestOnce(url: URL, opts: { maxBytes: number; deadline: number; expected: Expected }): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const remaining = opts.deadline - Date.now();
    if (remaining <= 0) return reject(new SafeFetchError("A página demorou demais para responder.", "timeout"));
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(
      url,
      {
        method: "GET",
        lookup: safeLookup as unknown as typeof dnsLookup,
        headers: {
          "user-agent": USER_AGENT,
          accept: opts.expected.accept,
          "accept-language": "pt-BR,pt;q=0.9,en;q=0.8",
          "accept-encoding": "gzip, deflate, br",
        },
        timeout: remaining,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          return resolve({ status, headers: res.headers, body: null });
        }
        if (status !== 200) {
          res.resume();
          return resolve({ status, headers: res.headers, body: null });
        }
        const type = String(res.headers["content-type"] ?? "").toLowerCase();
        if (type && !opts.expected.allows(type)) {
          res.destroy();
          return reject(new SafeFetchError(opts.expected.wrongType, "not_html"));
        }
        const declared = Number(res.headers["content-length"] ?? 0);
        if (declared > opts.maxBytes * 4) {
          res.destroy();
          return reject(new SafeFetchError("A página é grande demais para ser lida.", "too_large"));
        }
        const encoding = String(res.headers["content-encoding"] ?? "").toLowerCase();
        const stream =
          encoding === "gzip" || encoding === "x-gzip"
            ? res.pipe(zlib.createGunzip())
            : encoding === "br"
              ? res.pipe(zlib.createBrotliDecompress())
              : encoding === "deflate"
                ? res.pipe(zlib.createInflate())
                : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          // Limite sobre o conteúdo já descompactado (protege contra "bombas" de compressão).
          if (size > opts.maxBytes) {
            req.destroy();
            stream.destroy();
            reject(new SafeFetchError("A página é grande demais para ser lida.", "too_large"));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks) }));
        stream.on("error", () => reject(new SafeFetchError("Não foi possível ler a página.", "network")));
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new SafeFetchError("A página demorou demais para responder.", "timeout"));
    });
    req.on("error", (err: NodeJS.ErrnoException) => {
      if (err instanceof SafeFetchError) return reject(err);
      if (err.code === "EBLOCKED") return reject(new SafeFetchError("Endereço interno não é aceito.", "blocked"));
      if (err.code === "ENOTFOUND" || err.code === "EAI_AGAIN") return reject(new SafeFetchError("Esse site não foi encontrado.", "network"));
      reject(new SafeFetchError("Não foi possível acessar a página.", "network"));
    });
    req.end();
  });
}

function charsetOf(headers: http.IncomingHttpHeaders, head: Buffer): string {
  const fromHeader = /charset=["']?([\w-]+)/i.exec(String(headers["content-type"] ?? ""))?.[1];
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head.toString("latin1"))?.[1];
  const label = (fromHeader ?? fromMeta ?? "utf-8").toLowerCase();
  try {
    new TextDecoder(label);
    return label;
  } catch {
    return "utf-8";
  }
}

interface FetchLimits {
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
}

async function safeFetch(raw: string, expected: Expected, opts: FetchLimits): Promise<{ url: string; text: string }> {
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  let url = checkPublicUrl(raw);
  for (let hop = 0; hop <= (opts.maxRedirects ?? 4); hop++) {
    const res = await requestOnce(url, { maxBytes, deadline, expected });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.location;
      if (!location) throw new SafeFetchError("A página redirecionou sem destino.", "http");
      url = checkPublicUrl(new URL(location, url).toString());
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new SafeFetchError(expected.gone, "gone");
    if (res.status === 401 || res.status === 403) throw new SafeFetchError("O site não permite a leitura desta página sem login.", "http");
    if (res.status !== 200 || !res.body) throw new SafeFetchError(`O site respondeu com erro (${res.status}).`, "http");
    const text = new TextDecoder(charsetOf(res.headers, res.body.subarray(0, 2048))).decode(res.body);
    return { url: url.toString(), text };
  }
  throw new SafeFetchError("Redirecionamentos demais.", "http");
}

/** Lê uma página HTML pública. Devolve o endereço final (depois dos redirecionamentos) e o HTML. */
export async function safeFetchHtml(raw: string, opts: FetchLimits = {}): Promise<{ url: string; html: string }> {
  const { url, text } = await safeFetch(raw, HTML, opts);
  return { url, html: text };
}

/** Lê um calendário .ics de um endereço informado pela pessoa. */
export function safeFetchCalendar(raw: string, opts: FetchLimits = {}): Promise<{ url: string; text: string }> {
  // "webcal://" é o https dos aplicativos de calendário.
  return safeFetch(raw.trim().replace(/^webcals?:\/\//i, "https://"), CALENDAR, { maxBytes: 5 * 1024 * 1024, timeoutMs: 20_000, ...opts });
}

const ROBOTS: Expected = { accept: "text/plain, */*;q=0.1", allows: () => true, wrongType: "", gone: "" };

/** Texto do robots.txt do site; null quando não existe ou não pôde ser lido. */
export async function safeFetchRobots(origin: string): Promise<string | null> {
  try {
    return (await safeFetch(new URL("/robots.txt", origin).toString(), ROBOTS, { maxBytes: 256 * 1024, timeoutMs: 6_000 })).text;
  } catch {
    return null;
  }
}
