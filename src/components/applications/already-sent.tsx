"use client";

import { useActionState, useState } from "react";
import { CircleCheck } from "lucide-react";
import { markSentAction } from "@/modules/applications/actions";
import { Button, type ButtonVariant } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

/** "Já enviei": registra o envio feito pela pessoa, com a data e a cópia dos documentos. */
export function AlreadySent({ applicationId, nowInput, variant = "ghost" }: { applicationId: string; nowInput: string; variant?: ButtonVariant }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(markSentAction, undefined);
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <CircleCheck aria-hidden /> Já enviei
      </Button>
      {open ? (
        <Dialog title="Registrar o envio" description="A candidatura passa para Enviada, com uma cópia do currículo, da carta e das respostas desta página." onClose={() => setOpen(false)}>
          <form action={action} className="flex flex-col gap-5" noValidate>
            <input type="hidden" name="_applicationId" value={applicationId} />
            <Field label="Quando você enviou" htmlFor="already-sent-at" error={errorsFor(state, "sentAt")}>
              <Input id="already-sent-at" name="sentAt" type="datetime-local" max={nowInput} defaultValue={pickValue(state, "sentAt", nowInput)} />
            </Field>
            <FormMessage state={state} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <SubmitButton variant="accent" pendingLabel="Registrando…">
                Registrar envio
              </SubmitButton>
            </div>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
