import { Secret, TOTP } from "otpauth";
import { randomBytes } from "node:crypto";
import { hmacCandidates, safeEqual, sha256Hex } from "@/lib/crypto";

const ISSUER = "Farol";
const PERIOD = 30;

/** Contexto (AAD) do segredo TOTP criptografado: vincula o texto cifrado à conta. */
export function totpSecretContext(userId: string): string {
  return `User.totp:${userId}`;
}

export function newTotpSecret(): string {
  return new Secret({ size: 20 }).base32;
}

function totp(secretBase32: string, label = "conta") {
  return new TOTP({ issuer: ISSUER, label, algorithm: "SHA1", digits: 6, period: PERIOD, secret: Secret.fromBase32(secretBase32) });
}

export function otpauthUri(secretBase32: string, email: string): string {
  return totp(secretBase32, email).toString();
}

/** Valida o código aceitando ±1 janela e rejeitando reutilização (replay) do mesmo passo. */
export function verifyTotp(
  secretBase32: string,
  token: string,
  lastUsedStep: number | null,
  now = Date.now(),
): { ok: true; step: number } | { ok: false } {
  const clean = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return { ok: false };
  const delta = totp(secretBase32).validate({ token: clean, window: 1, timestamp: now });
  if (delta === null) return { ok: false };
  const step = Math.floor(now / 1000 / PERIOD) + delta;
  if (lastUsedStep !== null && step <= lastUsedStep) return { ok: false };
  return { ok: true, step };
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

function normalizeRecovery(code: string) {
  return code.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Maior múltiplo do tamanho do alfabeto que cabe em um byte: bytes acima dele são descartados (sem viés). */
const UNBIASED_LIMIT = 256 - (256 % ALPHABET.length);

function randomCode(length: number): string {
  let out = "";
  while (out.length < length) {
    for (const b of randomBytes(length * 2)) {
      if (b < UNBIASED_LIMIT && out.length < length) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

/**
 * Códigos de recuperação: 16 caracteres (≈79 bits de entropia) em grupos de 4. Com essa entropia,
 * um SHA-256 simples já impede ataques offline, e o hash não depende da MASTER_KEY — os códigos
 * continuam válidos depois de uma rotação de chave.
 */
export function generateRecoveryCodes(count = 8): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomCode(16);
    codes.push(raw.match(/.{4}/g)!.join("-"));
  }
  return { codes, hashes: codes.map(recoveryHash) };
}

const RECOVERY_PREFIX = "sha256:";

function recoveryHash(code: string): string {
  return RECOVERY_PREFIX + sha256Hex(`recovery:${normalizeRecovery(code)}`);
}

/** Hashes no formato antigo (HMAC com a chave mestra), anteriores à troca de formato. */
export function isLegacyRecoveryHash(hash: string): boolean {
  return !hash.startsWith(RECOVERY_PREFIX);
}

/** Retorna a lista restante se o código for válido (uso único), ou null. */
export function consumeRecoveryCode(hashes: string[], code: string): string[] | null {
  const current = recoveryHash(code);
  // Formato antigo: HMAC com a chave atual ou, durante uma rotação, com a anterior.
  const legacy = hmacCandidates(`recovery:${normalizeRecovery(code)}`);
  const idx = hashes.findIndex((x) => (isLegacyRecoveryHash(x) ? legacy.some((h) => safeEqual(x, h)) : safeEqual(x, current)));
  if (idx === -1) return null;
  return hashes.filter((_, i) => i !== idx);
}
