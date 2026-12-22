"use client";

import { useActionState } from "react";
import { CheckCheck } from "lucide-react";
import { markEventsSeenAction } from "@/modules/events/actions";
import { SubmitButton } from "@/components/ui/form-controls";

export function MarkEventsSeen({ profileId, operationId }: { profileId: string; operationId: string }) {
  const [state, action] = useActionState(markEventsSeenAction, undefined);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_operationId" value={operationId} />
      <SubmitButton variant="ghost" size="sm">
        <CheckCheck aria-hidden /> Marcar todos como vistos
      </SubmitButton>
      {state && !state.ok ? (
        <span role="alert" className="text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
