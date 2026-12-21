"use client";

import { useActionState } from "react";
import { Sparkles } from "lucide-react";
import { applySearchTermsAction, requestSearchTermsAction } from "@/modules/ai/actions";
import { Checkbox } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

export function SuggestTermsForm({ operationId, again, disabled }: { operationId: string; again: boolean; disabled?: boolean }) {
  const [state, action] = useActionState(requestSearchTermsAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="operationId" value={operationId} />
      <SubmitButton size="sm" variant={again ? "secondary" : "accent"} pendingLabel="Pedindo…" disabled={disabled}>
        <Sparkles aria-hidden /> {again ? "Sugerir outros termos" : "Sugerir termos com IA"}
      </SubmitButton>
      <FormMessage state={state} className="w-full" />
    </form>
  );
}

export interface TermOptionView {
  term: string;
  detail: string;
  present: boolean;
}

export function ApplyTermsForm({ taskId, terms, exclude, full }: { taskId: string; terms: TermOptionView[]; exclude: TermOptionView[]; full: { keywords: boolean; excluded: boolean } }) {
  const [state, action] = useActionState(applySearchTermsAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="taskId" value={taskId} />
      {terms.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium text-fg">Termos para buscar</legend>
          {terms.map((t) => (
            <Checkbox
              key={t.term}
              name="term"
              value={t.term}
              defaultChecked={!t.present && !full.keywords}
              disabled={t.present}
              label={t.present ? `${t.term} (já na operação)` : t.term}
              help={t.detail}
            />
          ))}
        </fieldset>
      ) : null}
      {exclude.length ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium text-fg">Palavras para excluir</legend>
          {exclude.map((t) => (
            <Checkbox
              key={t.term}
              name="exclude"
              value={t.term}
              defaultChecked={false}
              disabled={t.present}
              label={t.present ? `${t.term} (já excluída)` : t.term}
              help={t.detail}
            />
          ))}
        </fieldset>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" pendingLabel="Adicionando…">
          Adicionar os marcados à operação
        </SubmitButton>
        <FormMessage state={state} className="flex-1" />
      </div>
    </form>
  );
}
