import { CalendarClock, CircleAlert, CircleCheck, CircleHelp, Clock, ListOrdered, Mail } from "lucide-react";
import type { CardNote } from "@/modules/applications/card";
import { cn } from "@/lib/utils";

const ICONS = { alert: CircleAlert, check: CircleCheck, clock: Clock, calendar: CalendarClock, mail: Mail, queue: ListOrdered, question: CircleHelp } as const;
const TONES = { neutral: "text-fg-subtle", accent: "text-accent", blue: "text-blue", success: "text-success", warning: "text-warning", danger: "text-danger" } as const;

/** Situação da candidatura em uma linha. A cor fica no ícone: o texto continua legível. */
export function CardNoteLine({ note, className }: { note: CardNote; className?: string }) {
  const Icon = ICONS[note.icon];
  return (
    <span className={cn("flex items-start gap-1.5 text-xs leading-4 text-fg-muted", className)}>
      <Icon className={cn("mt-px size-3.5 shrink-0", TONES[note.tone])} aria-hidden />
      <span className="min-w-0 break-words">{note.text}</span>
    </span>
  );
}
