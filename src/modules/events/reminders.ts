import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { notify } from "@/modules/notifications/service";
import { defaultRules, planReminders, reminderMessage, reminderTime, type EventReminderKind, type RemindableEvent, type ReminderRule } from "./reminder-plan";
import { calendarPrefs, profileTimeZone, type CalendarPrefs } from "./settings";

/** Lembretes gravados de cada evento salvo: criação, recálculo quando a data muda e envio. */

type Db = Prisma.TransactionClient | typeof prisma;

export const REMINDABLE = {
  startsAt: true,
  endsAt: true,
  allDay: true,
  timeZone: true,
  lastsUntil: true,
  registrationDeadline: true,
  status: true,
} as const satisfies Prisma.EventSelect;

/**
 * Refaz os lembretes ainda não enviados de um evento salvo. Os padrões seguem as preferências do perfil;
 * os personalizados mantêm as antecedências escolhidas. Os já enviados não se repetem.
 */
export async function syncReminders(savedEventId: string, opts: { prefs?: CalendarPrefs; now?: Date; db?: Db } = {}): Promise<void> {
  const db = opts.db ?? prisma;
  const now = opts.now ?? new Date();
  const saved = await db.savedEvent.findUnique({ where: { id: savedEventId }, include: { event: { select: REMINDABLE }, reminders: true } });
  if (!saved) return;
  const prefs = opts.prefs ?? (await calendarPrefs(saved.profileId, db));
  const active = saved.event.status !== "CANCELLED" && saved.event.lastsUntil > now && saved.status !== "ATTENDED";

  if (saved.defaultReminders) {
    const planned = active ? planReminders(saved.event, defaultRules(prefs), prefs, now) : [];
    const sent = new Set(saved.reminders.filter((r) => r.notifiedAt).map((r) => `${r.kind}|${r.lead}|${r.remindAt.getTime()}`));
    const wanted = planned.filter((p) => !sent.has(`${p.kind}|${p.lead}|${p.remindAt.getTime()}`));
    await db.calendarReminder.deleteMany({ where: { savedEventId, notifiedAt: null } });
    if (wanted.length) await db.calendarReminder.createMany({ data: wanted.map((p) => ({ savedEventId, kind: p.kind, lead: p.lead, remindAt: p.remindAt })) });
    return;
  }
  // Personalizados: a antecedência fica, o instante acompanha a data nova.
  for (const r of saved.reminders) {
    if (r.kind === "DATE") continue;
    const remindAt = reminderTime(saved.event, { kind: r.kind as EventReminderKind, lead: r.lead }, prefs);
    if (!remindAt || remindAt.getTime() === r.remindAt.getTime()) continue;
    await db.calendarReminder.update({ where: { id: r.id }, data: { remindAt, notifiedAt: remindAt > now ? null : now } });
  }
}

/** Troca os lembretes de um evento salvo pelos que a pessoa escolheu. */
export async function setCustomReminders(savedEventId: string, rules: ReminderRule[], prefs: CalendarPrefs, now = new Date(), db: Db = prisma): Promise<void> {
  const saved = await db.savedEvent.findUniqueOrThrow({ where: { id: savedEventId }, include: { event: { select: REMINDABLE } } });
  await db.savedEvent.update({ where: { id: savedEventId }, data: { defaultReminders: false } });
  await db.calendarReminder.deleteMany({ where: { savedEventId } });
  const rows = rules.flatMap((rule) => {
    const remindAt = reminderTime(saved.event as RemindableEvent, rule, prefs);
    // Uma antecedência que já passou continua escolhida: volta a valer se o evento for adiado.
    return remindAt ? [{ savedEventId, kind: rule.kind, lead: rule.lead, remindAt, notifiedAt: remindAt > now ? null : now }] : [];
  });
  if (rows.length) await db.calendarReminder.createMany({ data: rows });
}

/** Volta aos lembretes padrão do perfil. */
export async function restoreDefaultReminders(savedEventId: string, now = new Date(), db: Db = prisma): Promise<void> {
  await db.calendarReminder.deleteMany({ where: { savedEventId } });
  await db.savedEvent.update({ where: { id: savedEventId }, data: { defaultReminders: true } });
  await syncReminders(savedEventId, { now, db });
}

/** Recalcula tudo o que segue o padrão do perfil (mudaram as preferências ou o fuso). */
export async function syncProfileReminders(profileId: string, now = new Date()): Promise<number> {
  const prefs = await calendarPrefs(profileId);
  const rows = await prisma.savedEvent.findMany({ where: { profileId, event: { lastsUntil: { gt: now } } }, select: { id: true } });
  for (const { id } of rows) await syncReminders(id, { prefs, now });
  return rows.length;
}

/** A rodada passa a cada 30 minutos: melhor avisar um pouco antes do que depois da hora. */
const EARLY_MS = 15 * 60_000;

/** Cria as notificações dos lembretes cuja hora chegou. */
export async function notifyDueEventReminders(now = new Date()): Promise<number> {
  const due = await prisma.calendarReminder.findMany({
    where: { notifiedAt: null, remindAt: { lte: new Date(now.getTime() + EARLY_MS) } },
    include: {
      savedEvent: {
        select: {
          status: true,
          profileId: true,
          profile: { select: { userId: true } },
          event: { select: { ...REMINDABLE, id: true, title: true, venue: true, city: true, format: true } },
        },
      },
    },
    orderBy: { remindAt: "asc" },
    take: 200,
  });
  let sent = 0;
  const zones = new Map<string, string>();
  // Depois de uma parada do agendador, vários lembretes do mesmo evento vencem juntos: um aviso basta.
  const told = new Set<string>();
  for (const r of due) {
    const { count } = await prisma.calendarReminder.updateMany({ where: { id: r.id, notifiedAt: null }, data: { notifiedAt: now } });
    if (!count) continue;
    const { event, profileId, status, profile } = r.savedEvent;
    if (event.status === "CANCELLED" || event.lastsUntil <= now || status === "ATTENDED") continue;
    // Quem já se inscreveu não precisa do aviso de prazo.
    if (r.kind === "DEADLINE" && (status === "REGISTERED" || !event.registrationDeadline || event.registrationDeadline <= now)) continue;
    const timeZone = zones.get(profileId) ?? (await profileTimeZone(profileId));
    zones.set(profileId, timeZone);
    const message = reminderMessage(event, r.kind, timeZone, now);
    const key = `${r.savedEventId}|${message.title}`;
    if (told.has(key)) continue;
    told.add(key);
    await notify({ userId: profile.userId, profileId, kind: "event_reminder", title: message.title.slice(0, 200), body: message.body.slice(0, 600), link: `/eventos/${event.id}` });
    sent++;
  }
  return sent;
}
