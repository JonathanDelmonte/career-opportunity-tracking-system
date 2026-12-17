import { Secret, TOTP } from "otpauth";
import { randomBytes } from "node:crypto";
import { hmac, safeEqual } from "@/lib/crypto";

const ISSUER = "Farol";
const PERIOD = 30;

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

export function generateRecoveryCodes(count = 8): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomCode(10);
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return { codes, hashes: codes.map((c) => hmac(`recovery:${normalizeRecovery(c)}`)) };
}

/** Retorna a lista restante se o código for válido (uso único), ou null. */
export function consumeRecoveryCode(hashes: string[], code: string): string[] | null {
  const h = hmac(`recovery:${normalizeRecovery(code)}`);
  const idx = hashes.findIndex((x) => safeEqual(x, h));
  if (idx === -1) return null;
  return hashes.filter((_, i) => i !== idx);
}
