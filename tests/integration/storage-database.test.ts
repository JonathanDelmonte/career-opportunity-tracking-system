import { access } from "node:fs/promises";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { DecryptionError, encryptedBufferKeyId, resetKeyCache } from "@/lib/crypto";
import { resetEnvCache } from "@/lib/env";
import { ACCOUNT_DELETE_CONFIRMATION, deleteAccount } from "@/modules/account/service";
import { maxUploadBytes, storageQuotaBytes } from "@/modules/documents/limits";
import { deleteDocument, DocumentRuleError, readDocument, storeDocument } from "@/modules/documents/service";
import { reencryptWithCurrentKey } from "@/modules/platform/key-rotation";
import { NotFoundError } from "@/modules/profiles/access";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { META, PASSWORD, makeProfile, makeUser, resetDatabase, storedFilePath } from "./helpers";

/**
 * Driver "database": os arquivos ficam na tabela StoredFile (hospedagem sem disco permanente,
 * como a Vercel). Mesmas garantias do driver local: conteúdo criptografado, acesso só pela conta
 * dona, exclusão junto com documento, perfil e conta, e rotação da chave mestra.
 */

const ORIGINAL_KEY = process.env.MASTER_KEY!;
const NEW_KEY = Buffer.alloc(32, 7).toString("base64");
const MARKER = "CONTEUDO-SECRETO-NO-BANCO";
const PDF = Buffer.from(`%PDF-1.4\n% ${MARKER}\n%%EOF\n`, "latin1");
const MB = 1024 * 1024;

function setEnv(values: Record<string, string | undefined>) {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  resetEnvCache();
  resetKeyCache();
}

const DEFAULTS = { STORAGE_DRIVER: "database", VERCEL: undefined, MASTER_KEY: ORIGINAL_KEY, MASTER_KEY_PREVIOUS: undefined };

beforeEach(async () => {
  setEnv(DEFAULTS);
  await resetDatabase();
});
afterEach(() => setEnv(DEFAULTS));
afterAll(() => setEnv({ STORAGE_DRIVER: undefined, VERCEL: undefined, MASTER_KEY: ORIGINAL_KEY, MASTER_KEY_PREVIOUS: undefined }));

async function storedBlob(storageKey: string): Promise<Buffer> {
  const row = await prisma.storedFile.findUniqueOrThrow({ where: { key: storageKey } });
  return Buffer.from(row.data);
}

describe("armazenamento de arquivos no banco", () => {
  it("guarda o arquivo criptografado no banco, nunca no disco, e só a conta dona lê", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);

    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "CERTIFICATE", fileName: "certificado.pdf", data: PDF, meta: META });

    const blob = await storedBlob(doc.storageKey);
    expect(blob.includes(Buffer.from(MARKER))).toBe(false);
    expect(blob.subarray(0, 5).toString("latin1")).not.toBe("%PDF-");
    expect(blob.length).toBeGreaterThan(PDF.length);
    await expect(access(storedFilePath(doc.storageKey))).rejects.toThrow();

    expect((await readDocument(ana, doc.id, META)).data.equals(PDF)).toBe(true);
    await expect(readDocument(bruno, doc.id, META)).rejects.toBeInstanceOf(NotFoundError);

    await deleteDocument(ana, doc.id, META);
    expect(await prisma.storedFile.count()).toBe(0);
    expect(await prisma.document.count()).toBe(0);
  });

  it("recusa conteúdo adulterado e conteúdo copiado de outro arquivo", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const a = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    const b = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "b.pdf", data: PDF, meta: META });

    // Um byte alterado no conteúdo cifrado: a autenticação do AES-GCM falha.
    const tampered = await storedBlob(a.storageKey);
    const last = tampered.length - 1;
    tampered.writeUInt8(tampered.readUInt8(last) ^ 0xff, last);
    await prisma.storedFile.update({ where: { key: a.storageKey }, data: { data: new Uint8Array(tampered) } });
    await expect(readDocument(ana, a.id, META)).rejects.toBeInstanceOf(DecryptionError);

    // O conteúdo de "a" (íntegro) gravado na chave de "b": o contexto (AAD) não confere.
    const original = await storedBlob(b.storageKey);
    await prisma.storedFile.update({ where: { key: a.storageKey }, data: { data: new Uint8Array(original) } });
    await expect(readDocument(ana, a.id, META)).rejects.toBeInstanceOf(DecryptionError);
    expect((await readDocument(ana, b.id, META)).data.equals(PDF)).toBe(true);
  });

  it("excluir o perfil ou a conta apaga também os arquivos guardados no banco", async () => {
    const ana = await makeUser("ana@example.com");
    const first = await makeProfile(ana);
    const second = await makeProfile(ana, { label: "Segundo perfil" });
    await storeDocument({ userId: ana, profileId: first.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    await storeDocument({ userId: ana, profileId: second.id, kind: "OTHER", fileName: "b.pdf", data: PDF, meta: META });
    expect(await prisma.storedFile.count()).toBe(2);

    await deleteProfile(ana, first.id, META);
    expect(await prisma.storedFile.count()).toBe(1);

    expect(await deleteAccount(ana, PASSWORD, ACCOUNT_DELETE_CONFIRMATION, META)).toEqual({ ok: true });
    expect(await prisma.storedFile.count()).toBe(0);
    expect(await prisma.document.count()).toBe(0);
  });

  it("a rotação da MASTER_KEY recifra os arquivos guardados no banco", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    const oldKeyId = encryptedBufferKeyId(await storedBlob(doc.storageKey));

    setEnv({ MASTER_KEY: NEW_KEY, MASTER_KEY_PREVIOUS: ORIGINAL_KEY });
    expect((await reencryptWithCurrentKey({ dryRun: true })).files).toMatchObject({ total: 1, pending: 1, reencrypted: 0, failed: [] });
    expect((await reencryptWithCurrentKey({ dryRun: false })).files).toMatchObject({ total: 1, pending: 1, reencrypted: 1, failed: [] });
    expect(encryptedBufferKeyId(await storedBlob(doc.storageKey))).not.toBe(oldKeyId);

    // Sem a chave antiga, o arquivo continua legível.
    setEnv({ MASTER_KEY_PREVIOUS: undefined });
    expect((await readDocument(ana, doc.id, META)).data.equals(PDF)).toBe(true);
    expect(await prisma.storedFile.count()).toBe(1);
  });
});

describe("limites de envio", () => {
  it("na Vercel o banco é o armazenamento padrão e cada arquivo vai até 4 MB", async () => {
    setEnv({ STORAGE_DRIVER: undefined, VERCEL: "1" });
    expect(maxUploadBytes()).toBe(4 * MB);
    expect(storageQuotaBytes()).toBe(100 * MB);

    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const tooBig = Buffer.concat([PDF, Buffer.alloc(4 * MB)]);
    await expect(
      storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "grande.pdf", data: tooBig, meta: META }),
    ).rejects.toThrow(new DocumentRuleError("O arquivo excede o limite de 4 MB."));

    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    expect(await prisma.storedFile.count({ where: { key: doc.storageKey } })).toBe(1);
  });

  it("fora da Vercel, com disco local, o limite é 10 MB por arquivo e 500 MB por conta", () => {
    setEnv({ STORAGE_DRIVER: undefined, VERCEL: undefined });
    expect(maxUploadBytes()).toBe(10 * MB);
    expect(storageQuotaBytes()).toBe(500 * MB);
  });
});
