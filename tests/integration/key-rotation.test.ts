import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Secret, TOTP } from "otpauth";
import { prisma } from "@/lib/db";
import { encryptedBufferKeyId, resetKeyCache } from "@/lib/crypto";
import { resetEnvCache } from "@/lib/env";
import { beginTotpEnrollment, confirmTotpEnrollment, loginUser, verifySecondFactor } from "@/modules/auth/service";
import { sessionIdFromToken } from "@/modules/auth/session-store";
import { readDocument, storeDocument } from "@/modules/documents/service";
import { loadAiCredentials, saveAiCredential } from "@/modules/ai/credentials";
import { reencryptWithCurrentKey } from "@/modules/platform/key-rotation";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { updatePersonal } from "@/modules/profiles/profile-service";
import { META, PASSWORD, makeProfile, makeUser, personalInput, resetDatabase, storedFilePath } from "./helpers";

const ORIGINAL_KEY = process.env.MASTER_KEY!;
const NEW_KEY = Buffer.alloc(32, 9).toString("base64");
const PDF = Buffer.from("%PDF-1.4\n% rotação de chave\n%%EOF\n", "latin1");

function useKeys(current: string, previous?: string) {
  process.env.MASTER_KEY = current;
  if (previous) process.env.MASTER_KEY_PREVIOUS = previous;
  else delete process.env.MASTER_KEY_PREVIOUS;
  resetEnvCache();
  resetKeyCache();
}

beforeEach(async () => {
  useKeys(ORIGINAL_KEY);
  await resetDatabase();
});
afterEach(() => useKeys(ORIGINAL_KEY));

describe("rotação da MASTER_KEY", () => {
  it("recriptografa dados pessoais, segredo do autenticador e arquivos; depois a chave antiga pode sair", async () => {
    const userId = await makeUser("ana@example.com");
    const profile = await makeProfile(userId);
    await updatePersonal(userId, profile.id, personalInput(), META);
    const doc = await storeDocument({ userId, profileId: profile.id, kind: "OTHER", fileName: "a.pdf", data: PDF, meta: META });
    const { secret } = await beginTotpEnrollment(userId);
    const totp = new TOTP({ secret: Secret.fromBase32(secret), algorithm: "SHA1", digits: 6, period: 30 });
    const enrolled = await confirmTotpEnrollment(userId, totp.generate(), META);
    if (!enrolled.ok) throw new Error(enrolled.error);
    const oldFileKey = encryptedBufferKeyId(await readFile(storedFilePath(doc.storageKey)));

    // Troca de chave: a anterior continua disponível para leitura.
    useKeys(NEW_KEY, ORIGINAL_KEY);
    const dry = await reencryptWithCurrentKey({ dryRun: true });
    expect(dry.fields).toEqual({ total: 4, pending: 4, reencrypted: 0 }); // 3 campos pessoais + segredo TOTP
    expect(dry.files).toMatchObject({ total: 1, pending: 1, reencrypted: 0, failed: [] });
    expect(dry.legacyRecoveryCodeAccounts).toBe(0);

    const run = await reencryptWithCurrentKey({ dryRun: false });
    expect(run.fields).toEqual({ total: 4, pending: 4, reencrypted: 4 });
    expect(run.files).toMatchObject({ total: 1, pending: 1, reencrypted: 1, failed: [] });
    expect(encryptedBufferKeyId(await readFile(storedFilePath(doc.storageKey)))).not.toBe(oldFileKey);

    const again = await reencryptWithCurrentKey({ dryRun: true });
    expect(again.fields.pending + again.files.pending).toBe(0);

    // Sem a chave antiga, tudo continua legível e o login com 2FA funciona.
    useKeys(NEW_KEY);
    const agg = await loadProfileAggregate(userId, profile.id);
    expect(agg.personal).toMatchObject({ phone: "(31) 98888-7777", contactEmail: "ana.contato@example.com" });
    expect((await readDocument(userId, doc.id, META)).data.equals(PDF)).toBe(true);

    const login = await loginUser({ email: "ana@example.com", password: PASSWORD }, META);
    if (!login.ok) throw new Error(login.error);
    expect(await verifySecondFactor(sessionIdFromToken(login.token), enrolled.recoveryCodes[0]!, META)).toEqual({ ok: true });
    expect(await prisma.user.count()).toBe(1);
  });

  it("recriptografa as chaves dos provedores de IA", async () => {
    const userId = await makeUser("ana@example.com");
    const key = `gsk_${"r".repeat(40)}`;
    await saveAiCredential(userId, "groq", key, { plan: "free" }, { status: "ok" });

    useKeys(NEW_KEY, ORIGINAL_KEY);
    const run = await reencryptWithCurrentKey({ dryRun: false });
    expect(run.fields).toEqual({ total: 1, pending: 1, reencrypted: 1 });

    useKeys(NEW_KEY);
    expect((await loadAiCredentials(userId))[0]!.apiKey).toBe(key);
  });
});
