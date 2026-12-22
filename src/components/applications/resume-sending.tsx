"use client";

import { useActionState } from "react";
import { Play } from "lucide-react";
import { resumeSendingAction } from "@/modules/applications/settings-actions";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

/** Tira os envios da pausa. O que estava na fila volta a sair, dentro dos limites. */
export function ResumeSending({ profileId }: { profileId: string }) {
  const [state, action] = useActionState(resumeSendingAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Retomando…">
        <Play aria-hidden /> Retomar envios
      </SubmitButton>
      {state && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}
