"use client";

import { useActionState, useState } from "react";
import { AtSign, CheckCheck, Globe, Undo2 } from "lucide-react";
import { approveApplicationsAction, cancelApprovalAction, settleUncertainAction, switchChannelAction } from "@/modules/applications/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

/** Botões e formulários do painel de envio. O texto de cada situação fica no painel. */

export function ApproveButton({ profileId, applicationId, label, primary, disabled }: { profileId: string; applicationId: string; label: string; primary: boolean; disabled?: boolean }) {
  const [state, action] = useActionState(approveApplicationsAction, undefined);
  return (
    <form action={action} className="contents">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="id" value={applicationId} />
      <SubmitButton variant={primary ? "accent" : "secondary"} pendingLabel="Aprovando…" disabled={disabled}>
        <CheckCheck aria-hidden /> {label}
      </SubmitButton>
      {state && !state.ok ? <FormMessage state={state} className="order-last w-full" /> : null}
    </form>
  );
}

export function UndoApproval({ applicationId }: { applicationId: string }) {
  const [state, action] = useActionState(cancelApprovalAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="_applicationId" value={applicationId} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Desfazendo…">
        <Undo2 aria-hidden /> Desfazer aprovação
      </SubmitButton>
      {state && !state.ok ? <FormMessage state={state} className="w-full" /> : null}
    </form>
  );
}

/** Envio que ninguém sabe se saiu: a pessoa confere e diz. */
export function SettleUncertain({ submissionId }: { submissionId: string }) {
  const [state, action] = useActionState(settleUncertainAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="_submissionId" value={submissionId} />
      <SubmitButton size="sm" variant="secondary" name="wasSent" value="1" pendingLabel="Salvando…">
        Sim, a candidatura saiu
      </SubmitButton>
      <SubmitButton size="sm" variant="ghost" name="wasSent" value="0" pendingLabel="Salvando…">
        Não saiu
      </SubmitButton>
      {state && !state.ok ? <FormMessage state={state} className="w-full" /> : null}
    </form>
  );
}

/** A pessoa corrige o caminho: a vaga pede currículo por e-mail, ou é pelo site. `adEmail` é o endereço que está no anúncio. */
export function SwitchChannel({ applicationId, byEmail, adEmail }: { applicationId: string; byEmail: boolean; adEmail: string | null }) {
  const [state, action] = useActionState(switchChannelAction, undefined);
  const [open, setOpen] = useState(false);
  if (byEmail)
    return (
      <form action={action} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="_applicationId" value={applicationId} />
        <input type="hidden" name="channel" value="SITE" />
        <SubmitButton size="sm" variant="ghost" pendingLabel="Mudando…">
          <Globe aria-hidden /> A candidatura é pelo site
        </SubmitButton>
        {state && !state.ok ? <FormMessage state={state} className="w-full" /> : null}
      </form>
    );
  if (!open)
    return (
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <AtSign aria-hidden /> O anúncio pede currículo por e-mail
      </Button>
    );
  return (
    <form action={action} className="flex w-full flex-col gap-3" noValidate>
      <input type="hidden" name="_applicationId" value={applicationId} />
      <input type="hidden" name="channel" value="EMAIL" />
      <Field label="E-mail que recebe os currículos" htmlFor="switch-to" error={errorsFor(state, "to")}>
        <Input id="switch-to" name="to" type="email" inputMode="email" autoComplete="off" autoFocus maxLength={200} placeholder="vagas@empresa.com" defaultValue={pickValue(state, "to", adEmail)} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" variant="secondary" pendingLabel="Salvando…">
          Usar e-mail
        </SubmitButton>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
        {state && !state.ok && !state.fieldErrors ? <FormMessage state={state} className="w-full" /> : null}
      </div>
    </form>
  );
}
