import "server-only";
import { prisma } from "@/lib/db";
import { exportReplies } from "@/modules/replies/service";
import { getApplication } from "./service";
import { applicationSettings } from "./settings";

/**
 * Candidaturas de um perfil para a exportação da conta, com as respostas já descriptografadas (pertencem
 * ao titular). Tokens e segredos ficam de fora; os arquivos são listados com a impressão SHA-256.
 */
export async function exportApplications(userId: string, profileId: string) {
  const ids = await prisma.application.findMany({ where: { profileId, profile: { userId } }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const applications = [];
  for (const { id } of ids) {
    const { emailDraftEnc: _draft, profile: _profile, match: _match, resume: _resume, coverLetter: _letter, submissions, ...app } = await getApplication(userId, id);
    applications.push({
      ...app,
      submissions: submissions.map(({ emailEnc: _email, answersEnc: _answers, leaseUntil: _lease, profileId: _p, applicationId: _a, ...s }) => s),
    });
  }
  const [files, settings, extensions, emailSender, companyReplies, replyMailboxes] = await Promise.all([
    prisma.applicationFile.findMany({ where: { profileId }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, name: true, mimeType: true, sizeBytes: true, sha256: true, createdAt: true } }),
    applicationSettings(profileId),
    prisma.extensionConnection.findMany({ where: { profileId }, orderBy: { createdAt: "asc" }, omit: { profileId: true, tokenHash: true } }),
    prisma.emailSender.findUnique({ where: { profileId }, omit: { profileId: true, secretEnc: true } }),
    exportReplies(profileId),
    prisma.replyMailbox.findMany({ where: { profileId }, orderBy: { provider: "asc" }, select: { provider: true, createdAt: true, lastSeenAt: true, checked: true, recognized: true, lastError: true } }),
  ]);
  return { applications, applicationFiles: files, applicationSettings: settings, extensions, emailSender, companyReplies, replyMailboxes };
}
