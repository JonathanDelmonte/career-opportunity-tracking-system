import { prisma } from "@/lib/db";
import { decryptField, encryptField, isEncryptedWithPreviousKey } from "@/lib/crypto";
import { isLegacyRecoveryHash, totpSecretContext } from "@/modules/auth/totp";
import { storage } from "@/modules/documents/storage";
import { piiContext } from "@/modules/profiles/aggregate";
import { credentialContext } from "@/modules/search/credential-context";
import { aiCredentialContext } from "@/modules/ai/credential-context";

/**
 * Rotação da MASTER_KEY — recriptografa com a chave atual tudo o que ainda está com a anterior.
 *
 * Inventário do que é criptografado (manter atualizado ao criar novos campos *Enc):
 *  - PersonalInformation: contactEmailEnc, phoneEnc, addressEnc, guardianContactEnc
 *  - User: totpSecretEnc
 *  - SourceCredential: secretEnc (chaves de API das fontes de vagas)
 *  - AiCredential: secretEnc (chaves de API dos provedores de IA)
 *  - Arquivos de Document no armazenamento
 *
 * Idempotente: pode rodar quantas vezes for preciso. Só remova MASTER_KEY_PREVIOUS depois de
 * um relatório sem pendências.
 */

const PII_FIELDS = ["contactEmail", "phone", "address", "guardianContact"] as const;
type PiiColumn = `${(typeof PII_FIELDS)[number]}Enc`;

export interface RotationReport {
  dryRun: boolean;
  /** Campos criptografados no banco: total, ainda com a chave anterior, recriptografados agora. */
  fields: { total: number; pending: number; reencrypted: number };
  files: { total: number; pending: number; reencrypted: number; failed: string[] };
  /** Contas com códigos de recuperação no formato antigo (atrelado à chave): gerar novos antes de remover a chave anterior. */
  legacyRecoveryCodeAccounts: number;
}

export async function reencryptWithCurrentKey({ dryRun }: { dryRun: boolean }): Promise<RotationReport> {
  const report: RotationReport = {
    dryRun,
    fields: { total: 0, pending: 0, reencrypted: 0 },
    files: { total: 0, pending: 0, reencrypted: 0, failed: [] },
    legacyRecoveryCodeAccounts: 0,
  };

  const personal = await prisma.personalInformation.findMany({
    select: { profileId: true, contactEmailEnc: true, phoneEnc: true, addressEnc: true, guardianContactEnc: true },
  });
  for (const row of personal) {
    const data: Partial<Record<PiiColumn, string>> = {};
    for (const field of PII_FIELDS) {
      const column: PiiColumn = `${field}Enc`;
      const value = row[column];
      if (!value) continue;
      report.fields.total++;
      if (!isEncryptedWithPreviousKey(value)) continue;
      report.fields.pending++;
      const context = piiContext(row.profileId, field);
      data[column] = encryptField(decryptField(value, context), context);
    }
    const changed = Object.keys(data).length;
    if (!dryRun && changed > 0) {
      await prisma.personalInformation.update({ where: { profileId: row.profileId }, data });
      report.fields.reencrypted += changed;
    }
  }

  const users = await prisma.user.findMany({ select: { id: true, totpSecretEnc: true, totpRecoveryCodes: true } });
  for (const user of users) {
    if (user.totpRecoveryCodes.some(isLegacyRecoveryHash)) report.legacyRecoveryCodeAccounts++;
    if (!user.totpSecretEnc) continue;
    report.fields.total++;
    if (!isEncryptedWithPreviousKey(user.totpSecretEnc)) continue;
    report.fields.pending++;
    const context = totpSecretContext(user.id);
    const value = encryptField(decryptField(user.totpSecretEnc, context), context);
    if (!dryRun) {
      await prisma.user.update({ where: { id: user.id }, data: { totpSecretEnc: value } });
      report.fields.reencrypted++;
    }
  }

  const credentials = await prisma.sourceCredential.findMany({ select: { id: true, userId: true, source: true, secretEnc: true } });
  for (const cred of credentials) {
    report.fields.total++;
    if (!isEncryptedWithPreviousKey(cred.secretEnc)) continue;
    report.fields.pending++;
    const context = credentialContext(cred.userId, cred.source);
    const value = encryptField(decryptField(cred.secretEnc, context), context);
    if (!dryRun) {
      await prisma.sourceCredential.update({ where: { id: cred.id }, data: { secretEnc: value } });
      report.fields.reencrypted++;
    }
  }

  const aiCredentials = await prisma.aiCredential.findMany({ select: { id: true, userId: true, provider: true, secretEnc: true } });
  for (const cred of aiCredentials) {
    report.fields.total++;
    if (!isEncryptedWithPreviousKey(cred.secretEnc)) continue;
    report.fields.pending++;
    const context = aiCredentialContext(cred.userId, cred.provider);
    const value = encryptField(decryptField(cred.secretEnc, context), context);
    if (!dryRun) {
      await prisma.aiCredential.update({ where: { id: cred.id }, data: { secretEnc: value } });
      report.fields.reencrypted++;
    }
  }

  const documents = await prisma.document.findMany({ select: { id: true, storageKey: true } });
  for (const doc of documents) {
    report.files.total++;
    try {
      if (!(await storage().needsRewrap(doc.storageKey))) continue;
      report.files.pending++;
      if (!dryRun) {
        await storage().rewrap(doc.storageKey);
        report.files.reencrypted++;
      }
    } catch {
      report.files.failed.push(doc.id);
    }
  }

  return report;
}
