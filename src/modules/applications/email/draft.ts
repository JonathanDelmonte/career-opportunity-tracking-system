import "server-only";
import { prisma } from "@/lib/db";
import { encryptField } from "@/lib/crypto";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { guessLanguage } from "@/modules/sources/classify";
import type { Application } from "@/generated/prisma/client";
import { findApplicationEmail, platformOf } from "../channel";
import { emailDraftContext } from "../crypto-context";
import { ApplicationError } from "../errors";
import { addEvent } from "../events";
import { formLang } from "../form/phrases";
import { ownedApplication, readEmailDraft, type EmailDraft } from "../service";
import { isPreparing } from "../stages";
import { cleanDraft, composeEmail, isEmailAddress } from "./compose";

/**
 * E-mail da candidatura. Enquanto a pessoa não edita o texto, ele é montado na hora com a carta escolhida;
 * depois de editado, vale o que ela escreveu. O que sai é sempre a cópia congelada na aprovação.
 */
export async function loadEmailDraft(
  userId: string,
  app: Pick<Application, "id" | "profileId" | "channel" | "emailDraftEnc" | "description" | "coverLetterId" | "language" | "title" | "company">,
): Promise<EmailDraft | null> {
  if (app.channel !== "EMAIL") return null;
  const stored = readEmailDraft(app);
  if (stored?.edited) return stored;
  const found = findApplicationEmail(app.description);
  const to = stored?.to || found?.email;
  if (!to) return null;
  const [profile, letter] = await Promise.all([
    loadProfileAggregate(userId, app.profileId),
    app.coverLetterId ? prisma.coverLetter.findFirst({ where: { id: app.coverLetterId, profileId: app.profileId }, select: { body: true, language: true } }) : null,
  ]);
  return composeEmail({
    lang: formLang(letter?.language ?? app.language ?? guessLanguage(app.description ?? "") ?? "pt"),
    to,
    title: app.title,
    company: app.company,
    name: profile.personal?.fullName ?? profile.label,
    requestedSubject: found?.subject ?? null,
    letter: letter?.body ?? null,
  });
}

async function saveDraft(app: Application, draft: EmailDraft, summary: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const queue = await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "O e-mail mudou depois da aprovação." } });
    await tx.application.update({ where: { id: app.id }, data: { channel: "EMAIL", emailDraftEnc: encryptField(JSON.stringify(draft), emailDraftContext(app.id)) } });
    await addEvent(tx, app.id, { kind: "documents", summary: `${summary}${queue.count ? " A candidatura saiu da fila e precisa de nova aprovação." : ""}` });
  });
}

/** Texto revisado pela pessoa. */
export async function saveEmailDraft(userId: string, applicationId: string, draft: Pick<EmailDraft, "to" | "subject" | "body">, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if (!isPreparing(app.stage)) throw new ApplicationError("A candidatura já foi enviada: o e-mail dela não muda mais.", "conflict");
  const clean: EmailDraft = { ...cleanDraft(draft), edited: true };
  if (!isEmailAddress(clean.to)) throw new ApplicationError("Confira o endereço de e-mail.");
  if (!clean.subject || !clean.body) throw new ApplicationError("O e-mail precisa de assunto e texto.");
  await saveDraft(app, clean, "E-mail da candidatura editado.");
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { email: true }, ...meta });
}

/** Descarta a edição: o texto volta a ser montado com a carta escolhida. */
export async function resetEmailDraft(userId: string, applicationId: string, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if (!isPreparing(app.stage)) throw new ApplicationError("A candidatura já foi enviada: o e-mail dela não muda mais.", "conflict");
  const to = readEmailDraft(app)?.to ?? "";
  await saveDraft(app, { to, subject: "", body: "" }, "E-mail da candidatura refeito a partir da carta.");
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { email: "reset" }, ...meta });
}

/** A pessoa corrige o caminho: a vaga é por e-mail (com o endereço) ou pelo site. */
export async function switchChannel(userId: string, applicationId: string, input: { channel: "EMAIL"; to: string } | { channel: "SITE" }, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if (!isPreparing(app.stage)) throw new ApplicationError("A candidatura já foi enviada.", "conflict");
  if (input.channel === "EMAIL") {
    const to = input.to.trim().toLowerCase();
    if (!isEmailAddress(to)) throw new ApplicationError("Confira o endereço de e-mail.");
    await saveDraft(app, { to, subject: "", body: "" }, "Caminho da candidatura: por e-mail.");
  } else {
    const { channel } = platformOf(app.applyUrl ?? app.jobUrl);
    await prisma.$transaction(async (tx) => {
      await tx.applicationSubmission.updateMany({ where: { applicationId: app.id, status: "QUEUED" }, data: { status: "CANCELED", error: "O caminho da candidatura mudou." } });
      await tx.application.update({ where: { id: app.id }, data: { channel, emailDraftEnc: null } });
      await addEvent(tx, app.id, { kind: "documents", summary: "Caminho da candidatura: pelo site da vaga." });
    });
  }
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { channel: input.channel }, ...meta });
}
