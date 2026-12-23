"use client";

import { useActionState } from "react";
import { FilePlus2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { requestMarketReadingAction } from "@/modules/ai/actions";
import { createReportAction, deleteReportAction, redoReportAction } from "@/modules/market/reports/actions";
import type { ButtonVariant } from "@/components/ui/button";
import { ConfirmSubmit, FormMessage, SubmitButton } from "@/components/ui/form-controls";

/** Guarda os números de hoje em um relatório e abre a página dele. */
export function CreateReport({ profileId, countries, occupation, variant = "secondary" }: { profileId: string; countries?: string[]; occupation: string; variant?: ButtonVariant }) {
  const [state, action] = useActionState(createReportAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="kind" value={countries ? "COUNTRIES" : "OCCUPATION"} />
      <input type="hidden" name="countries" value={countries?.join(",") ?? ""} />
      <input type="hidden" name="occupation" value={occupation} />
      <SubmitButton variant={variant} pendingLabel="Criando…">
        <FilePlus2 aria-hidden /> Criar relatório
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function RedoReport({ reportId }: { reportId: string }) {
  const [state, action] = useActionState(redoReportAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Criando…">
        <RefreshCw aria-hidden /> Refazer com os números de hoje
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteReport({ reportId }: { reportId: string }) {
  const [state, action] = useActionState(deleteReportAction, undefined);
  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <ConfirmSubmit confirmLabel="Excluir de vez" icon={<Trash2 aria-hidden />}>
        Excluir
      </ConfirmSubmit>
      <FormMessage state={state} />
    </form>
  );
}

export function RequestReading({ reportId, again, disabled }: { reportId: string; again: boolean; disabled?: boolean }) {
  const [state, action] = useActionState(requestMarketReadingAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="reportId" value={reportId} />
      <SubmitButton size="sm" variant={again ? "secondary" : "accent"} pendingLabel="Pedindo…" disabled={disabled}>
        <Sparkles aria-hidden /> {again ? "Escrever de novo" : "Escrever com IA"}
      </SubmitButton>
      <FormMessage state={state} className="w-full" />
    </form>
  );
}
