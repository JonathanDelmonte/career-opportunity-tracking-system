import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { fakeAi, type Trouble } from "../fake-ai";
import { fakeGoogleAccount, fakeMicrosoftAccount, type FakeAccount, type FakeMail } from "../fake-calendars";
import { fakeBot, fakeDevice, telegramAnswer } from "../fake-channels";
import { AI_ANSWERS } from "./ai-answers";
import { recordedWeb, type Page } from "./web";

/**
 * Os serviços de fora de um roteiro, todos de mentira: avisos (Web Push e Telegram), Google, Microsoft, provedores
 * de IA e a internet gravada. O roteiro lê o que eles receberam e provoca defeitos pelos comandos /control/<nome>.
 */

const PORT = Number(process.env.PORT);
const ORIGIN = `http://127.0.0.1:${PORT}`;

const bot = fakeBot();
const devices: ReturnType<typeof fakeDevice>[] = [];
const accounts = { google: fakeGoogleAccount(), microsoft: fakeMicrosoftAccount() };
const ai = Object.assign(fakeAi(), { answers: AI_ANSWERS });
const web = recordedWeb();
/** Endereços de fora pedidos pelo Farol, na ordem, e os que ninguém gravou. */
const visits: string[] = [];
const unknown: string[] = [];
/** Demora de cada resposta, em milissegundos, para a tela mostrar o que está em andamento. */
const delay = { ai: 300, web: 50 };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Login de mentira: "Permitir" volta com o código; "Cancelar", com a recusa. */
function loginPage(name: string, account: FakeAccount, url: URL): Response {
  const back = new URL(url.searchParams.get("redirect_uri")!);
  back.searchParams.set("error", "access_denied");
  back.searchParams.set("state", url.searchParams.get("state")!);
  const link = (to: URL, text: string) => `<a href="${to.href.replaceAll("&", "&amp;")}">${text}</a>`;
  const html = `<!doctype html><html lang="pt-BR"><title>${name} de mentira</title><h1>${name} de mentira</h1><p>${url.searchParams.get("scope")}</p>${link(account.signIn(url.href), "Permitir")} ${link(back, "Cancelar")}</html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

interface Incoming {
  method: string;
  headers: Headers;
  body: Buffer;
}

function accountAnswer(url: URL, req: Incoming): Response | Promise<Response> | null {
  const { google, microsoft } = accounts;
  const form = () => new URLSearchParams(req.body.toString());
  const api = (account: FakeAccount) => account.answer(url, { method: req.method, headers: req.headers, body: req.body.toString() || undefined });
  const path = url.pathname;
  if (path === "/o/oauth2/v2/auth") return loginPage("Google", google, url);
  if (path === "/token") return google.token(form());
  if (path === "/revoke") return google.revoke(form());
  if (path.startsWith("/calendar/v3/")) return api(google);
  if (path === "/common/oauth2/v2.0/authorize") return loginPage("Microsoft", microsoft, url);
  if (path === "/common/oauth2/v2.0/token") return microsoft.token(form());
  if (path.startsWith("/v1.0/me/")) return api(microsoft);
  return null;
}

async function outside(url: URL): Promise<Response> {
  visits.push(url.href);
  await wait(delay.web);
  const answer = web.answer(url);
  if (!answer) unknown.push(url.href);
  return answer ?? new Response("Endereço sem resposta gravada.", { status: 404 });
}

/** Roda o script do Gmail que a tela mostra, com uma caixa de mentira, falando com o Farol do roteiro. */
const runGmail = (input: { script: string; messages: unknown[]; run?: string[] }) =>
  new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ["--import", "tsx", fileURLToPath(new URL("gmail.ts", import.meta.url))], (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(JSON.parse(stdout))));
    child.stdin!.end(JSON.stringify(input));
  });

type AccountName = keyof typeof accounts;
type Provider = keyof typeof ai.trouble;

const COMMANDS = {
  state: () => ({
    telegram: bot.sent,
    devices: devices.map((d) => ({ endpoint: d.subscription.endpoint, received: d.received })),
    ai: ai.calls.map((c) => ({ provider: c.provider, path: c.path, agent: c.agent, model: c.body?.model, format: c.body?.response_format, prompt: c.body ? JSON.stringify(c.body.messages) : undefined })),
    visits,
    unknown,
  }),
  /** Um navegador que recebe avisos: devolve a inscrição dele. */
  device: () => {
    const device = fakeDevice("Navegador do teste", `${ORIGIN}/push/${randomBytes(8).toString("hex")}`);
    devices.push(device);
    return device.subscription;
  },
  telegram: (input: { write?: { chat: number; text: string }; refuse?: number | null }) => {
    if (input.write) bot.write(input.write.chat, input.write.text);
    if (input.refuse !== undefined) bot.refuse = input.refuse ? { error_code: input.refuse, description: "Forbidden: bot was blocked by the user" } : null;
    return bot.sent;
  },
  account: (input: { name: AccountName; mail?: (Omit<FakeMail, "at"> & { minutesAgo: number })[]; deleteCalendars?: boolean; revoke?: boolean; deleteEvent?: string }) => {
    const account = accounts[input.name];
    for (const { minutesAgo, ...m } of input.mail ?? []) account.mail.push({ ...m, at: new Date(Date.now() - minutesAgo * 60_000) });
    if (input.deleteCalendars) account.calendars.clear();
    if (input.revoke) {
      account.refresh.clear();
      account.access.clear();
    }
    if (input.deleteEvent) for (const c of account.calendars.values()) for (const e of c.events.values()) if (String(e.body.summary ?? e.body.subject).includes(input.deleteEvent)) e.deleted = true;
    return {
      calendars: [...account.calendars.values()].map((c) => ({ name: c.name, timeZone: c.timeZone, events: account.live(c) })),
      revoked: account.revoked.length,
      calls: account.calls.length,
      opened: account.opened,
    };
  },
  ai: (input: { trouble?: { provider: Provider; kind: Trouble | null }; server?: Partial<typeof ai.server>; delay?: number }) => {
    if (input.trouble?.kind) ai.trouble[input.trouble.provider] = input.trouble.kind;
    else if (input.trouble) delete ai.trouble[input.trouble.provider];
    Object.assign(ai.server, input.server);
    delay.ai = input.delay ?? delay.ai;
    return { server: ai.server, trouble: ai.trouble };
  },
  web: (input: { url?: string; page?: Page; delay?: number }) => {
    if (input.url) web.pages.set(new URL(input.url).href, input.page ?? {});
    delay.web = input.delay ?? delay.web;
    return visits;
  },
  gmail: runGmail,
  /** Mudanças nos dados que um roteiro pede no meio (world/later.ts). */
  prepare: async ({ name, ...input }: { name: string }) => {
    const { LATER } = await import("./world/later");
    if (!(name in LATER)) throw new Error(`Preparação desconhecida: ${name}`);
    return (await LATER[name as keyof typeof LATER](input as never)) as unknown;
  },
};

async function respond(url: URL, req: Incoming): Promise<Response> {
  const command = /^\/control\/(\w+)$/.exec(url.pathname)?.[1];
  if (command) {
    const run = COMMANDS[command as keyof typeof COMMANDS] as ((input: unknown) => unknown) | undefined;
    if (!run) return Response.json({ error: `Comando desconhecido: ${command}` }, { status: 404 });
    return Response.json((await run(req.body.length ? JSON.parse(req.body.toString()) : {})) ?? null);
  }
  if (url.pathname === "/outside") return outside(new URL(url.searchParams.get("url")!));
  if (url.pathname.startsWith("/push/")) return devices.find((d) => d.subscription.endpoint === url.href)?.accept({ headers: req.headers, body: new Uint8Array(req.body) }) ?? new Response("", { status: 410 });
  if (url.pathname.startsWith("/bot")) return telegramAnswer(bot, url, JSON.parse(req.body.toString() || "{}") as Record<string, unknown>);
  const chat = url.pathname.endsWith("/chat/completions");
  if (chat) await wait(delay.ai);
  return (await accountAnswer(url, req)) ?? ai.answer(url, { method: req.method, headers: req.headers, body: chat ? req.body.toString() : undefined }) ?? new Response("", { status: 404 });
}

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const incoming = { method: req.method ?? "GET", headers: new Headers(req.headers as Record<string, string>), body: Buffer.concat(chunks) };
  const out = await respond(new URL(req.url ?? "/", ORIGIN), incoming).catch((err: Error) => (console.error(err), Response.json({ error: err.message }, { status: 500 })));
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(PORT, "127.0.0.1");
