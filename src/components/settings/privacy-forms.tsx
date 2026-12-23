"use client";

import { useActionState } from "react";
import { Ban, Trash2 } from "lucide-react";
import { deleteAccountAction } from "@/modules/account/actions";
import { revokeEmailAlertsAction } from "@/modules/alerts/actions";
import { revokeApplicationConsentAction } from "@/modules/applications/settings-actions";
import { disconnectCalendarAction } from "@/modules/calendars/actions";
import { disconnectChannelAction } from "@/modules/notifications/settings-actions";
import { revokeAutomatedSearchAction } from "@/modules/operations/actions";
import { disconnectMailboxAction } from "@/modules/replies/actions";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

const REVOKE = {
  automated_search: { action: revokeAutomatedSearchAction, confirm: "Confirmar: pausa as buscas de vagas" },
  automated_event_search: { action: revokeAutomatedSearchAction, confirm: "Confirmar: pausa as operações de eventos" },
  email_alerts: { action: revokeEmailAlertsAction, confirm: "Confirmar: o script passa a ser recusado" },
  browser_extension: { action: revokeApplicationConsentAction, confirm: "Confirmar: desconecta os navegadores" },
  email_sending: { action: revokeApplicationConsentAction, confirm: "Confirmar: cancela os e-mails na fila" },
  automation: { action: revokeApplicationConsentAction, confirm: "Confirmar: desliga o modo automático" },
  notice_push: { action: disconnectChannelAction, confirm: "Confirmar: tira todos os aparelhos", field: ["channel", "push"] },
  notice_email: { action: disconnectChannelAction, confirm: "Confirmar: só os avisos param", field: ["channel", "email"] },
  notice_telegram: { action: disconnectChannelAction, confirm: "Confirmar: apaga o token e a conversa", field: ["channel", "telegram"] },
  calendar_google: { action: disconnectCalendarAction, confirm: "Confirmar: desconecta o Google Agenda", field: ["provider", "google"] },
  calendar_microsoft: { action: disconnectCalendarAction, confirm: "Confirmar: desconecta o Outlook", field: ["provider", "microsoft"] },
  mailbox_google: { action: disconnectMailboxAction, confirm: "Confirmar: o script passa a ser recusado", field: ["provider", "google"] },
  mailbox_microsoft: { action: disconnectMailboxAction, confirm: "Confirmar: o Farol para de ler o Outlook", field: ["provider", "microsoft"] },
} as const;

export type RevocableConsent = keyof typeof REVOKE;

/** Revoga um consentimento, de um perfil ou da conta, e desfaz na hora o que dependia dele. */
export function RevokeConsentForm({ kind, profileId }: { kind: RevocableConsent; profileId: string | null }) {
  const consent = REVOKE[kind];
  const [name, value] = "field" in consent ? consent.field : ["kind", kind];
  const [state, action] = useActionState(consent.action, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      {profileId ? <input type="hidden" name="_profileId" value={profileId} /> : null}
      <input type="hidden" name={name} value={value} />
      <ConfirmSubmit confirmLabel={consent.confirm} icon={<Ban aria-hidden />}>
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
