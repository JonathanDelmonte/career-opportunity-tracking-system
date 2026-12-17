import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "./env";

/**
 * Criptografia de dados sensíveis.
 *
 * Uma única MASTER_KEY (32 bytes) gera, via HKDF-SHA256, chaves independentes para:
 *  - campos do banco (AES-256-GCM, com AAD vinculando o texto cifrado ao registro/campo);
 *  - arquivos armazenados (AES-256-GCM);
 *  - HMAC (identificadores pseudonimizados, ex.: e-mail em tentativas de login).
 *
 * Formato de campo:  v1.<keyId>.<iv>.<tag>.<ciphertext>  (base64url)
 * Formato de arquivo: "FAROL1" | keyId(8) | iv(12) | tag(16) | ciphertext
 *
 * Rotação: defina a nova chave em MASTER_KEY e a antiga em MASTER_KEY_PREVIOUS; leituras
 * aceitam ambas e gravações usam sempre a atual.
 */

type KeySet = { id: string; field: Buffer; file: Buffer; hmac: Buffer };

const SALT = Buffer.from("farol/v1");
const FILE_MAGIC = Buffer.from("FAROL1");

export class DecryptionError extends Error {
  constructor(message = "Não foi possível descriptografar o dado") {
    super(message);
    this.name = "DecryptionError";
  }
}

function derive(master: Buffer): KeySet {
  const sub = (info: string) => Buffer.from(hkdfSync("sha256", master, SALT, info, 32));
  return {
    id: createHash("sha256").update(master).digest("hex").slice(0, 8),
    field: sub("field-encryption"),
    file: sub("file-encryption"),
    hmac: sub("hmac"),
  };
}

let keyCache: { current: KeySet; previous?: KeySet } | null = null;

function keys() {
  if (keyCache) return keyCache;
  const e = env();
  keyCache = {
    current: derive(Buffer.from(e.MASTER_KEY, "base64")),
    previous: e.MASTER_KEY_PREVIOUS ? derive(Buffer.from(e.MASTER_KEY_PREVIOUS, "base64")) : undefined,
  };
  return keyCache;
}

function keyById(id: string): KeySet {
  const k = keys();
  if (k.current.id === id) return k.current;
  if (k.previous?.id === id) return k.previous;
  throw new DecryptionError("Chave de criptografia desconhecida (verifique MASTER_KEY / MASTER_KEY_PREVIOUS)");
}

/** Apenas para testes. */
export function resetKeyCache() {
  keyCache = null;
}

export function encryptField(plaintext: string, context: string): string {
  const k = keys().current;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k.field, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", k.id, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptField(payload: string, context: string): string {
  const parts = payload.split(".");
  if (parts.length !== 5 || parts[0] !== "v1") throw new DecryptionError("Formato de dado criptografado inválido");
  const [, keyId, ivB64, tagB64, ctB64] = parts as [string, string, string, string, string];
  const k = keyById(keyId);
  try {
    const decipher = createDecipheriv("aes-256-gcm", k.field, Buffer.from(ivB64, "base64url"));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new DecryptionError();
  }
}

export function encryptOptional(value: string | null | undefined, context: string): string | null {
  if (value === null || value === undefined || value === "") return null;
  return encryptField(value, context);
}

export function decryptOptional(payload: string | null | undefined, context: string): string | null {
  if (!payload) return null;
  return decryptField(payload, context);
}

/** Identificador (8 hex) da chave atual. */
export function currentKeyId(): string {
  return keys().current.id;
}

/** Identificador da chave com que um arquivo foi cifrado, ou null se o formato for inválido. */
export function encryptedBufferKeyId(blob: Buffer): string | null {
  if (blob.length < 42 || !blob.subarray(0, 6).equals(FILE_MAGIC)) return null;
  return blob.subarray(6, 14).toString("ascii");
}

/** Indica se um campo foi cifrado com uma chave que não é a atual (útil em rotação). */
export function isEncryptedWithPreviousKey(payload: string): boolean {
  const keyId = payload.split(".")[1];
  return keyId !== undefined && keyId !== keys().current.id;
}

export function encryptBuffer(data: Buffer, context: string): Buffer {
  const k = keys().current;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k.file, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([FILE_MAGIC, Buffer.from(k.id, "ascii"), iv, cipher.getAuthTag(), ct]);
}

export function decryptBuffer(blob: Buffer, context: string): Buffer {
  if (blob.length < 42 || !blob.subarray(0, 6).equals(FILE_MAGIC)) throw new DecryptionError("Arquivo criptografado inválido");
  const k = keyById(blob.subarray(6, 14).toString("ascii"));
  try {
    const decipher = createDecipheriv("aes-256-gcm", k.file, blob.subarray(14, 26));
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(blob.subarray(26, 42));
    return Buffer.concat([decipher.update(blob.subarray(42)), decipher.final()]);
  } catch {
    throw new DecryptionError();
  }
}

/** HMAC-SHA256 (hex) com a chave derivada — para pseudonimizar identificadores. */
export function hmac(value: string): string {
  return createHmac("sha256", keys().current.hmac).update(value, "utf8").digest("hex");
}

/**
 * HMACs do valor com a chave atual e, durante uma rotação, também com a anterior. Use para
 * VERIFICAR valores guardados como HMAC (ex.: códigos de recuperação), que não podem ser
 * recalculados sem o valor original.
 */
export function hmacCandidates(value: string): string[] {
  const k = keys();
  const digest = (key: Buffer) => createHmac("sha256", key).update(value, "utf8").digest("hex");
  return k.previous ? [digest(k.current.hmac), digest(k.previous.hmac)] : [digest(k.current.hmac)];
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
