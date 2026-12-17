"use client";

import { useActionState } from "react";
import { Trash2 } from "lucide-react";
import { deleteAccountAction } from "@/modules/account/actions";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

export function DeleteAccountForm({ confirmation }: { confirmation: string }) {
  const [state, action] = useActionState(deleteAccountAction, undefined);
  return (
    <form action={action} className="flex max-w-md flex-col gap-4">
      <Field label="Senha" htmlFor="del-pw" error={errorsFor(state, "password")}>
        <Input id="del-pw" name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Field label={`Digite ${confirmation} para confirmar`} htmlFor="del-confirm" error={errorsFor(state, "confirmation")}>
        <Input id="del-confirm" name="confirmation" autoComplete="off" required />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="danger" pendingLabel="Excluindo…">
          <Trash2 aria-hidden /> Excluir conta definitivamente
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
