"use client";

import { useActionState } from "react";
import { Bookmark } from "lucide-react";
import { saveFoundJobAction } from "@/modules/job-search/actions";
import { SubmitButton } from "@/components/ui/form-controls";

/** Guarda nas Oportunidades uma vaga da pesquisa avulsa. A página se atualiza e o cartão passa a dizer "Salva". */
export function SaveFound({ profileId, opportunityId }: { profileId: string; opportunityId: string }) {
  const [state, action] = useActionState(saveFoundJobAction, undefined);
  return (
    <form action={action} className="contents">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_opportunityId" value={opportunityId} />
      <SubmitButton variant="ghost" size="sm" pendingLabel="Salvando…">
        <Bookmark aria-hidden /> Salvar
      </SubmitButton>
      {state && !state.ok ? (
        <span role="alert" className="text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
