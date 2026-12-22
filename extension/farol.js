import { FAROL_URL } from "./config.js";

/** Conversa com o Farol. Usado pelo painel e pelo serviço em segundo plano; nunca dentro das páginas. */

export { FAROL_URL };
export const VERSION = chrome.runtime.getManifest().version;
export const CONNECT_URL = `${FAROL_URL}/configuracoes/integracoes/extensao`;

/** O código de conexão fica no armazenamento da extensão, fora do alcance das páginas. */
export async function connection() {
  const { token, profile } = await chrome.storage.local.get(["token", "profile"]);
  return token ? { token, profile: profile ?? null } : null;
}

export const saveConnection = (token, profile) => chrome.storage.local.set({ token, profile });

export async function forgetConnection() {
  await chrome.storage.local.remove(["token", "profile"]);
  await chrome.storage.session.clear();
}

export class FarolError extends Error {
  constructor(message, code = "error") {
    super(message);
    this.name = "FarolError";
    this.code = code;
  }
}

/** Chama uma ação do Farol. Conexão desfeita do outro lado apaga o código guardado aqui. */
export async function api(action, body = {}, token = null) {
  const key = token ?? (await connection())?.token;
  if (!key) throw new FarolError("Conecte a extensão ao Farol.", "disconnected");
  let res;
  try {
    res = await fetch(`${FAROL_URL}/api/v1/extensao/${action}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Farol-Extension": VERSION },
      body: JSON.stringify(body),
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new FarolError("Sem resposta do Farol. Confira a internet e tente de novo.", "network");
  }
  const data = await res.json().catch(() => null);
  if (res.ok && data) return data;
  if (data?.code === "disconnected" && !token) await forgetConnection();
  throw new FarolError(data?.error ?? `O Farol respondeu com erro (${res.status}). Tente de novo.`, data?.code ?? "error");
}

// ───── Página aberta ─────

const plain = (value) => JSON.parse(JSON.stringify(value));

/** Carrega o leitor de formulários na aba. Só funciona onde a pessoa deu acesso. */
export async function inject(tabId) {
  const frames = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["page.js"] });
  const fresh = frames.filter((f) => f.result).map((f) => f.frameId);
  if (fresh.length) await chrome.scripting.insertCSS({ target: { tabId, frameIds: fresh }, files: ["page.css"] });
}

/** Chama uma função do leitor em cada quadro da aba (ou só em um). */
export async function onPage(tabId, frameId, method, ...args) {
  const target = frameId === null ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] };
  const results = await chrome.scripting.executeScript({
    target,
    func: async (name, params) => {
      const reader = globalThis.__farol;
      if (!reader) return { missing: true };
      try {
        return { value: await reader[name](...params) };
      } catch (err) {
        return { error: String(err?.message ?? err) };
      }
    },
    args: [method, plain(args)],
  });
  const answers = results.map((r) => ({ frameId: r.frameId, ...(r.result ?? { missing: true }) }));
  if (frameId === null) return answers.filter((a) => a.value !== undefined && a.value !== null).map(({ frameId: id, value }) => ({ frameId: id, value }));
  const [only] = answers;
  if (!only || only.missing) throw new FarolError("A página mudou. Clique em Preencher de novo.", "page");
  if (only.error) throw new FarolError(`Não deu para ler a página: ${only.error}`, "page");
  return only.value;
}

export const send = (message) => chrome.runtime.sendMessage(message);

/** Pede algo ao serviço em segundo plano e devolve a resposta, ou lança o erro dele. */
export async function ask(message) {
  const reply = await send(message);
  if (!reply?.ok) throw new FarolError(reply?.error ?? "A extensão não respondeu. Tente de novo.", reply?.code);
  return reply;
}
