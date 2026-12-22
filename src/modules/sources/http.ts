import { SourceError } from "./types";

/**
 * Cliente HTTP dos conectores. Identificação genérica (sem dados da pessoa ou do projeto),
 * tempo limite, limite de tamanho da resposta e tradução de erros para o histórico.
 */

export const USER_AGENT = "Farol/0.2 (busca de vagas)";
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_BYTES = 15 * 1024 * 1024;

export interface HttpOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Uma nova tentativa em falhas de rede e erros 5xx (padrão: sim para GET). */
  retry?: boolean;
  /** A chamada leva uma chave de API: uma recusa costuma ser dela. */
  keyed?: boolean;
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > maxBytes) throw new SourceError(`Resposta grande demais (${declared} bytes).`, "invalid_response", res.status);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new SourceError("Resposta grande demais.", "invalid_response", res.status);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function errorFor(status: number, label: string, keyed: boolean): SourceError {
  if (status === 429) return new SourceError(`${label}: limite de consultas da fonte atingido (HTTP 429).`, "rate_limited", status);
  if (status === 401 || status === 403) return new SourceError(`${label}: acesso recusado (HTTP ${status}).${keyed ? " Confira a chave de API." : ""}`, "auth", status);
  if (status === 404) return new SourceError(`${label}: não encontrado (HTTP 404).`, "not_found", status);
  if (status >= 500) return new SourceError(`${label}: fonte indisponível no momento (HTTP ${status}).`, "unavailable", status);
  return new SourceError(`${label}: resposta inesperada (HTTP ${status}).`, "invalid_response", status);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Busca texto de uma URL pública. Lança SourceError com mensagem pronta para o histórico. */
export async function fetchText(url: string, label: string, opts: HttpOptions = {}): Promise<{ status: number; text: string }> {
  const method = opts.method ?? "GET";
  const attempts = (opts.retry ?? method === "GET") ? 2 : 1;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: { "user-agent": USER_AGENT, accept: "application/json", ...opts.headers },
        body: opts.body,
        redirect: "follow",
        cache: "no-store",
        signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        const err = errorFor(res.status, label, opts.keyed ?? false);
        if (err.kind === "unavailable" && attempt < attempts) {
          lastError = err;
          await sleep(1500);
          continue;
        }
        throw err;
      }
      return { status: res.status, text: await readLimited(res, opts.maxBytes ?? DEFAULT_MAX_BYTES) };
    } catch (err) {
      if (err instanceof SourceError) throw err;
      lastError = err;
      if (attempt < attempts) {
        await sleep(1500);
        continue;
      }
    }
  }
  const e = lastError as { name?: string } | undefined;
  if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new SourceError(`${label}: a fonte demorou demais para responder.`, "timeout");
  throw new SourceError(`${label}: falha de conexão com a fonte.`, "unavailable");
}

/** Busca e interpreta JSON. */
export async function fetchJson<T = unknown>(url: string, label: string, opts: HttpOptions = {}): Promise<T> {
  const { text } = await fetchText(url, label, opts);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SourceError(`${label}: resposta em formato inesperado.`, "invalid_response");
  }
}
