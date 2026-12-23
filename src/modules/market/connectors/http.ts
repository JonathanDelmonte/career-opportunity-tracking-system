import { SourceError } from "@/modules/sources/types";
import { USER_AGENT } from "@/modules/sources/http";

/** Leitura linha a linha de arquivos grandes: só as linhas úteis ficam na memória. */

const MAX_BYTES = 60 * 1024 * 1024;

export interface LinesOptions {
  timeoutMs?: number;
  maxBytes?: number;
}

/** Percorre as linhas de um arquivo de texto público. */
export async function* fetchLines(url: string, label: string, opts: LinesOptions = {}): AsyncGenerator<string> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/csv,text/plain,*/*" }, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000) });
  } catch {
    throw new SourceError(`${label}: a fonte não respondeu a tempo.`, "unavailable");
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => undefined);
    throw new SourceError(`${label}: resposta inesperada (HTTP ${res.status}).`, res.status === 404 ? "not_found" : res.status === 429 ? "rate_limited" : "unavailable", res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const limit = opts.maxBytes ?? MAX_BYTES;
  let total = 0;
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new SourceError(`${label}: arquivo grande demais.`, "invalid_response");
      const parts = (rest + decoder.decode(value, { stream: true })).split("\n");
      rest = parts.pop() ?? "";
      for (const line of parts) yield line.endsWith("\r") ? line.slice(0, -1) : line;
    }
  } catch (err) {
    if (err instanceof SourceError) throw err;
    throw new SourceError(`${label}: a leitura foi interrompida.`, "unavailable");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  rest += decoder.decode();
  if (rest) yield rest;
}
