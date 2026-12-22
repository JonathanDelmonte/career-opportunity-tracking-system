"use client";

import { useActionState } from "react";
import { Ban, Trash2 } from "lucide-react";
import { deleteAccountAction } from "@/modules/account/actions";
import { revokeEmailAlertsAction } from "@/modules/alerts/actions";
import { revokeApplicationConsentAction } from "@/modules/applications/settings-actions";
import { revokeAutomatedSearchAction } from "@/modules/operations/actions";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

const REVOKE = {
  automated_search: { action: revokeAutomatedSearchAction, confirm: "Confirmar: pausa as buscas de vagas" },
  automated_event_search: { action: revokeAutomatedSearchAction, confirm: "Confirmar: pausa as operações de eventos" },
  email_alerts: { action: revokeEmailAlertsAction, confirm: "Confirmar: o script passa a ser recusado" },
  browser_extension: { action: revokeApplicationConsentAction, confirm: "Confirmar: desconecta os navegadores" },
  email_sending: { action: revokeApplicationConsentAction, confirm: "Confirmar: cancela os e-mails na fila" },
  automation: { action: revokeApplicationConsentAction, confirm: "Confirmar: desliga o modo automático" },
} as const;

export type RevocableConsent = keyof typeof REVOKE;

/** Revoga um consentimento de perfil e desfaz na hora o que dependia dele. */
export function RevokeConsentForm({ kind, profileId }: { kind: RevocableConsent; profileId: string }) {
  const [state, action] = useActionState(REVOKE[kind].action, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="kind" value={kind} />
      <ConfirmSubmit confirmLabel={REVOKE[kind].confirm} icon={<Ban aria-hidden />}>
        Revogar
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  );
}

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
