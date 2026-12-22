"use client";

import { useActionState } from "react";
import { RefreshCw, Rss } from "lucide-react";
import { followAgendaAction, refreshAgendaAction, unfollowAgendaAction } from "@/modules/events/calendar-actions";
import { Field, Input } from "@/components/ui/field";
import { ConfirmSubmit, errorsFor, FormMessage, pickValue, SubmitButton } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

/** Acompanhar uma agenda pelo endereço dela. */
export function FollowAgendaForm({ profileId }: { profileId: string }) {
  const [state, action] = useActionState(followAgendaAction, undefined);
  const error = errorsFor(state, "address");
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <Field label="Endereço da agenda" htmlFor="address" error={error}>
        <Input
          // Depois de acompanhar, o campo volta vazio para a próxima.
          key={state?.ok ? state.nonce : "address"}
          id="address"
          name="address"
          inputMode="url"
          autoComplete="off"
          defaultValue={pickValue(state, "address", "")}
          placeholder="meetup.com/nome-do-grupo"
          aria-invalid={error ? true : undefined}
          aria-describedby="address-msg"
        />
      </Field>
      {error ? null : <FormMessage state={state} />}
      <SubmitButton variant="accent" pendingLabel="Lendo a agenda…" className="self-start">
        <Rss aria-hidden /> Acompanhar
      </SubmitButton>
    </form>
  );
}

export function AgendaActions({ agendaId }: { agendaId: string }) {
  const [read, refresh] = useActionState(refreshAgendaAction, undefined);
  const [gone, unfollow] = useActionState(unfollowAgendaAction, undefined);
  const last = read ?? gone;
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <div className="flex flex-wrap items-center gap-1">
        <form action={refresh}>
          <input type="hidden" name="_agendaId" value={agendaId} />
          <SubmitButton size="sm" variant="ghost" pendingLabel="Lendo…">
            <RefreshCw aria-hidden /> Ler agora
          </SubmitButton>
        </form>
        <form action={unfollow}>
          <input type="hidden" name="_agendaId" value={agendaId} />
          <ConfirmSubmit confirmLabel="Confirmar: deixar de acompanhar">Deixar de acompanhar</ConfirmSubmit>
        </form>
      </div>
      {last?.message ? (
        <p role="status" className={cn("text-xs", last.ok ? "text-success" : "text-warning")}>
          {last.message}
        </p>
      ) : null}
    </div>
  );
}
