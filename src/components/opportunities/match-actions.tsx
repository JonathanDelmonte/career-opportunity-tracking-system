"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Bookmark, BookmarkCheck, Loader2, RotateCcw, X } from "lucide-react";
import { setMatchStatusAction } from "@/modules/opportunities/actions";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Status = "NEW" | "SAVED" | "DISCARDED";

function Action({ status, label, icon, variant }: { status: Status; label: string; icon: React.ReactNode; variant: "secondary" | "ghost" | "accent" }) {
  const { pending, data } = useFormStatus();
  const mine = pending && data?.get("status") === status;
  return (
    <button type="submit" name="status" value={status} disabled={pending} className={buttonClass(variant, "sm")}>
      {mine ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {label}
    </button>
  );
}

/** Salvar, descartar ou devolver às novas. */
export function MatchActions({ profileId, matchId, status, className }: { profileId: string; matchId: string; status: Status; className?: string }) {
  const [state, action] = useActionState(setMatchStatusAction, undefined);
  return (
    <form action={action} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_matchId" value={matchId} />
      {status === "SAVED" ? (
        <span className="inline-flex h-8 items-center gap-1.5 px-1 text-[13px] text-accent">
          <BookmarkCheck className="size-4" aria-hidden /> Salva
        </span>
      ) : (
        <Action status="SAVED" label="Salvar" icon={<Bookmark aria-hidden />} variant="secondary" />
      )}
      {status === "DISCARDED" || status === "SAVED" ? (
        <Action status="NEW" label={status === "SAVED" ? "Tirar das salvas" : "Restaurar"} icon={<RotateCcw aria-hidden />} variant="ghost" />
      ) : null}
      {status !== "DISCARDED" ? <Action status="DISCARDED" label="Descartar" icon={<X aria-hidden />} variant="ghost" /> : null}
      {state && !state.ok ? (
        <span role="alert" className="text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
