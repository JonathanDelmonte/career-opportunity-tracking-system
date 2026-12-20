import { access, readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteDocument, DocumentRuleError, readDocument, storeDocument, updateDocument } from "@/modules/documents/service";
import { NotFoundError } from "@/modules/profiles/access";
import { deleteProfile } from "@/modules/profiles/profile-service";
import { META, makeProfile, makeUser, resetDatabase, storedFilePath } from "./helpers";

beforeEach(resetDatabase);

const MARKER = "CONTEUDO-SECRETO-DE-TESTE";
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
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

  it("guarda com o nome que a pessoa deu, e deixa mudar nome, tipo e observação", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const { id: profileId } = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId, kind: "CERTIFICATE", fileName: "scan001.pdf", name: " Acessibilidade na Web v2.0 ", data: PDF, meta: META });
    expect(doc.name).toBe("Acessibilidade na Web v2.0.pdf");
    const now = () => prisma.document.findUniqueOrThrow({ where: { id: doc.id } });

    await updateDocument(ana, doc.id, { name: "", kind: "OTHER", notes: "  40 horas  " }, META);
    expect(await now()).toMatchObject({ name: "Acessibilidade na Web v2.0.pdf", kind: "OTHER", notes: "40 horas", storageKey: doc.storageKey });
    await updateDocument(ana, doc.id, { name: "Curso de acessibilidade", kind: "CERTIFICATE", notes: " " }, META);
    expect(await now()).toMatchObject({ name: "Curso de acessibilidade.pdf", kind: "CERTIFICATE", notes: null });

    await expect(updateDocument(bruno, doc.id, { name: "Meu", kind: "OTHER" }, META)).rejects.toBeInstanceOf(NotFoundError);
    expect((await now()).name).toBe("Curso de acessibilidade.pdf");
  });

  it("não deixa trocar para um tipo que não aceita o formato do arquivo", async () => {
    const ana = await makeUser("ana@example.com");
    const { id: profileId } = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId, kind: "CERTIFICATE", fileName: "foto.png", data: PNG, meta: META });
    await expect(updateDocument(ana, doc.id, { name: "", kind: "COVER_LETTER" }, META)).rejects.toBeInstanceOf(DocumentRuleError);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: doc.id } })).kind).toBe("CERTIFICATE");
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
