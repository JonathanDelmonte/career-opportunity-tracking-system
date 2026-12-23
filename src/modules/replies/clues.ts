import "server-only";
import { prisma } from "@/lib/db";
import { decryptField } from "@/lib/crypto";
import { logger } from "@/lib/logger";
import type { Prisma } from "@/generated/prisma/client";
import { submissionEmailContext } from "@/modules/applications/crypto-context";
import { IN_PROGRESS, isInProgress, PREPARING } from "@/modules/applications/stages";
import type { ApplicationClues } from "./match";

/** Candidaturas que ainda podem ter resposta, com o que ajuda a reconhecer a mensagem de cada uma. */

const DAY = 86_400_000;
/** Depois disso, quase nenhuma empresa responde. */
const SENT_DAYS = 180;
/** Encerradas há pouco ainda recebem a resposta oficial. */
const FINISHED_DAYS = 30;
/** Em preparação: a pessoa pode ter enviado por fora e não ter registrado. */
const PREPARING_DAYS = 60;
const CLUES_MAX = 300;

const awaiting = (now: Date): Prisma.ApplicationWhereInput => {
  const since = (days: number) => ({ gte: new Date(now.getTime() - days * DAY) });
  return {
    OR: [
      { stage: { in: [...IN_PROGRESS] }, OR: [{ sentAt: since(SENT_DAYS) }, { stageChangedAt: since(SENT_DAYS) }] },
      { stage: { in: ["CLOSED", "EXPIRED", "REJECTED", "APPROVED"] }, stageChangedAt: since(FINISHED_DAYS) },
      { stage: { in: [...PREPARING] }, createdAt: since(PREPARING_DAYS) },
    ],
  };
};

const select = {
  id: true,
  stage: true,
  title: true,
  company: true,
  jobUrl: true,
  applyUrl: true,
  platform: true,
  sentAt: true,
  createdAt: true,
  submissions: { where: { method: "EMAIL", status: { in: ["SENT", "UNCERTAIN"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { emailEnc: true } },
} satisfies Prisma.ApplicationSelect;

function toClues({ submissions, sentAt, createdAt, ...app }: Prisma.ApplicationGetPayload<{ select: typeof select }>): ApplicationClues {
  let email: { to?: string; subject?: string } = {};
  try {
    const enc = submissions[0]?.emailEnc;
    if (enc) email = JSON.parse(decryptField(enc, submissionEmailContext(app.id))) as typeof email;
  } catch (err) {
    logger.error({ err, applicationId: app.id }, "e-mail de candidatura ilegível");
  }
  return { ...app, since: sentAt ?? createdAt, emailTo: email.to ?? null, emailSubject: email.subject ?? null };
}

/** As enviadas primeiro: quando não cabe tudo numa busca, são elas que importam. */
export async function applicationClues(profileId: string, now = new Date()): Promise<ApplicationClues[]> {
  const rows = await prisma.application.findMany({ where: { profileId, ...awaiting(now) }, orderBy: { stageChangedAt: "desc" }, take: CLUES_MAX, select });
  return rows.map(toClues).sort((a, b) => Number(isInProgress(b.stage)) - Number(isInProgress(a.stage)));
}

/** Uma candidatura só, em qualquer etapa: para o e-mail que a pessoa cola nela. */
export async function cluesOf(applicationId: string): Promise<ApplicationClues> {
  return toClues(await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select }));
}
