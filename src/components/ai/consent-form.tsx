"use client";

import { useActionState } from "react";
import { ShieldCheck } from "lucide-react";
import { grantAiConsentAction, revokeAiConsentAction } from "@/modules/ai/actions";
import { Checkbox } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

export interface AiConsentView {
  profileId: string;
  profileLabel: string;
  grantedAt: string | null;
  /** Perfil de menor sem a autorização do responsável registrada. */
  blockedByGuardian: boolean;
  sent: readonly string[];
  neverSent: readonly string[];
}

/** O que vai e o que nunca vai para a IA (mesmo texto do registro de consentimento). */
export function AiDataLists({ sent, neverSent }: { sent: readonly string[]; neverSent: readonly string[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 text-[13px] leading-relaxed sm:grid-cols-2">
      <div>
        <p className="font-medium text-fg">O que é enviado</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-fg-muted">
          {sent.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-medium text-fg">O que nunca é enviado</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-fg-muted">
          {neverSent.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function AiConsentForm({ view, showLists = true }: { view: AiConsentView; showLists?: boolean }) {
  const [grantState, grant] = useActionState(grantAiConsentAction, undefined);
  const [revokeState, revoke] = useActionState(revokeAiConsentAction, undefined);

  if (view.grantedAt) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-fg-muted">
          <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden />
          <span>
            Uso de IA autorizado em <span className="text-fg">{view.grantedAt}</span> para o perfil {view.profileLabel}.
          </span>
        </p>
        <form action={revoke}>
          <input type="hidden" name="profileId" value={view.profileId} />
          <ConfirmSubmit confirmLabel="Revogar e cancelar a fila">Revogar</ConfirmSubmit>
        </form>
        <FormMessage state={revokeState} className="w-full" />
      </div>
    );
  }

  return (
    <form action={grant} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="profileId" value={view.profileId} />
      {showLists ? <AiDataLists sent={view.sent} neverSent={view.neverSent} /> : null}
      {view.blockedByGuardian ? (
        <p className="text-[13px] text-warning">
          Perfil de menor de idade: a IA só pode ser usada depois que a autorização do responsável estiver registrada em Dados pessoais.
        </p>
      ) : null}
      <Checkbox
        name="accept"
        label={`Autorizo enviar aos provedores de IA que eu cadastrar os dados profissionais do perfil ${view.profileLabel} listados acima, só para as tarefas que eu pedir ou ativar. Esses provedores ficam fora do Brasil (transferência internacional).`}
        help="Dá para revogar quando quiser em Configurações › Privacidade: novos envios param na hora e as tarefas na fila são canceladas."
        aria-invalid={errorsFor(grantState, "accept") ? true : undefined}
      />
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="accent" pendingLabel="Registrando…">
          Autorizar o uso de IA
        </SubmitButton>
        <FormMessage state={grantState} className="flex-1" />
      </div>
    </form>
  );
}
