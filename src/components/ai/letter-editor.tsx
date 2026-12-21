"use client";

import { useActionState, useRef, useState } from "react";
import { Check, Copy, Trash2 } from "lucide-react";
import { deleteLetterAction, updateLetterAction } from "@/modules/ai/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

export function CopyButton({ getText, label = "Copiar texto" }: { getText: () => string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(getText());
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copiado" : label}
    </Button>
  );
}

export function LetterEditor({ letter }: { letter: { id: string; title: string; body: string } }) {
  const [state, save] = useActionState(updateLetterAction, undefined);
  const [removeState, remove] = useActionState(deleteLetterAction, undefined);
  const body = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="flex flex-col gap-4">
      <form action={save} className="flex flex-col gap-4" noValidate>
        <input type="hidden" name="id" value={letter.id} />
        <Field label="Nome" htmlFor="letter-title" error={errorsFor(state, "title")}>
          <Input id="letter-title" name="title" maxLength={160} defaultValue={pickValue(state, "title", letter.title)} />
        </Field>
        <Field label="Texto" htmlFor="letter-body" error={errorsFor(state, "body")} hint="Edite à vontade antes de enviar. Revise nomes, datas e o cargo da vaga.">
          <Textarea id="letter-body" ref={body} name="body" rows={20} maxLength={8000} defaultValue={pickValue(state, "body", letter.body)} />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton pendingLabel="Salvando…">Salvar</SubmitButton>
          <CopyButton getText={() => body.current?.value ?? letter.body} />
          <FormMessage state={state} className="flex-1" />
        </div>
      </form>
      <form action={remove} className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <input type="hidden" name="id" value={letter.id} />
        <ConfirmSubmit confirmLabel="Excluir a carta" icon={<Trash2 aria-hidden />}>
          Excluir carta
        </ConfirmSubmit>
        <FormMessage state={removeState} className="flex-1" />
      </form>
    </div>
  );
}
