"use client";

import { useActionState } from "react";
import { Globe } from "lucide-react";
import { searchWebAction } from "@/modules/events/actions";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

/** Uma busca na web gasta um crédito da chave da pessoa: só acontece por este botão. */
export function WebSearchButton({ profileId, href, again }: { profileId: string; href: string; again: boolean }) {
  const [state, action] = useActionState(searchWebAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_href" value={href} />
      <SubmitButton variant="secondary" pendingLabel="Buscando na web…">
        <Globe aria-hidden /> {again ? "Buscar de novo (1 crédito)" : "Buscar na web (1 crédito)"}
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
