import "server-only";
import { decryptField } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { callEmailScript } from "@/modules/applications/email/client";
import { senderSecretContext } from "@/modules/applications/crypto-context";
import type { SendOutcome } from "./errors";

/** Avisos por e-mail, pelo mesmo script do Gmail que envia as candidaturas, para o e-mail da própria conta. */

/** O limite diário do Gmail é dividido com as candidaturas: os avisos param antes de ele acabar. */
const RESERVE = 20;

export async function sendNoticeEmail(userId: string, message: { id: string; subject: string; body: string }): Promise<SendOutcome | { kind: "tomorrow"; message: string }> {
  const settings = await prisma.noticeSettings.findUnique({
    where: { userId },
    select: { emailProfileId: true, user: { select: { email: true } }, emailProfile: { select: { emailSender: true } } },
  });
  const sender = settings?.emailProfile?.emailSender;
  if (!settings?.emailProfileId || !sender?.url || sender.status !== "ok") return { kind: "gone", message: "O envio pelo Gmail não está conectado." };
  const { profileId } = sender;
  const secret = decryptField(sender.secretEnc, senderSecretContext(profileId));
  const update = (data: Parameters<typeof prisma.emailSender.updateMany>[0]["data"]) => prisma.emailSender.updateMany({ where: { profileId }, data });

  let remaining = sender.remainingQuota;
  if (remaining !== null && remaining < RESERVE) {
    // O número guardado pode ser de outro dia.
    const check = await callEmailScript(sender.url, secret, { action: "check" });
    if (check.kind === "ok") await update({ remainingQuota: (remaining = check.remaining) });
  }
  if (remaining !== null && remaining < RESERVE) return { kind: "tomorrow", message: "O limite diário do Gmail está perto do fim e ficou para as candidaturas." };

  const result = await callEmailScript(sender.url, secret, { action: "send", ...message, to: settings.user.email, fromName: "Farol", replyTo: null, attachments: [] });
  switch (result.kind) {
    case "ok":
      await update({ remainingQuota: result.remaining, lastError: null });
      return { kind: "ok" };
    case "quota":
      await update({ remainingQuota: 0 });
      return { kind: "tomorrow", message: result.message };
    case "unknown":
      // Pode ter saído. O script já foi chamado duas vezes com o mesmo número: insistir só repetiria a dúvida.
      return { kind: "refused", message: "O Google não confirmou o envio." };
    case "refused":
      await update({ lastError: result.message.slice(0, 400) });
      return { kind: "refused", message: result.message };
  }
}
