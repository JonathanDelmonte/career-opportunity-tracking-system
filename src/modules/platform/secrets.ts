import "server-only";
import { prisma } from "@/lib/db";
import { decryptField, encryptField } from "@/lib/crypto";
import { platformSecretContext } from "./secret-context";

/** Segredos que a própria instalação cria e guarda criptografados: ninguém precisa configurar nada. */

export async function readSecret(key: string, now = new Date()): Promise<string | null> {
  const row = await prisma.platformSecret.findUnique({ where: { key } });
  if (!row || (row.expiresAt && row.expiresAt <= now)) return null;
  return decryptField(row.valueEnc, platformSecretContext(key));
}

/** Devolve o segredo, criando na primeira vez. Se duas execuções criarem juntas, as duas usam o que ficou no banco. */
export async function ensureSecret(key: string, create: () => string): Promise<string> {
  const existing = await readSecret(key);
  if (existing) return existing;
  await prisma.platformSecret.createMany({ data: [{ key, valueEnc: encryptField(create(), platformSecretContext(key)) }], skipDuplicates: true });
  return (await readSecret(key))!;
}

export async function saveSecret(key: string, value: string, expiresAt: Date): Promise<void> {
  const data = { valueEnc: encryptField(value, platformSecretContext(key)), expiresAt };
  await prisma.platformSecret.upsert({ where: { key }, create: { key, ...data }, update: data });
}
