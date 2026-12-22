"use client";

import { useActionState } from "react";
import { Sparkles, X } from "lucide-react";
import { dismissWebPageAction, readWebPageAction } from "@/modules/events/actions";
import { SubmitButton } from "@/components/ui/form-controls";

/** "Ler com IA" e "Tirar da lista" de uma página encontrada na web. */
export function WebPageActions({ profileId, pageId, canRead }: { profileId: string; pageId: string; canRead: boolean }) {
  const [readState, read] = useActionState(readWebPageAction, undefined);
  const [dismissState, dismiss] = useActionState(dismissWebPageAction, undefined);
  const error = [readState, dismissState].find((s) => s && !s.ok);
  const fields = (
    <>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_pageId" value={pageId} />
    </>
  );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {canRead ? (
        <form action={read}>
          {fields}
          <SubmitButton size="sm" variant="secondary" pendingLabel="Pedindo…">
            <Sparkles aria-hidden /> Ler com IA
          </SubmitButton>
        </form>
      ) : null}
      <form action={dismiss}>
        {fields}
        <SubmitButton size="sm" variant="ghost">
          <X aria-hidden /> Tirar da lista
        </SubmitButton>
      </form>
      {error ? (
        <span role="alert" className="text-xs text-danger">
          {error.message}
        </span>
      ) : null}
    </div>
  );
}
