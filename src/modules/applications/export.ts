import "server-only";
import { prisma } from "@/lib/db";
import { jsonRows } from "@/lib/json-stream";
import { exportReplies } from "@/modules/replies/service";
import { getApplications } from "./service";
import { applicationSettings } from "./settings";

/**
 * Candidaturas de um perfil para a exportação da conta, com as respostas já descriptografadas (pertencem
 * ao titular). Tokens e segredos ficam de fora; os arquivos são listados com a impressão SHA-256.
 */
export function exportApplications(userId: string, profileId: string) {
  const where = { profileId };
  return {
    applications: jsonRows(
      () => prisma.application.findMany({ where: { profileId, profile: { userId } }, orderBy: { createdAt: "asc" }, select: { id: true } }),
      async (ids) =>
        (await getApplications(userId, ids)).map(({ emailDraftEnc: _draft, questionsUntil: _reading, profile: _profile, match: _match, resume: _resume, coverLetter: _letter, submissions, ...app }) => ({
          ...app,
          submissions: submissions.map(({ emailEnc: _email, answersEnc: _answers, leaseUntil: _lease, profileId: _p, applicationId: _a, ...s }) => s),
        })),
      50,
    ),
    applicationFiles: () => prisma.applicationFile.findMany({ where, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, name: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true } }),
    applicationSettings: () => applicationSettings(profileId),
    extensions: () => prisma.extensionConnection.findMany({ where, orderBy: { createdAt: "asc" }, omit: { profileId: true, tokenHash: true } }),
    emailSender: () => prisma.emailSender.findUnique({ where, omit: { profileId: true, secretEnc: true } }),
    companyReplies: () => exportReplies(profileId),
    replyMailboxes: () => prisma.replyMailbox.findMany({ where, orderBy: { provider: "asc" }, select: { provider: true, createdAt: true, lastSeenAt: true, checked: true, recognized: true, lastError: true } }),
  };
}
