import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";

/**
 * Serviços de aviso de mentira para os testes: um navegador que recebe Web Push (e só aceita o que consegue
 * descriptografar, com a assinatura certa) e a API de bots do Telegram.
 */

const b = (s: string) => Buffer.from(s, "base64url");

export interface FakeDevice {
  subscription: { endpoint: string; p256dh: string; auth: string; label: string };
  received: { title: string; body: string; url: string; tag?: string }[];
  headers: Headers[];
  /** Resposta do serviço de entrega; 201 aceita. */
  status: number;
}

export function fakeDevice(label = "Chrome no Android", endpoint = `https://fcm.googleapis.com/fcm/send/${randomBytes(12).toString("hex")}`): FakeDevice & { accept: (init: RequestInit) => Response } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const device = {
    subscription: { endpoint, p256dh: ecdh.getPublicKey("base64url"), auth: auth.toString("base64url"), label },
    received: [] as FakeDevice["received"],
    headers: [] as Headers[],
    status: 201,
    accept(init: RequestInit): Response {
      const headers = new Headers(init.headers);
      const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(headers.get("authorization") ?? "") ?? [];
      const [head, payload, signature] = (token ?? "").split(".");
      const point = b(key ?? "");
      const jwk = { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") };
      if (!verify("sha256", Buffer.from(`${head}.${payload}`), { key: createPublicKey({ format: "jwk", key: jwk }), dsaEncoding: "ieee-p1363" }, b(signature ?? ""))) return new Response("assinatura", { status: 403 });
      const claims = JSON.parse(b(payload!).toString()) as { aud: string; exp: number };
      const now = Date.now() / 1000;
      if (claims.aud !== new URL(endpoint).origin || claims.exp <= now || claims.exp > now + 86_400) return new Response("identificação", { status: 403 });
      if (!headers.get("ttl") || headers.get("content-encoding") !== "aes128gcm") return new Response("cabeçalhos", { status: 400 });
      device.headers.push(headers);
      if (device.status !== 201) return new Response("", { status: device.status });

      const body = Buffer.from(init.body as Uint8Array);
      if (body.length > 4096) return new Response("", { status: 413 });
      const senderEnd = 21 + body[20]!;
      const sender = body.subarray(21, senderEnd);
      const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(sender), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), sender]), 32));
      const derive = (info: string, size: number) => Buffer.from(hkdfSync("sha256", ikm, body.subarray(0, 16), `Content-Encoding: ${info}\0`, size));
      const d = createDecipheriv("aes-128-gcm", derive("aes128gcm", 16), derive("nonce", 12));
      d.setAuthTag(body.subarray(-16));
      const text = Buffer.concat([d.update(body.subarray(senderEnd, -16)), d.final()]);
      device.received.push(JSON.parse(text.subarray(0, -1).toString("utf8")) as FakeDevice["received"][number]);
      return new Response(null, { status: 201 });
    },
  };
  return device;
}

export const BOT_TOKEN = "123456789:AAExemploDeTokenQueNaoExisteDeVerdade00";

export interface FakeBot {
  sent: { chat_id: number; text: string; parse_mode?: string }[];
  /** Mensagens esperando o getUpdates. */
  updates: { update_id: number; message: { text: string; chat: { id: number; type: string } } }[];
  write: (chatId: number, text: string) => void;
  /** Resposta forçada do sendMessage. */
  refuse: { error_code: number; description: string } | null;
  webhook: boolean;
}

export function fakeBot(): FakeBot {
  let next = 500;
  const bot: FakeBot = {
    sent: [],
    updates: [],
    refuse: null,
    webhook: false,
    write: (chatId, text) => void bot.updates.push({ update_id: next++, message: { text, chat: { id: chatId, type: "private" } } }),
  };
  return bot;
}

export function telegramAnswer(bot: FakeBot, url: URL, params: Record<string, unknown>): Response {
  const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(url.pathname) ?? [];
  const reply = (status: number, body: unknown) => Response.json(body, { status });
  if (token !== BOT_TOKEN) return reply(401, { ok: false, error_code: 401, description: "Unauthorized" });
  if (method === "getMe") return reply(200, { ok: true, result: { id: 123456789, is_bot: true, username: "avisos_da_ana_bot" } });
  if (method === "getUpdates") {
    if (bot.webhook) return reply(409, { ok: false, error_code: 409, description: "Conflict: can't use getUpdates method while webhook is active" });
    // Como no Telegram: pedir a partir de um número confirma e apaga as anteriores.
    bot.updates = bot.updates.filter((u) => u.update_id >= Number(params.offset ?? 0));
    return reply(200, { ok: true, result: bot.updates.slice(0, Number(params.limit)) });
  }
  if (method === "sendMessage") {
    if (bot.refuse) return reply(bot.refuse.error_code, { ok: false, ...bot.refuse });
    bot.sent.push(params as FakeBot["sent"][number]);
    return reply(200, { ok: true, result: { message_id: bot.sent.length } });
  }
  return reply(404, { ok: false, error_code: 404, description: "Not Found" });
}

/** `fetch` que só conhece os aparelhos e o bot dados; o resto vai para `other` ou falha. */
export function channelsFetch(opts: { devices?: ReturnType<typeof fakeDevice>[]; bot?: FakeBot; other?: typeof fetch }): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const device = opts.devices?.find((d) => d.subscription.endpoint === url.href);
    if (device) return device.accept(init ?? {});
    if (opts.bot && url.hostname === "api.telegram.org") return telegramAnswer(opts.bot, url, JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    if (opts.other) return opts.other(input, init);
    throw new Error(`endereço inesperado no teste: ${url.origin}`);
  };
}
