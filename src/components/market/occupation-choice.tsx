"use client";

import { useActionState } from "react";
import { Check, Pin } from "lucide-react";
import { saveOccupationAction } from "@/modules/market/actions";
import { SubmitButton } from "@/components/ui/form-controls";

/** Torna a profissão a padrão das comparações de países do perfil. */
export function OccupationChoice({ profileId, slug, chosen }: { profileId: string; slug: string; chosen: boolean }) {
  const [state, action] = useActionState(saveOccupationAction, undefined);
  if (chosen)
    return (
      <span role="status" className="inline-flex h-9 items-center gap-2 px-1 text-sm text-fg-muted">
        <Check className="size-4 text-success" aria-hidden /> Usada nas suas comparações
      </span>
    );
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="occupation" value={slug} />
      <SubmitButton variant="secondary" pendingLabel="Salvando…">
        <Pin aria-hidden /> Usar nas comparações
      </SubmitButton>
      {state && !state.ok ? <span className="text-xs text-danger">{state.message}</span> : null}
    </form>
  );
}
