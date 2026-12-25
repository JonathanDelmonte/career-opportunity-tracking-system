"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { CheckCheck, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { checkEventAction, confirmEventAction, deleteEventAction } from "@/modules/events/actions";
import { buttonClass } from "@/components/ui/button";
import { ConfirmSubmit, SubmitButton } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

/** Ações de um evento que é do perfil: editar, conferir a página, confirmar os dados e excluir. */
export function OwnEventActions({ eventId, canCheck, needsConfirm }: { eventId: string; canCheck: boolean; needsConfirm: boolean }) {
  const [checkState, check] = useActionState(checkEventAction, undefined);
  const [confirmState, confirm] = useActionState(confirmEventAction, undefined);
  const [deleteState, remove] = useActionState(deleteEventAction, undefined);
  const last = [checkState, confirmState, deleteState].filter((s) => s?.message).sort((a, b) => (b!.nonce ?? 0) - (a!.nonce ?? 0))[0];
  const id = <input type="hidden" name="_eventId" value={eventId} />;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {needsConfirm ? (
          <form action={confirm}>
            {id}
            <SubmitButton variant="secondary" size="sm">
              <CheckCheck aria-hidden /> Conferi os dados
            </SubmitButton>
          </form>
        ) : null}
        <Link href={`/eventos/${eventId}/editar`} className={buttonClass("ghost", "sm")}>
          <Pencil aria-hidden /> Editar
        </Link>
        {canCheck ? (
          <form action={check}>
            {id}
            <SubmitButton variant="ghost" size="sm" pendingLabel="Conferindo…">
              <RefreshCw aria-hidden /> Conferir a página agora
            </SubmitButton>
          </form>
        ) : null}
        <form action={remove}>
          {id}
          <ConfirmSubmit confirmLabel="Confirmar: excluir evento" icon={<Trash2 aria-hidden />}>
            Excluir
          </ConfirmSubmit>
        </form>
      </div>
      {last ? (
        <p role="status" className={cn("text-[13px]", last.ok ? "text-success" : "text-warning")}>
          {last.message}
        </p>
      ) : null}
    </div>
  );
}
