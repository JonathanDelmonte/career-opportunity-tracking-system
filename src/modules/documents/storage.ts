import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { decryptBuffer, encryptBuffer } from "@/lib/crypto";

/**
 * Armazenamento de arquivos. Nesta fase: disco local, sempre criptografado (AES-256-GCM).
 * A interface permite trocar por um driver S3-compatível (R2, MinIO, Supabase) sem alterar o domínio.
 */
export interface StorageDriver {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

const KEY_RE = /^[a-f0-9-]{36}$/;

class LocalEncryptedStorage implements StorageDriver {
  private root() {
    return path.resolve(env().STORAGE_DIR);
  }
  private file(key: string) {
    if (!KEY_RE.test(key)) throw new Error("Chave de armazenamento inválida");
    return path.join(this.root(), key.slice(0, 2), `${key}.bin`);
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true, mode: 0o700 });
    await writeFile(f, encryptBuffer(data, `storage:${key}`), { mode: 0o600 });
  }
  async get(key: string) {
    return decryptBuffer(await readFile(this.file(key)), `storage:${key}`);
  }
  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }
}

let driver: StorageDriver | null = null;
export function storage(): StorageDriver {
  driver ??= new LocalEncryptedStorage();
  return driver;
}

export function newStorageKey(): string {
  return randomUUID();
}
