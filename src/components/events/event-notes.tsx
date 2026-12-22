"use client";

import { useActionState } from "react";
import { saveEventNotesAction } from "@/modules/events/actions";
import { Field, Textarea } from "@/components/ui/field";
import { errorsFor, FormMessage, pickValue, SubmitButton } from "@/components/ui/form-controls";

export function EventNotes({ profileId, eventId, notes }: { profileId: string; eventId: string; notes: string }) {
  const [state, action] = useActionState(saveEventNotesAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_eventId" value={eventId} />
      <Field label="Suas observações" htmlFor="notes" error={errorsFor(state, "notes")} hint="Ficam só no Farol: não vão para o calendário exportado.">
        <Textarea id="notes" name="notes" rows={4} maxLength={4000} defaultValue={pickValue(state, "notes", notes)} aria-describedby="notes-msg" />
      </Field>
      <FormMessage state={state} />
      <SubmitButton variant="secondary" pendingLabel="Salvando…" className="self-start">
        Salvar observações
      </SubmitButton>
    </form>
  );
}
