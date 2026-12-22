import { STATUS_LABELS, isConfirmed, missingText } from "@/modules/events/present";
import type { EventStatus } from "@/generated/prisma/enums";
import { Badge } from "@/components/ui/badge";

interface Props {
  event: { status: EventStatus; soldOut: boolean; missing: readonly string[]; missingSince: Date | null; minAge: number | null };
  /** Idade de quem está vendo, para avisar quando o evento não aceita. */
  age: number | null;
}

/** Situação de um evento: confirmado ou o que falta saber, cancelamento, lotação e idade mínima. */
export function EventBadges({ event, age }: Props) {
  const tooYoung = event.minAge !== null && age !== null && age < event.minAge;
  return (
    <>
      {event.status === "CANCELLED" ? (
        <Badge tone="danger">{STATUS_LABELS.CANCELLED}</Badge>
      ) : event.status === "POSTPONED" ? (
        <Badge tone="warning">{STATUS_LABELS.POSTPONED}</Badge>
      ) : event.missingSince ? (
        <Badge tone="warning">Saiu da fonte</Badge>
      ) : isConfirmed(event) ? (
        <Badge tone="success">Confirmado</Badge>
      ) : (
        <Badge>Falta {missingText(event.missing)}</Badge>
      )}
      {event.soldOut && event.status !== "CANCELLED" ? <Badge tone="warning">Esgotado</Badge> : null}
      {event.minAge ? <Badge tone={tooYoung ? "danger" : "neutral"}>{tooYoung ? `Só a partir de ${event.minAge} anos` : `A partir de ${event.minAge} anos`}</Badge> : null}
    </>
  );
}
