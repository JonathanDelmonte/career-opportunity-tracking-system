"use client";

import { useActionState, useState } from "react";
import { Ban, Trash2 } from "lucide-react";
import { blockCompanyAction, deleteApplicationAction, saveNotesAction } from "@/modules/applications/actions";
import { Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";
import { Panel } from "@/components/ui/layout";

export function Notes({ applicationId, notes, max }: { applicationId: string; notes: string; max: number }) {
  const [state, action] = useActionState(saveNotesAction, undefined);
  const [changed, setChanged] = useState(false);
  return (
    <Panel title="Observações">
      <form action={action} onSubmit={() => setChanged(false)} className="flex flex-col gap-3" noValidate>
        <input type="hidden" name="_applicationId" value={applicationId} />
        <Textarea
          name="notes"
          aria-label="Observações"
          rows={4}
          maxLength={max}
          placeholder="Contatos, impressões da entrevista, próximos passos…"
          defaultValue={pickValue(state, "notes", notes)}
          aria-invalid={errorsFor(state, "notes") ? true : undefined}
          onChange={() => setChanged(true)}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton size="sm" variant={changed ? "primary" : "secondary"} pendingLabel="Salvando…">
            Salvar
          </SubmitButton>
          {!changed ? <FormMessage state={state} className="flex-1" /> : null}
        </div>
      </form>
    </Panel>
  );
}

/** Bloquear a empresa no modo automático e excluir a candidatura. */
export function ApplicationOptions({ applicationId, company, blocked }: { applicationId: string; company: string | null; blocked: boolean }) {
  const [blockState, block] = useActionState(blockCompanyAction, undefined);
  const [removeState, remove] = useActionState(deleteApplicationAction, undefined);
  return (
    <div className="flex flex-col gap-1">
      {company ? (
        blocked ? (
          <p className="flex items-center gap-2 px-3 py-1.5 text-[13px] text-fg-subtle">
            <Ban className="size-4 shrink-0" aria-hidden /> O modo automático não prepara candidaturas para esta empresa.
          </p>
        ) : (
          <form action={block} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="_applicationId" value={applicationId} />
            <ConfirmSubmit confirmLabel={`Bloquear ${company.length > 24 ? "a empresa" : company}`} icon={<Ban aria-hidden />}>
              Bloquear a empresa no modo automático
            </ConfirmSubmit>
            <FormMessage state={blockState} className="w-full" />
          </form>
        )
      ) : null}
      <form action={remove} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="_applicationId" value={applicationId} />
        <ConfirmSubmit confirmLabel="Excluir tudo desta candidatura" icon={<Trash2 aria-hidden />}>
          Excluir candidatura
        </ConfirmSubmit>
        <FormMessage state={removeState} className="w-full" />
      </form>
    </div>
  );
}
