"use client";

import { useActionState, useRef } from "react";
import { Trash2 } from "lucide-react";
import { RESUME_LOCALES } from "@/lib/languages";
import { deleteAnswerAction, saveAnswerAction } from "@/modules/ai/actions";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

export interface AnswerEntryView {
  id: string;
  question: string;
  answer: string;
  language: string;
}

/** Nova resposta (manual) ou edição de uma existente. */
export function AnswerForm({ profileId, entry }: { profileId: string; entry?: AnswerEntryView }) {
  const [state, action] = useActionState(saveAnswerAction, undefined);
  const answer = useRef<HTMLTextAreaElement>(null);
  const id = entry?.id ?? "new";
  return (
    <form action={action} className="@container flex flex-col gap-3" noValidate key={entry ? undefined : state?.ok ? state.nonce : undefined}>
      <input type="hidden" name="profileId" value={profileId} />
      {entry ? <input type="hidden" name="id" value={entry.id} /> : null}
      <Field label="Pergunta" htmlFor={`answer-question-${id}`} error={errorsFor(state, "question")}>
        <Textarea id={`answer-question-${id}`} name="question" rows={2} maxLength={1000} defaultValue={pickValue(state, "question", entry?.question ?? "")} />
      </Field>
      <Field label="Resposta" htmlFor={`answer-text-${id}`} error={errorsFor(state, "answer")}>
        <Textarea id={`answer-text-${id}`} ref={answer} name="answer" rows={6} maxLength={4000} defaultValue={pickValue(state, "answer", entry?.answer ?? "")} />
      </Field>
      <div className="grid grid-cols-1 gap-3 @md:grid-cols-[minmax(0,14rem)_1fr] @md:items-end">
        <Field label="Idioma" htmlFor={`answer-language-${id}`}>
          <Select id={`answer-language-${id}`} name="language" defaultValue={entry?.language ?? "pt-BR"}>
            {RESUME_LOCALES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton size="sm" pendingLabel="Salvando…">
            {entry ? "Salvar" : "Adicionar ao banco"}
          </SubmitButton>
          {entry ? <CopyButton text={() => answer.current?.value ?? entry.answer} label="Copiar resposta" /> : null}
        </div>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteAnswerForm({ id }: { id: string }) {
  const [state, action] = useActionState(deleteAnswerAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmit confirmLabel="Excluir a resposta" icon={<Trash2 aria-hidden />}>
        Excluir
      </ConfirmSubmit>
      <FormMessage state={state} className="flex-1" />
    </form>
  );
}
