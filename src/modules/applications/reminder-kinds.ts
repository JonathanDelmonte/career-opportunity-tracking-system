export const REMINDER_KINDS = ["INTERVIEW", "TASK", "FOLLOW_UP"] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

export const REMINDER_LABELS: Record<ReminderKind, string> = { INTERVIEW: "Entrevista", TASK: "Tarefa", FOLLOW_UP: "Acompanhamento" };

export const LEAD_OPTIONS = [
  { value: 0, label: "Na hora" },
  { value: 60, label: "1 hora antes" },
  { value: 180, label: "3 horas antes" },
  { value: 1440, label: "1 dia antes" },
  { value: 2880, label: "2 dias antes" },
] as const;

export const isReminderKind = (v: unknown): v is ReminderKind => (REMINDER_KINDS as readonly unknown[]).includes(v);
