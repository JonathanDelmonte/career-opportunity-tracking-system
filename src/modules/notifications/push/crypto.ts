import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

/**
 * Web Push sem biblioteca: o texto vai criptografado de ponta a ponta até o navegador (RFC 8291, sobre o
 * formato aes128gcm da RFC 8188), e o Farol se identifica ao serviço de entrega com um par de chaves da
 * instalação (VAPID, RFC 8292). O Google, a Apple, a Mozilla ou a Microsoft só veem o destino e o tamanho.
 */

const b64 = (data: Buffer | string) => Buffer.from(data as string).toString("base64url");
const CURVE = "prime256v1";

export interface PushKeys {
  /** Chave pública do navegador (P-256, 65 bytes) e segredo de autenticação (16 bytes), em base64url. */
  p256dh: string;
  auth: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/** As chaves têm o formato certo? Um ponto fora da curva é recusado aqui, e não no meio do envio. */
export function validPushKeys(keys: PushKeys): boolean {
  const [point, auth] = [Buffer.from(keys.p256dh, "base64url"), Buffer.from(keys.auth, "base64url")];
  if (point.length !== 65 || point[0] !== 4 || auth.length !== 16) return false;
  try {
    const ecdh = createECDH(CURVE);
    ecdh.generateKeys();
    ecdh.computeSecret(point);
    return true;
  } catch {
    return false;
  }
}

/** Tamanho máximo do corpo que todo serviço de entrega precisa aceitar. */
export const MAX_BODY = 4096;
const OVERHEAD = 16 + 4 + 1 + 65 + 1 + 16;
export const MAX_PLAINTEXT = MAX_BODY - OVERHEAD;

/** `fixed` existe só para o teste com os valores publicados na RFC. */
export function encryptPayload(plaintext: Buffer, keys: PushKeys, fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  if (plaintext.length > MAX_PLAINTEXT) throw new RangeError("aviso grande demais para o Web Push");
  const receiver = Buffer.from(keys.p256dh, "base64url");
  const ecdh = createECDH(CURVE);
  if (fixed) ecdh.setPrivateKey(fixed.privateKey);
  else ecdh.generateKeys();
  const sender = ecdh.getPublicKey();
  const salt = fixed?.salt ?? randomBytes(16);

  const info = Buffer.concat([Buffer.from("WebPush: info\0"), receiver, sender]);
  const ikm = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(receiver), Buffer.from(keys.auth, "base64url"), info, 32));
  const key = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12));

  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  // 0x02 marca o último (e único) bloco.
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header);
  header.writeUInt32BE(MAX_BODY, 16);
  header[20] = sender.length;
  return Buffer.concat([header, sender, body]);
}

export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH(CURVE);
  ecdh.generateKeys();
  // A chave privada pode vir com zeros à esquerda cortados.
  const secret = ecdh.getPrivateKey();
  return { publicKey: b64(ecdh.getPublicKey()), privateKey: b64(Buffer.concat([Buffer.alloc(32 - secret.length), secret])) };
}

/** Identificação do Farol para um serviço de entrega, válida até `expiresAt` (no máximo 24 horas). */
export function vapidToken(keys: VapidKeys, claims: { audience: string; subject: string; expiresAt: Date }): string {
  const point = Buffer.from(keys.publicKey, "base64url");
  const key = createPrivateKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)), d: keys.privateKey },
  });
  const payload = { aud: claims.audience, exp: Math.floor(claims.expiresAt.getTime() / 1000), sub: claims.subject };
  const unsigned = `${b64(JSON.stringify({ typ: "JWT", alg: "ES256" }))}.${b64(JSON.stringify(payload))}`;
  return `${unsigned}.${b64(sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }))}`;
}
