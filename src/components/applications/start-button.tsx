"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { ArrowRight, Send } from "lucide-react";
import { startApplicationAction } from "@/modules/applications/actions";
import { STAGE_LABELS, type Stage } from "@/modules/applications/stages";
import { buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/form-controls";
import { StageDot } from "./stage-change";

/** "Candidatar-se": cria a candidatura da vaga e abre a página dela. Uma vaga da pesquisa avulsa (`opportunityId`) é salva antes. */
export function StartApplication({ profileId, variant = "accent", size = "md", ...job }: { profileId: string; variant?: ButtonVariant; size?: ButtonSize } & ({ matchId: string } | { opportunityId: string })) {
  const [state, action] = useActionState(startApplicationAction, undefined);
  return (
    <form action={action} className="contents">
      <input type="hidden" name="_profileId" value={profileId} />
      {"matchId" in job ? <input type="hidden" name="_matchId" value={job.matchId} /> : <input type="hidden" name="_opportunityId" value={job.opportunityId} />}
      <SubmitButton variant={variant} size={size} pendingLabel="Preparando…">
        <Send aria-hidden /> Candidatar-se
      </SubmitButton>
      {state && !state.ok ? (
        <span role="alert" className="w-full text-xs text-danger">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}

/** Vaga que já tem candidatura: a etapa e o caminho para ela. */
export function OpenApplication({ application, size = "sm", variant = "secondary" }: { application: { id: string; stage: Stage }; size?: ButtonSize; variant?: ButtonVariant }) {
  return (
    <Link href={`/candidaturas/${application.id}`} className={buttonClass(variant, size)}>
      {variant === "accent" ? null : <StageDot stage={application.stage} />}
      Candidatura{variant === "accent" ? "" : `: ${STAGE_LABELS[application.stage].toLowerCase()}`} <ArrowRight aria-hidden />
    </Link>
  );
}
