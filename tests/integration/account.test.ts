import { access } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { deleteAccount, exportAccountData } from "@/modules/account/service";
import { loginUser } from "@/modules/auth/service";
import { storeDocument } from "@/modules/documents/service";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { META, PASSWORD, makeProfile, makeUser, personalInput, resetDatabase, storedFilePath } from "./helpers";

beforeEach(resetDatabase);

const PDF = Buffer.from("%PDF-1.4\n% arquivo de teste\n%%EOF\n", "latin1");

describe("exportação de dados (LGPD)", () => {
  it("entrega os dados do titular já legíveis, sem senha nem segredos", async () => {
    const ana = await makeUser("ana@example.com");
    const profile = await makeProfile(ana);
    await updatePersonal(ana, profile.id, personalInput(), META);

    const data = await exportAccountData(ana, META);
    expect(data.format).toBe("farol-export/1");
    expect(data.account.email).toBe("ana@example.com");
    expect(data.profiles).toHaveLength(1);
    const [exported] = data.profiles;
    expect(exported?.personal).toMatchObject({ fullName: "Ana Beatriz Teste", phone: "(31) 98888-7777" });
    expect(exported?.resumes).toHaveLength(1);

    const json = JSON.stringify(data);
    for (const forbidden of ["passwordHash", "$argon2id$", "phoneEnc", "contactEmailEnc", "totpSecretEnc", "totpRecoveryCodes"]) {
      expect(json).not.toContain(forbidden);
    }
    expect(await prisma.auditLog.count({ where: { userId: ana, action: "account.export" } })).toBe(1);
  });
});

describe("exclusão da conta (LGPD)", () => {
  it("exige senha e confirmação, apaga tudo da conta e deixa só um registro anônimo", async () => {
    const ana = await makeUser("ana@example.com");
    const bruno = await makeUser("bruno@example.com");
    const profile = await makeProfile(ana);
    const doc = await storeDocument({ userId: ana, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    expect((await loginUser({ email: "ana@example.com", password: PASSWORD }, META)).ok).toBe(true);

    expect(await deleteAccount(ana, "senha errada aqui", "EXCLUIR", META)).toMatchObject({ ok: false, field: "password" });
    expect(await deleteAccount(ana, PASSWORD, "apagar", META)).toMatchObject({ ok: false, field: "confirmation" });
    expect(await prisma.user.count()).toBe(2);

    expect(await deleteAccount(ana, PASSWORD, "excluir", META)).toEqual({ ok: true });

    expect(await prisma.user.findUnique({ where: { id: ana } })).toBeNull();
    expect(await prisma.profile.count()).toBe(0);
    expect(await prisma.resume.count()).toBe(0);
    expect(await prisma.personalInformation.count()).toBe(0);
    expect(await prisma.document.count()).toBe(0);
    expect(await prisma.session.count({ where: { userId: ana } })).toBe(0);
    expect(await prisma.notification.count({ where: { userId: ana } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { userId: ana } })).toBe(0);
    await expect(access(storedFilePath(doc.storageKey))).rejects.toThrow();

    const record = await prisma.auditLog.findFirstOrThrow({ where: { action: "account.delete" } });
    expect(record).toMatchObject({ userId: null, profileId: null, ipAddress: null, userAgent: null });

    // A outra conta continua intacta.
    expect(await prisma.user.findUnique({ where: { id: bruno } })).not.toBeNull();
  });
});
