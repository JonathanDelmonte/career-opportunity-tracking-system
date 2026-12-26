"use client";

import { useActionState } from "react";
import { Search } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/form-controls";

/** Busca por frase: "Workshops gratuitos de inteligência artificial na Europa", "Estágio em marketing em Curitiba". */
export function PhraseBox({
  action,
  profileId,
  phrase,
  label,
  placeholder,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  profileId: string;
  phrase: string;
  /** Nome do campo para leitores de tela. */
  label: string;
  placeholder: string;
}) {
  const [state, submit] = useActionState(action, undefined);
  return (
    <form action={submit} role="search" className="flex flex-col gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-accent" aria-hidden />
          <Input
            // A frase é a da busca na tela: ao trocar de busca, o campo acompanha.
            key={phrase}
            name="q"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={300}
            defaultValue={phrase}
            aria-label={label}
            placeholder={placeholder}
            className="h-11 pl-10.5"
          />
        </div>
        <SubmitButton variant="accent" size="lg" pendingLabel="Buscando…">
          Buscar
        </SubmitButton>
      </div>
      {state && !state.ok ? (
        <p role="alert" className="text-[13px] text-danger">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
