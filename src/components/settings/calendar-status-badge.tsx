import type { CalendarStatus } from "@/modules/calendars/service";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const STATUS: Record<CalendarStatus, { tone: BadgeTone; label: string }> = {
  ok: { tone: "success", label: "Conectado" },
  failing: { tone: "warning", label: "Tentando de novo" },
  gone: { tone: "warning", label: "Calendário apagado" },
  expired: { tone: "danger", label: "Conectar de novo" },
};

/** Situação da gravação no Google Agenda ou no Outlook, nas listas. */
export function CalendarStatusBadge({ status }: { status: CalendarStatus | undefined }) {
  return status ? <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge> : <Badge>Não conectado</Badge>;
}
