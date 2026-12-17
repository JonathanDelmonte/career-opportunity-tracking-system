import { access, readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteDocument, DocumentRuleError, readDocument, storeDocument } from "@/modules/documents/service";
import { NotFoundError } from "@/modules/profiles/access";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { META, makeProfile, makeUser, resetDatabase, storedFilePath } from "./helpers";

beforeEach(resetDatabase);

const MARKER = "CONTEUDO-SECRETO-DE-TESTE";
const PDF = Buffer.from(`%PDF-1.4\n% ${MARKER}\n%%EOF\n`, "latin1");

describe("documentos", () => {
  it("guarda o arquivo criptografado e só devolve o original para a conta dona", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);

    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "CERTIFICATE", fileName: "certificado.pdf", data: PDF, meta: META });
    expect(doc).toMatchObject({ name: "certificado.pdf", mimeType: "application/pdf", sizeBytes: PDF.length });

    const onDisk = await readFile(storedFilePath(doc.storageKey));
    expect(onDisk.includes(Buffer.from(MARKER))).toBe(false);
    expect(onDisk.subarray(0, 5).toString("latin1")).not.toBe("%PDF-");

    const { data } = await readDocument(ana, doc.id, META);
    expect(data.equals(PDF)).toBe(true);

    await expect(readDocument(bruno, doc.id, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteDocument(bruno, doc.id, META)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      storeDocument({ userId: bruno, profileId: profile.id, kind: "OTHER", fileName: "x.pdf", data: PDF, meta: META }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await deleteDocument(ana, doc.id, META);
    await expect(access(storedFilePath(doc.storageKey))).rejects.toThrow();
    expect(await prisma.document.count()).toBe(0);
  });

  it("confere o formato pela assinatura do arquivo, não pela extensão", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    await expect(
      storeDocument({
        userId: ana,
        profileId: profile.id,
        kind: "CERTIFICATE",
        fileName: "falso.pdf",
        data: Buffer.from("isto não é um PDF de verdade"),
        meta: META,
      }),
    ).rejects.toBeInstanceOf(DocumentRuleError);
    expect(await prisma.document.count()).toBe(0);
  });

  it("excluir o perfil apaga também os arquivos do armazenamento", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });

    await deleteProfile(ana, profile.id, META);
    await expect(access(storedFilePath(doc.storageKey))).rejects.toThrow();
    expect(await prisma.profile.count()).toBe(0);
    expect(await prisma.document.count()).toBe(0);
  });
});
