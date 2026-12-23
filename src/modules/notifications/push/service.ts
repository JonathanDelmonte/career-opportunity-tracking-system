import "server-only";
import { z } from "zod";
import { decryptField, encryptField, sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { ensureSecret, readSecret, saveSecret } from "@/modules/platform/secrets";
import { pushDeviceContext } from "../crypto-context";
import { NoticeError, type SendOutcome } from "../errors";
import { encryptPayload, generateVapidKeys, MAX_PLAINTEXT, validPushKeys, vapidToken, type PushKeys, type VapidKeys } from "./crypto";

/** Aparelhos que recebem avisos pelo navegador e o envio a cada serviço de entrega. */

/**
 * O endereço de entrega vem do navegador, então o servidor só fala com os serviços que os navegadores usam:
 * Chrome e outros (Google), Firefox (Mozilla), Safari (Apple) e Edge (Microsoft).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];

const MAX_DEVICES = 20;
const TIMEOUT_MS = 12_000;

interface Subscription extends PushKeys {
  endpoint: string;
}

/** Origem do serviço de entrega, ou nulo se o endereço não for de um serviço conhecido. */
export function pushOrigin(endpoint: string): string | null {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (env().PUSH_EXTRA_ORIGIN && url.origin === new URL(env().PUSH_EXTRA_ORIGIN!).origin) return url.origin;
  const known = url.protocol === "https:" && !url.port && !url.username && !url.password && PUSH_HOSTS.some((h) => h.test(url.hostname));
  return known ? url.origin : null;
}

const VAPID = "vapid";
const vapidKeys = async (): Promise<VapidKeys> => JSON.parse(await ensureSecret(VAPID, () => JSON.stringify(generateVapidKeys()))) as VapidKeys;

/** Chave pública que o navegador usa para aceitar só os avisos deste Farol. */
export const pushPublicKey = async (): Promise<string> => (await vapidKeys()).publicKey;

const TOKEN_HOURS = 12;

/**
 * Identificação para um serviço. A Apple pede para não trocá-la mais de uma vez por hora, e cada rodada do
 * agendador é um processo novo: por isso ela fica no banco até perto de vencer.
 */
async function authorization(origin: string, now: Date): Promise<string> {
  const keys = await vapidKeys();
  const name = `${VAPID}:${origin}`;
  let token = await readSecret(name, now);
  if (!token) {
    const expiresAt = new Date(now.getTime() + TOKEN_HOURS * 3_600_000);
    const app = env().APP_URL;
    // Endereço de contato de quem envia, que a norma pede: o do próprio Farol.
    token = vapidToken(keys, { audience: origin, subject: app.startsWith("https://") ? new URL(app).origin : "mailto:farol@example.com", expiresAt });
    await saveSecret(name, token, new Date(expiresAt.getTime() - 3_600_000));
  }
  return `vapid t=${token}, k=${keys.publicKey}`;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Caminho dentro do Farol. */
  url: string;
  /** Um aviso com a mesma marca substitui o anterior no aparelho. */
  tag?: string;
  urgent: boolean;
  /** Por quanto tempo o serviço guarda o aviso de um aparelho desligado. */
  ttlSeconds: number;
}

/** Corta o texto para caber no limite do Web Push, sem partir uma letra ao meio. */
function payloadOf(message: PushMessage): Buffer {
  const build = (body: string) => Buffer.from(JSON.stringify({ title: message.title, body, url: message.url, tag: message.tag }), "utf8");
  let body = message.body;
  let data = build(body);
  while (data.length > MAX_PLAINTEXT && body) {
    body = `${[...body].slice(0, Math.max(0, Math.floor([...body].length * 0.8) - 1)).join("")}…`;
    if (body === "…") body = "";
    data = build(body);
  }
  return data;
}

async function post(subscription: Subscription, message: PushMessage, now: Date): Promise<SendOutcome> {
  const origin = pushOrigin(subscription.endpoint);
  if (!origin) return { kind: "gone", message: "O endereço deste aparelho não é de um serviço de avisos conhecido." };
  let res: Response;
  try {
    res = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        Authorization: await authorization(origin, now),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(message.ttlSeconds),
        Urgency: message.urgent ? "high" : "normal",
      },
      body: new Uint8Array(encryptPayload(payloadOf(message), subscription)),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { kind: "retry", message: "O serviço de avisos do navegador não respondeu." };
  }
  if (res.ok) return { kind: "ok" };
  const reason = (await res.text().catch(() => "")).slice(0, 300);
  // Aparelho desligado, permissão retirada ou chaves trocadas: só ligando de novo.
  if (res.status === 404 || res.status === 410 || (res.status >= 400 && res.status < 404 && /VapidPkHashMismatch|do not correspond|UnauthorizedRegistration/i.test(reason)))
    return { kind: "gone", message: "O aparelho não aceita mais avisos." };
  if (res.status === 429 || res.status >= 500) return { kind: "retry", message: `O serviço de avisos pediu para esperar (HTTP ${res.status}).` };
  return { kind: "refused", message: `O serviço de avisos recusou o envio (HTTP ${res.status}).` };
}

