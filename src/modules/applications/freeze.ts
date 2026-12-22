import "server-only";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { displayUrl } from "@/lib/utils";
import type { RequestMeta } from "@/modules/audit/audit";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { renderLetterPdf } from "@/modules/resumes/render-letter";
import { renderResumePdf } from "@/modules/resumes/render-pdf";
import { snapshotResume } from "@/modules/resumes/service";
import { storeApplicationFile } from "./files";

/**
 * Congela os documentos de uma candidatura: o PDF do currículo e o da carta ficam guardados como
 * estavam no momento da aprovação. Editar o currículo depois não muda o que foi enviado.
 */

export interface FrozenDocuments {
  resumeTitle: string | null;
  resumeLanguage: string | null;
  resumeVersion: number | null;
  resumeFileId: string | null;
  letterText: string | null;
  letterFileId: string | null;
}

const NOTHING: FrozenDocuments = { resumeTitle: null, resumeLanguage: null, resumeVersion: null, resumeFileId: null, letterText: null, letterFileId: null };

function ascii(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

const RESUME_WORD: Record<string, string> = { "pt-BR": "Curriculo", es: "Curriculum", it: "Curriculum" };
const LETTER_WORD: Record<string, string> = { "pt-BR": "Carta", en: "Cover-letter", es: "Carta", it: "Lettera", fr: "Lettre", de: "Anschreiben" };

/** Nome do arquivo que o recrutador vê, no idioma do documento e sem o nome do Farol. */
export const documentFileName = (kind: "resume" | "letter", person: string, language: string) =>
  `${kind === "resume" ? (RESUME_WORD[language] ?? "CV") : (LETTER_WORD[language] ?? "Cover-letter")}-${ascii(person) || "candidatura"}.pdf`;

export async function freezeResume(userId: string, profileId: string, resumeId: string, meta: RequestMeta) {
  const owned = await prisma.resume.count({ where: { id: resumeId, profileId, profile: { userId } } });
  if (!owned) return null;
  const snap = await snapshotResume(userId, resumeId, { origin: "EXPORT", label: "Usado em candidatura" }, meta);
  const template = snap.resume.template;
  const file = await storeApplicationFile({
    userId,
    profileId,
    kind: "RESUME",
    name: documentFileName("resume", snap.model.name, snap.model.language),
    mimeType: "application/pdf",
    data: await renderResumePdf(snap.model, template),
    sourceKey: `resume:${snap.version.contentHash}`,
  });
  return { file, title: snap.resume.title, language: snap.resume.language, version: snap.version.number };
}

/** Carta com o contato do perfil no topo, do jeito que vai para o PDF. */
export async function letterDocument(userId: string, letterId: string) {
  const letter = await prisma.coverLetter.findFirst({ where: { id: letterId, profile: { userId } }, select: { id: true, profileId: true, body: true, language: true } });
  if (!letter || !letter.body.trim()) return null;
  const profile = await loadProfileAggregate(userId, letter.profileId);
  const per = profile.personal;
  const name = per?.fullName ?? profile.label;
  const contact = [per?.contactEmail, per?.phone, per?.linkedinUrl ? displayUrl(per.linkedinUrl) : null].filter((v): v is string => Boolean(v));
  return { profileId: letter.profileId, document: { name, contact, body: letter.body, language: letter.language }, fileName: documentFileName("letter", name, letter.language) };
}

export async function freezeLetter(userId: string, profileId: string, letterId: string) {
  const letter = await letterDocument(userId, letterId);
  if (!letter || letter.profileId !== profileId) return null;
  const { document } = letter;
  const file = await storeApplicationFile({
    userId,
    profileId,
    kind: "LETTER",
    name: letter.fileName,
    mimeType: "application/pdf",
    data: await renderLetterPdf(document),
    sourceKey: `letter:${sha256Hex(JSON.stringify(document))}`,
  });
  return { file, text: document.body, language: document.language };
}

/** Congela o que estiver escolhido na candidatura. Sem currículo escolhido, fica sem arquivo. */
export async function freezeDocuments(
  userId: string,
  application: { profileId: string; resumeId: string | null; coverLetterId: string | null },
  meta: RequestMeta,
): Promise<FrozenDocuments> {
  const [resume, letter] = await Promise.all([
    application.resumeId ? freezeResume(userId, application.profileId, application.resumeId, meta) : null,
    application.coverLetterId ? freezeLetter(userId, application.profileId, application.coverLetterId) : null,
  ]);
  return {
    ...NOTHING,
    ...(resume ? { resumeTitle: resume.title, resumeLanguage: resume.language, resumeVersion: resume.version, resumeFileId: resume.file.id } : {}),
    ...(letter ? { letterText: letter.text, letterFileId: letter.file.id } : {}),
  };
}
