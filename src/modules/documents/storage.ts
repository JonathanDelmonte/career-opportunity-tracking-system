import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db";
import { env, type StorageDriverName } from "@/lib/env";
import { currentKeyId, decryptBuffer, DecryptionError, encryptBuffer, encryptedBufferKeyId } from "@/lib/crypto";

/**
 * Armazenamento de arquivos, sempre criptografado (AES-256-GCM) antes de sair da aplicação.
 *
 * Drivers:
 *  - "local": disco (STORAGE_DIR). Padrão em servidor próprio e em desenvolvimento.
 *  - "database": tabela StoredFile no PostgreSQL. Padrão na Vercel, que não tem disco permanente.
 *
 * Um driver compatível com S3 (R2, MinIO, Supabase) pode entrar depois sem alterar o domínio.
 */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** O arquivo está cifrado com uma chave que não é a atual (rotação pendente)? */
  needsRewrap(key: string): Promise<boolean>;
  /** Recifra o arquivo com a chave atual. */
  rewrap(key: string): Promise<void>;
}

export class StoredFileNotFoundError extends Error {}

const KEY_RE = /^[a-f0-9-]{36}$/;

function assertKey(key: string) {
  if (!KEY_RE.test(key)) throw new Error("Chave de armazenamento inválida");
}

const aad = (key: string) => `storage:${key}`;

function keyIdOf(blob: Buffer): string {
  const id = encryptedBufferKeyId(blob);
  if (!id) throw new DecryptionError("Arquivo criptografado inválido");
  return id;
}

class LocalEncryptedStorage implements StorageDriver {
  private root() {
    return path.resolve(env().STORAGE_DIR);
  }
  private file(key: string) {
    assertKey(key);
    return path.join(this.root(), key.slice(0, 2), `${key}.bin`);
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true, mode: 0o700 });
    // Grava em arquivo temporário e renomeia: uma falha no meio nunca deixa o arquivo pela metade.
    const tmp = `${f}.${randomUUID()}.tmp`;
    await writeFile(tmp, encryptBuffer(data, aad(key)), { mode: 0o600 });
    await rename(tmp, f);
  }
  async get(key: string) {
    return decryptBuffer(await readFile(this.file(key)), aad(key));
  }
  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }
  async needsRewrap(key: string) {
    return keyIdOf(await readFile(this.file(key))) !== currentKeyId();
  }
  async rewrap(key: string) {
    await this.put(key, await this.get(key));
  }
}

class DatabaseEncryptedStorage implements StorageDriver {
  private async raw(key: string): Promise<Buffer> {
    assertKey(key);
    const row = await prisma.storedFile.findUnique({ where: { key }, select: { data: true } });
    if (!row) throw new StoredFileNotFoundError("Arquivo não encontrado no armazenamento.");
    return Buffer.from(row.data);
  }
  async put(key: string, data: Buffer) {
    assertKey(key);
    // Cópia num Uint8Array próprio: é o tipo que o Prisma espera para colunas bytea.
    const blob = new Uint8Array(encryptBuffer(data, aad(key)));
    // upsert numa única instrução: a troca do conteúdo (inclusive na rotação de chave) é atômica.
    await prisma.storedFile.upsert({
      where: { key },
      create: { key, data: blob, sizeBytes: blob.length },
      update: { data: blob, sizeBytes: blob.length },
    });
  }
  async get(key: string) {
    return decryptBuffer(await this.raw(key), aad(key));
  }
  async delete(key: string) {
    assertKey(key);
    await prisma.storedFile.deleteMany({ where: { key } });
  }
  async needsRewrap(key: string) {
    return keyIdOf(await this.raw(key)) !== currentKeyId();
  }
  async rewrap(key: string) {
    await this.put(key, await this.get(key));
  }
}

let driver: { name: StorageDriverName; impl: StorageDriver } | null = null;

export function storage(): StorageDriver {
  const name = env().STORAGE_DRIVER;
  if (driver?.name !== name) {
    driver = { name, impl: name === "database" ? new DatabaseEncryptedStorage() : new LocalEncryptedStorage() };
  }
  return driver.impl;
}

export function newStorageKey(): string {
  return randomUUID();
}