const deviceRow = { id: true, userId: true, label: true, subscriptionEnc: true } as const;
type DeviceRow = { id: string; userId: string; label: string; subscriptionEnc: string };

async function sendToDevice(device: DeviceRow, message: PushMessage, now: Date): Promise<SendOutcome> {
  const outcome = await post(JSON.parse(decryptField(device.subscriptionEnc, pushDeviceContext(device.userId))) as Subscription, message, now);
  if (outcome.kind === "gone") await prisma.pushDevice.deleteMany({ where: { id: device.id } });
  else await prisma.pushDevice.updateMany({ where: { id: device.id }, data: outcome.kind === "ok" ? { lastSentAt: now, lastError: null } : { lastError: outcome.message } });
  return outcome;
}

/** Manda a todos os aparelhos da conta. Basta um receber; os que não existem mais saem da lista e são devolvidos. */
export async function sendPush(userId: string, message: PushMessage, now = new Date()): Promise<{ outcome: SendOutcome; lost: string[] }> {
  const devices = await prisma.pushDevice.findMany({ where: { userId }, select: deviceRow });
  const results = await Promise.all(devices.map(async (d) => ({ label: d.label, outcome: await sendToDevice(d, message, now) })));
  const lost = results.filter((r) => r.outcome.kind === "gone").map((r) => r.label);
  const best = (["ok", "retry", "refused"] as const).map((k) => results.find((r) => r.outcome.kind === k)?.outcome).find(Boolean);
  return { outcome: best ?? { kind: "gone", message: "Nenhum aparelho com avisos ligados." }, lost };
}

// ───── Aparelhos ─────

export const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}={0,2}$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{20,30}={0,2}$/),
  label: z.string().trim().min(1).max(60),
});

export const listDevices = (userId: string) =>
  prisma.pushDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true, label: true, endpointHash: true, lastSentAt: true, lastError: true, createdAt: true } });

export async function addDevice(userId: string, input: z.output<typeof subscriptionSchema>, meta: RequestMeta): Promise<void> {
  const origin = pushOrigin(input.endpoint);
  if (!origin || !validPushKeys(input)) throw new NoticeError("Este navegador usa um serviço de avisos que o Farol não conhece.");
  const endpointHash = sha256Hex(input.endpoint);
  const others = await prisma.pushDevice.count({ where: { userId, endpointHash: { not: endpointHash } } });
  if (others >= MAX_DEVICES) throw new NoticeError(`Cada conta tem até ${MAX_DEVICES} aparelhos. Tire um da lista para ligar este.`);
  const { endpoint, p256dh, auth, label } = input;
  const data = {
    // O mesmo navegador pode ter trocado de conta: os avisos vão para quem está usando agora.
    userId,
    label,
    service: new URL(origin).hostname,
    subscriptionEnc: encryptField(JSON.stringify({ endpoint, p256dh, auth } satisfies Subscription), pushDeviceContext(userId)),
    lastError: null,
  };
  const device = await prisma.pushDevice.upsert({ where: { endpointHash }, create: { endpointHash, ...data }, update: data });
  await audit({ action: "notice.device.add", userId, entityType: "pushDevice", entityId: device.id, metadata: { service: data.service }, ...meta });
}

export async function removeDevice(userId: string, where: { id: string } | { endpoint: string }, meta: RequestMeta): Promise<boolean> {
  const device = await prisma.pushDevice.findFirst({ where: { userId, ...("id" in where ? where : { endpointHash: sha256Hex(where.endpoint) }) }, select: { id: true } });
  if (!device) return false;
  await prisma.pushDevice.deleteMany({ where: { id: device.id } });
  await audit({ action: "notice.device.remove", userId, entityType: "pushDevice", entityId: device.id, ...meta });
  return true;
}

export async function testDevice(userId: string, id: string): Promise<SendOutcome> {
  const device = await prisma.pushDevice.findFirst({ where: { id, userId }, select: deviceRow });
  if (!device) throw new NoticeError("Este aparelho não está mais na lista.");
  return sendToDevice(
    device,
    { title: "Farol: teste de aviso", body: "Funcionou. É assim que os avisos chegam neste aparelho.", url: "/configuracoes/notificacoes", tag: "teste", urgent: true, ttlSeconds: 600 },
    new Date(),
  );
}
