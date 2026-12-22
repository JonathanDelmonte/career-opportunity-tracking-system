import { addDays, sameDay, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { eventDays, type EventTiming } from "./timing";
import { countdown, whenText } from "./present";

/** Cálculo dos lembretes de um evento: quando avisar e o que dizer. Sem banco, para poder testar. */

/** Preferências do calendário de um perfil. O fuso é o mesmo dos limites de automação. */
export interface CalendarPrefs {
  /** Dias antes do evento; 0 = no dia. */
  leadDays: number[];
  /** Dias antes do fim das inscrições. */
  deadlineLeadDays: number[];
  /** Hora dos lembretes, em minutos desde a meia-noite. */
  remindAtMinutes: number;
  notifyChanges: boolean;
  timeZone: string;
}

export const LEAD_DAY_OPTIONS = [30, 14, 7, 3, 1, 0] as const;
export const DEADLINE_LEAD_OPTIONS = [7, 3, 1, 0] as const;
export const MINUTE_LEAD_OPTIONS = [30, 60, 120, 180] as const;
export const DEFAULT_PREFS: Omit<CalendarPrefs, "timeZone"> = { leadDays: [7, 3, 1, 0], deadlineLeadDays: [3, 1], remindAtMinutes: 540, notifyChanges: true };

export const REMINDER_KINDS = ["DAYS", "MINUTES", "DEADLINE", "DATE"] as const;
export type EventReminderKind = (typeof REMINDER_KINDS)[number];

export interface ReminderRule {
  kind: EventReminderKind;
  /** Dias (DAYS, DEADLINE) ou minutos (MINUTES) de antecedência. */
  lead: number | null;
  /** Só em DATE. */
  at?: Date;
}

export interface RemindableEvent extends EventTiming {
  timeZone: string | null;
  lastsUntil: Date;
  registrationDeadline: Date | null;
}

type Clock = Pick<CalendarPrefs, "remindAtMinutes" | "timeZone">;

/** Instante de um lembrete; null quando a regra não se aplica ao evento (horário ou prazo desconhecido). */
export function reminderTime(e: RemindableEvent, rule: ReminderRule, prefs: Clock): Date | null {
  const { timeZone, remindAtMinutes } = prefs;
  if (rule.kind === "DATE") return rule.at ?? null;
  if (rule.lead === null) return null;
  if (rule.kind === "MINUTES") return e.allDay ? null : new Date(e.startsAt.getTime() - rule.lead * 60_000);
  if (rule.kind === "DEADLINE") {
    if (!e.registrationDeadline) return null;
    const day = zonedParts(e.registrationDeadline, timeZone);
    const at = zonedTimeToUtc(addDays(day, -rule.lead), remindAtMinutes, timeZone);
    // Prazo que termina de manhã: o aviso do próprio dia vem uma hora antes.
    return rule.lead === 0 ? new Date(Math.min(at.getTime(), e.registrationDeadline.getTime() - 60 * 60_000)) : at;
  }
  const { start } = eventDays({ ...e, timeZone }, timeZone);
  const at = zonedTimeToUtc(addDays(start, -rule.lead), remindAtMinutes, timeZone);
  // Evento que começa cedo: o aviso do dia vem pelo menos uma hora antes.
  return rule.lead === 0 && !e.allDay ? new Date(Math.min(at.getTime(), e.startsAt.getTime() - 60 * 60_000)) : at;
}

/** Regras padrão do perfil. */
export function defaultRules(prefs: Pick<CalendarPrefs, "leadDays" | "deadlineLeadDays">): ReminderRule[] {
  return [...prefs.leadDays.map((lead) => ({ kind: "DAYS" as const, lead })), ...prefs.deadlineLeadDays.map((lead) => ({ kind: "DEADLINE" as const, lead }))];
}

export interface PlannedReminder extends ReminderRule {
  remindAt: Date;
}

/** Lembretes que ainda vão acontecer. Antecedências que já passaram ficam de fora. */
export function planReminders(e: RemindableEvent, rules: ReminderRule[], prefs: Clock, now: Date): PlannedReminder[] {
  const seen = new Set<number>();
  return rules
    .flatMap((rule) => {
      const remindAt = reminderTime(e, rule, prefs);
      return remindAt && remindAt > now && remindAt < e.lastsUntil ? [{ ...rule, remindAt }] : [];
    })
    .sort((a, b) => a.remindAt.getTime() - b.remindAt.getTime())
    .filter((r) => !seen.has(r.remindAt.getTime()) && seen.add(r.remindAt.getTime()));
}

/** "7 dias antes", "No dia", "30 minutos antes", "3 dias antes do fim das inscrições". */
export function ruleLabel(rule: { kind: string; lead: number | null }): string {
  const n = rule.lead ?? 0;
  if (rule.kind === "DAYS") return n === 0 ? "No dia do evento" : n === 1 ? "Um dia antes" : `${n} dias antes`;
  if (rule.kind === "DEADLINE") return n === 0 ? "No último dia de inscrição" : n === 1 ? "Um dia antes do fim das inscrições" : `${n} dias antes do fim das inscrições`;
  if (rule.kind === "MINUTES") return minutesLabel(n);
  return "Data marcada por você";
}

export function minutesLabel(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return minutes === 60 ? "Uma hora antes" : `${minutes / 60} horas antes`;
  return `${minutes} minutos antes`;
}

/** Título e texto da notificação, escritos na hora de avisar: valem mesmo que a data tenha mudado. */
export function reminderMessage(
  e: RemindableEvent & { title: string; venue: string | null; city: string | null; format: "ONSITE" | "ONLINE" | "HYBRID" | null },
  kind: string,
  viewerZone: string,
  now: Date,
): { title: string; body: string } {
  const place = e.format === "ONLINE" ? "Online" : [e.venue, e.city].filter(Boolean).join(", ");
  const when = whenText(e, viewerZone, now);
  if (kind === "DEADLINE" && e.registrationDeadline) {
    const [today, last] = [zonedParts(now, viewerZone), zonedParts(e.registrationDeadline, viewerZone)];
    const label = sameDay(today, last) ? "hoje" : sameDay(addDays(today, 1), last) ? "amanhã" : `em ${String(last.day).padStart(2, "0")}/${String(last.month).padStart(2, "0")}`;
    return { title: `Inscrições até ${label === "hoje" || label === "amanhã" ? label : label.replace("em ", "")}: ${e.title}`, body: `O evento é ${when}${place ? `, ${place}` : ""}.` };
  }
  const minutes = Math.round((e.startsAt.getTime() - now.getTime()) / 60_000);
  const soon = !e.allDay && minutes > 0 && minutes <= 180;
  const label = soon ? (minutes >= 90 ? `Começa em ${Math.round(minutes / 60)} horas` : minutes >= 55 ? "Começa em uma hora" : `Começa em ${minutes} minutos`) : countdown(e, viewerZone, now);
  const head = label === "Hoje" ? "É hoje" : label === "Amanhã" ? "É amanhã" : label;
  return { title: `${head}: ${e.title}`, body: `${when}${place ? `, ${place}` : ""}.` };
}
