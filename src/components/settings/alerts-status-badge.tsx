import type { AlertsStatus } from "@/modules/alerts/service";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const STATUS: Record<AlertsStatus, { tone: BadgeTone; label: string }> = {
  ok: { tone: "success", label: "Ligado" },
  waiting: { tone: "accent", label: "À espera do primeiro alerta" },
  outdated: { tone: "warning", label: "Troque o script" },
  blocked: { tone: "warning", label: "Falta a autorização do responsável" },
};

/** Situação dos alertas de vagas por e-mail num perfil. */
export function AlertsStatusBadge({ status }: { status: AlertsStatus | null }) {
  return status ? <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge> : <Badge>Não ligado</Badge>;
}
