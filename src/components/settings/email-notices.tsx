"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { CircleCheck, MailCheck, TriangleAlert } from "lucide-react";
import { connectEmailNoticesAction } from "@/modules/notifications/settings-actions";
import { ButtonLink } from "@/components/ui/button";
import { Checkbox, Field, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { TestChannel, TurnOffChannel } from "./telegram-notices";

const GMAIL = "/configuracoes/integracoes/gmail";

/** Perfis com o envio pelo Gmail já configurado: qualquer um deles pode mandar os avisos da conta. */
export interface EmailSenderView {
  profileId: string;
  label: string;
  working: boolean;
}

export function EmailNotices({ to, senders, current, consented, terms }: { to: string; senders: EmailSenderView[]; current: string | null; consented: boolean; terms: string }) {
  const [state, action] = useActionState(connectEmailNoticesAction, undefined);
  const active = senders.find((s) => s.profileId === current);

  if (active && consented)
    return (
      <div className="flex flex-col gap-4">
        {active.working ? (
          <p className="flex items-start gap-2 text-[13px] text-fg-muted">
            <CircleCheck className="mt-px size-4 shrink-0 text-success" aria-hidden />
            <span>
              Saem pelo Gmail de {active.label} para <span className="break-all text-fg">{to}</span>.
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-2 text-[13px] text-warning">
            <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
            <span>
              O Gmail de {active.label} parou de responder, e os avisos por e-mail esperam ele voltar.{" "}
              <Link href={GMAIL} className="text-accent hover:underline">
                Abrir Envio pelo Gmail
              </Link>
            </span>
          </p>
        )}
        <div className="flex flex-wrap items-start gap-2">
          {active.working ? <TestChannel channel="email" /> : null}
          <TurnOffChannel channel="email" confirmLabel="Confirmar: só os avisos param" />
        </div>
      </div>
    );

  const working = senders.filter((s) => s.working);
  if (!working.length)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[13px] leading-relaxed text-fg-muted">Os avisos saem pelo mesmo script gratuito do Gmail que envia as suas candidaturas. Conecte o Gmail de um perfil e volte aqui.</p>
        <ButtonLink href={GMAIL} variant="secondary">
          <MailCheck aria-hidden /> Conectar o Gmail
        </ButtonLink>
      </div>
    );

  return (
    <form action={action} className="flex flex-col gap-4">
      <p className="text-[13px] leading-relaxed text-fg-muted">
        Chegam em <span className="break-all text-fg">{to}</span>, o e-mail da sua conta.
      </p>
      {working.length > 1 ? (
        <Field label="Enviar pelo Gmail de" htmlFor="email-profile">
          <Select id="email-profile" name="profileId" defaultValue={working[0]!.profileId} className="max-w-sm">
            {working.map((s) => (
              <option key={s.profileId} value={s.profileId}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="profileId" value={working[0]!.profileId} />
      )}
      {consented ? null : (
        <div className="rounded-xl border border-accent/20 bg-accent/[0.04] p-4">
          <Checkbox name="consent" label="Autorizo os avisos por e-mail" help={terms} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Ligando…">
          <MailCheck aria-hidden /> Ligar os avisos por e-mail
        </SubmitButton>
        {state && !state.ok ? <FormMessage state={state} /> : null}
      </div>
    </form>
  );
}
