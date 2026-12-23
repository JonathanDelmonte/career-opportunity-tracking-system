import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { RequestMeta } from "@/modules/audit/audit";
import { notify } from "@/modules/notifications/service";
import { finishAutomatic, runAutomation } from "./automation";
import { sendDueEmails } from "./email/service";
import { deleteUnusedFiles } from "./files";
import { notifyDueReminders } from "./reminders";
import { changeStage } from "./service";
import { PREPARING } from "./stages";
import { expireLeases } from "./submissions";

/** Registro de auditoria do que roda pelo agendador (sem requisição de navegador). */
export const TICK_META: RequestMeta = { ipAddress: null, userAgent: "Farol (agendador)" };

export interface ApplicationsTick {
  prepared: number;
  ready: number;
  emails: number;
  reminders: number;
  expired: number;
}

/**
 * Vagas que encerraram antes do envio. Com um envio sem desfecho, espera a resposta: pode ter saído. Se a
 * pessoa reabrir a candidatura, o Farol não a encerra de novo.
 */
export async function expireApplications(now = new Date()): Promise<number> {
  const rows = await prisma.application.findMany({
    where: {
      stage: { in: [...PREPARING] },
      match: { opportunity: { OR: [{ closedAt: { lte: now } }, { expiresAt: { lte: now } }] } },
      events: { none: { toStage: "EXPIRED" } },
      submissions: { none: { status: { in: ["SENDING", "UNCERTAIN"] } } },
    },
    select: { id: true, title: true, profileId: true, profile: { select: { userId: true } } },
    take: 200,
  });
  const byProfile = new Map<string, { userId: string; items: { id: string; title: string }[] }>();
  for (const app of rows) {
    try {
      await changeStage(app.profile.userId, app.id, "EXPIRED", TICK_META, { actor: "FAROL" });
    } catch (err) {
      logger.warn({ err, applicationId: app.id }, "candidatura não encerrada");
      continue;
    }
    const entry = byProfile.get(app.profileId) ?? { userId: app.profile.userId, items: [] };
    entry.items.push({ id: app.id, title: app.title });
    byProfile.set(app.profileId, entry);
  }
  let total = 0;
  for (const [profileId, { userId, items }] of byProfile) {
    total += items.length;
    await notify({
      userId,
      profileId,
      kind: "application_closed",
      title: items.length === 1 ? "Uma vaga encerrou antes do envio" : `${items.length} vagas encerraram antes do envio`,
      body: `${items.slice(0, 3).map((i) => i.title).join("; ")}${items.length > 3 ? `; e mais ${items.length - 3}` : ""}. Se a vaga ainda estiver aberta no site, mude a etapa da candidatura.`.slice(0, 600),
      link: items.length === 1 ? `/candidaturas/${items[0]!.id}` : "/candidaturas?situacao=encerradas",
    });
  }
  return total;
}

/** Antes das tarefas de IA: avisos, prazos e escolha das vagas do modo automático. */
export async function applicationsBeforeAi(opts: { deadline: number }): Promise<Pick<ApplicationsTick, "prepared" | "reminders" | "expired">> {
  const now = new Date();
  await expireLeases(now);
  const reminders = await notifyDueReminders(now);
  const expired = await expireApplications(now);
  const { prepared } = await runAutomation({ deadline: opts.deadline, meta: TICK_META, now });
  return { reminders, expired, prepared };
}

/** Depois das tarefas de IA: candidaturas que ficaram prontas e e-mails aprovados cuja hora chegou. */
export async function applicationsAfterAi(opts: { deadline: number }): Promise<Pick<ApplicationsTick, "ready" | "emails">> {
  const { ready } = await finishAutomatic({ now: new Date(), deadline: opts.deadline, meta: TICK_META });
  const emails = await sendDueEmails({ deadline: opts.deadline, meta: TICK_META });
  return { ready, emails: emails.sent };
}

/** Limpeza horária: arquivos que nenhum envio usa mais. */
export async function applicationsMaintenance(now = new Date()): Promise<number> {
  return deleteUnusedFiles({ olderThan: new Date(now.getTime() - 24 * 3_600_000) });
}
