import "server-only";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { syncCalendarsSoon } from "@/modules/calendars/soon";
import { notify } from "@/modules/notifications/service";
import { NotFoundError } from "@/modules/profiles/access";
import { ApplicationError } from "./errors";
import { addEvent } from "./events";
import { REMINDER_LABELS, type ReminderKind } from "./reminder-kinds";
import { changeStage, ownedApplication } from "./service";
import { applicationSettings } from "./settings";
import { isInProgress } from "./stages";

/** Lembretes de uma candidatura: entrevistas, tarefas e o acompanhamento criado junto com o envio. */

const REMINDERS_MAX = 40;

export interface ReminderInput {
  kind: ReminderKind;
  title: string;
  dueAt: Date;
  /** Quantos minutos antes avisar. */
  leadMinutes: number;
  place: string | null;
  notes: string | null;
}

/** Aviso com a antecedência pedida; se ela já passou, avisa uma hora antes ou na hora. */
export function remindTime(dueAt: Date, leadMinutes: number, now = new Date()): Date {
  const wanted = new Date(dueAt.getTime() - leadMinutes * 60_000);
  if (wanted > now) return wanted;
  const hourBefore = new Date(dueAt.getTime() - 60 * 60_000);
  return hourBefore > now ? hourBefore : dueAt;
}

async function ownedReminder(userId: string, id: string) {
  const reminder = id ? await prisma.applicationReminder.findFirst({ where: { id, application: { profile: { userId } } }, include: { application: true } }) : null;
  if (!reminder) throw new NotFoundError("Lembrete não encontrado");
  return reminder;
}

export async function addReminder(userId: string, applicationId: string, input: ReminderInput, meta: RequestMeta): Promise<void> {
  const app = await ownedApplication(userId, applicationId);
  if ((await prisma.applicationReminder.count({ where: { applicationId: app.id } })) >= REMINDERS_MAX) throw new ApplicationError(`O limite é de ${REMINDERS_MAX} lembretes por candidatura.`);
  await prisma.$transaction(async (tx) => {
    await tx.applicationReminder.create({
      data: { applicationId: app.id, kind: input.kind, title: input.title, dueAt: input.dueAt, remindAt: remindTime(input.dueAt, input.leadMinutes), place: input.place, notes: input.notes },
    });
    await addEvent(tx, app.id, { kind: "reminder", summary: input.kind === "INTERVIEW" ? "Entrevista marcada." : `Lembrete criado: ${input.title}.` });
  });
  // Entrevista marcada é resposta da empresa: a etapa acompanha.
  if (input.kind === "INTERVIEW" && isInProgress(app.stage) && app.stage !== "INTERVIEW") await changeStage(userId, app.id, "INTERVIEW", meta);
  syncCalendarsSoon(app.profileId);
  await audit({ action: "application.update", userId, profileId: app.profileId, entityType: "application", entityId: app.id, metadata: { reminder: input.kind }, ...meta });
}

export async function updateReminder(userId: string, id: string, input: ReminderInput): Promise<string> {
  const reminder = await ownedReminder(userId, id);
  const moved = reminder.dueAt.getTime() !== input.dueAt.getTime();
  await prisma.applicationReminder.update({
    where: { id: reminder.id },
    data: { kind: input.kind, title: input.title, dueAt: input.dueAt, remindAt: remindTime(input.dueAt, input.leadMinutes), place: input.place, notes: input.notes, ...(moved ? { notifiedAt: null } : {}) },
  });
  await addEvent(prisma, reminder.applicationId, { kind: "reminder", summary: input.kind === "INTERVIEW" ? "Entrevista alterada." : `Lembrete alterado: ${input.title}.` });
  syncCalendarsSoon(reminder.application.profileId);
  return reminder.applicationId;
}

export async function setReminderDone(userId: string, id: string, done: boolean): Promise<string> {
  const reminder = await ownedReminder(userId, id);
  await prisma.applicationReminder.update({ where: { id: reminder.id }, data: { doneAt: done ? new Date() : null } });
  syncCalendarsSoon(reminder.application.profileId);
  return reminder.applicationId;
}

export async function deleteReminder(userId: string, id: string): Promise<string> {
  const reminder = await ownedReminder(userId, id);
  await prisma.applicationReminder.delete({ where: { id: reminder.id } });
  await addEvent(prisma, reminder.applicationId, { kind: "reminder", summary: reminder.kind === "INTERVIEW" ? "Entrevista removida." : `Lembrete removido: ${reminder.title}.` });
  syncCalendarsSoon(reminder.application.profileId);
  return reminder.applicationId;
}

/** A rodada passa a cada 30 minutos: melhor avisar um pouco antes do que depois da hora. */
const EARLY_MS = 15 * 60_000;

/** Cria as notificações dos lembretes cuja hora chegou. */
export async function notifyDueReminders(now = new Date()): Promise<number> {
  const due = await prisma.applicationReminder.findMany({
    where: { notifiedAt: null, doneAt: null, remindAt: { lte: new Date(now.getTime() + EARLY_MS) } },
    include: { application: { select: { id: true, profileId: true, title: true, company: true, stage: true, respondedAt: true, profile: { select: { userId: true } } } } },
    orderBy: { remindAt: "asc" },
    take: 100,
  });
  let sent = 0;
  for (const r of due) {
    const { application: app } = r;
    const { count } = await prisma.applicationReminder.updateMany({ where: { id: r.id, notifiedAt: null }, data: { notifiedAt: now } });
    if (!count) continue;
    // Já houve resposta ou o processo terminou: o lembrete de acompanhamento perdeu o sentido.
    if (r.kind === "FOLLOW_UP" && (app.respondedAt || !isInProgress(app.stage))) {
      await prisma.applicationReminder.update({ where: { id: r.id }, data: { doneAt: now } });
      continue;
    }
    const { timeZone } = await applicationSettings(app.profileId);
    const job = `${app.title}${app.company ? ` — ${app.company}` : ""}`;
    await notify({
      userId: app.profile.userId,
      profileId: app.profileId,
      kind: r.kind === "INTERVIEW" ? "interview" : "application_reminder",
      title: r.kind === "INTERVIEW" ? `Entrevista em ${formatDateTime(r.dueAt, "pt-BR", timeZone)}` : r.kind === "FOLLOW_UP" ? "Sem resposta até agora" : r.title,
      body: (r.kind === "INTERVIEW"
        ? `${job}.${r.place ? ` Local: ${r.place}.` : ""}`
        : r.kind === "FOLLOW_UP"
          ? `${job}. Vale perguntar sobre o andamento, ou encerrar a candidatura.`
          : `${REMINDER_LABELS.TASK} de ${job}.`
      ).slice(0, 600),
      link: `/candidaturas/${app.id}`,
    });
    sent++;
  }
  return sent;
}

/** Próximos compromissos do perfil, para o painel. */
export async function upcomingReminders(userId: string, profileId: string, take = 5) {
  return prisma.applicationReminder.findMany({
    where: { doneAt: null, application: { profileId, profile: { userId } } },
    orderBy: { dueAt: "asc" },
    take,
    select: { id: true, kind: true, title: true, dueAt: true, place: true, application: { select: { id: true, title: true, company: true } } },
  });
}
