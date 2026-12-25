"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import Link from "@/components/ui/link";
import { Loader2, Radar } from "lucide-react";
import { runOperationNowAction } from "@/modules/operations/actions";
import { sourceDetail } from "@/modules/operations/options";
import { SOURCE_STATUS_LABELS, SOURCE_STATUS_TONES } from "@/modules/opportunities/labels";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form-controls";

function RunButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass("accent", "md")}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Radar aria-hidden />}
      {pending ? "Buscando…" : "Buscar agora"}
    </button>
  );
}

function Pending() {
  const { pending } = useFormStatus();
  return pending ? (
    <p role="status" className="text-[13px] text-fg-subtle">
      Consultando as fontes desta operação. Pode levar até um minuto.
    </p>
  ) : null;
}

/** "Buscar agora": executa a operação na hora e mostra o resultado de cada fonte. */
export function RunNow({ operationId, kind }: { operationId: string; kind: "JOBS" | "EVENTS" }) {
  const events = kind === "EVENTS";
  const [state, action] = useActionState(runOperationNowAction, undefined);
  const result = state?.data;
  // A situação de cada fonte já está no painel da página. Aqui ficam as que trouxeram algo ou falharam.
  const quiet = result?.sources.filter((s) => (s.status === "ok" || s.status === "up_to_date") && !s.matched) ?? [];
  const shown = result?.sources.filter((s) => !quiet.includes(s)) ?? [];
  return (
    <form action={action} className="flex flex-col items-stretch gap-3 sm:items-end">
      <input type="hidden" name="_operationId" value={operationId} />
      <RunButton />
      <Pending />
      {state?.message ? (
        <div className="flex w-full flex-col gap-2 sm:max-w-md">
          <FormMessage state={state} partial={result?.status === "PARTIAL"} />
          {result ? (
            <ul className="surface divide-y divide-line text-[13px]" aria-label="Resultado por fonte">
              {shown.map((s) => (
                <li key={s.source} className="flex flex-col gap-0.5 px-3 py-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-fg">{s.label}</span>
                    <Badge tone={SOURCE_STATUS_TONES[s.status]}>{SOURCE_STATUS_LABELS[s.status]}</Badge>
                  </span>
                  <span className="text-xs text-fg-subtle">
                    {sourceDetail(kind, { ...s, fetched: undefined })}
                  </span>
                </li>
              ))}
              {quiet.length ? (
                <li className="px-3 py-2 text-xs leading-relaxed text-fg-subtle">
                  {events ? "Sem evento que combine" : "Sem vaga compatível"}: {quiet.map((s) => s.label).join(", ")}.
                </li>
              ) : null}
            </ul>
          ) : null}
          {result && result.matched > 0 ? (
            <Link href={events ? `/eventos?operacao=${operationId}` : `/oportunidades?operacao=${operationId}&aba=all`} className={buttonClass("secondary", "sm", "self-start sm:self-end")}>
              {events ? "Ver os eventos" : "Ver as vagas"}
            </Link>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
