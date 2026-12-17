import { hash, verify } from "@node-rs/argon2";
import { normalizeText } from "@/lib/utils";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./policy";

/**
 * Hash de senhas com Argon2id. Os padrões da biblioteca (m=19456 KiB, t=2, p=1) correspondem
 * à configuração mínima recomendada pela OWASP (Password Storage Cheat Sheet).
 */
export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | null = null;
/** Executa uma verificação "falsa" para igualar o tempo de resposta quando o e-mail não existe. */
export async function verifyDummy(password: string): Promise<void> {
  dummy ??= hash("farol-dummy-password-for-timing");
  await verifyPassword(await dummy, password);
}

export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "./policy";

const COMMON = new Set([
  "1234567890", "12345678910", "0123456789", "qwertyuiop", "password123", "senha12345", "senha123456",
  "iloveyou123", "abcdefghij", "1q2w3e4r5t", "qwerty1234", "admin12345", "brasil1234", "mudar12345",
  "password1234", "1111111111", "aaaaaaaaaa", "asdfghjkl1", "flamengo123", "corinthians", "palmeiras1",
]);

/** Retorna uma mensagem de erro em português, ou null se a senha é aceitável. */
export function passwordProblem(password: string, ctx: { email?: string; name?: string } = {}): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Use no máximo ${PASSWORD_MAX_LENGTH} caracteres.`;
  if (/^(.)\1+$/.test(password)) return "A senha não pode repetir um único caractere.";
  const norm = normalizeText(password);
  if (COMMON.has(norm)) return "Essa senha é muito comum. Escolha outra.";
  const local = ctx.email?.split("@")[0];
  if (local && local.length >= 4 && norm.includes(normalizeText(local))) return "A senha não deve conter seu e-mail.";
  const first = ctx.name?.split(/\s+/)[0];
  if (first && first.length >= 4 && norm.includes(normalizeText(first))) return "A senha não deve conter seu nome.";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (password.length < 14 && classes < 3)
    return "Combine letras maiúsculas, minúsculas, números ou símbolos (ou use uma frase com 14+ caracteres).";
  return null;
}
