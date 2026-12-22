"use client";

import { useActionState } from "react";
import { CirclePause } from "lucide-react";
import { pauseSendingAction, saveLimitsAction } from "@/modules/applications/settings-actions";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { MultiChoice, Switch } from "@/components/ui/choice";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { TimeZoneSelect } from "./time-zone-select";

export interface LimitsView {
  dailyLimit: number;
  weeklyLimit: number;
  sourceDailyLimit: number;
  operationDailyLimit: number;
  minIntervalMinutes: number;
  maxErrors: number;
  weekdays: number[];
  /** "08:00" */
  windowStart: string;
  windowEnd: string;
  timeZone: string;
  formAutoSubmit: boolean;
}

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((label, i) => ({ value: String(i + 1), label }));

const wide = "@md:col-span-2";

export function LimitsForm({ profileId, values, minorBlocked }: { profileId: string; values: LimitsView; minorBlocked: boolean }) {
  const [state, action] = useActionState(saveLimitsAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const amount = (name: keyof LimitsView, label: string, hint?: string) => (
    <Field label={label} htmlFor={name} error={e(name)} hint={hint}>
      <Input id={name} name={name} inputMode="numeric" maxLength={4} defaultValue={pickValue(state, name, values[name])} aria-invalid={e(name) ? true : undefined} className="@md:max-w-40" />
    </Field>
  );

  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title="Quantas candidaturas" description="Valem para o que o Farol envia: a fila da extensão e os e-mails. O que você envia por conta própria entra na conta, mas nunca é bloqueado.">
        {amount("dailyLimit", "Por dia")}
        {amount("weeklyLimit", "Em 7 dias")}
        {amount("sourceDailyLimit", "Por dia, da mesma fonte")}
        {amount("operationDailyLimit", "Por dia, da mesma operação de busca")}
        {amount("minIntervalMinutes", "Intervalo entre uma e outra", "Em minutos.")}
        {amount("maxErrors", "Pausar depois de quantos erros seguidos", "Os envios só voltam quando você retomar.")}
      </FormCard>

      <FormCard title="Quando pode enviar" description="Fora destes dias e horários, o que você aprovou espera na fila.">
        <Field label="Dias" htmlFor="weekdays" group error={e("weekdays")} className={wide}>
          <MultiChoice id="weekdays" name="weekdays" label="Dias" options={WEEKDAYS} defaultValue={pickList(state, "weekdays", values.weekdays.map(String))} />
        </Field>
        <Field label="Das" htmlFor="windowStart" error={e("windowStart")}>
          <Input id="windowStart" name="windowStart" type="time" defaultValue={pickValue(state, "windowStart", values.windowStart)} className="@md:max-w-40" />
        </Field>
        <Field label="Até as" htmlFor="windowEnd" error={e("windowEnd")} hint="Horários iguais liberam o dia inteiro.">
          <Input id="windowEnd" name="windowEnd" type="time" defaultValue={pickValue(state, "windowEnd", values.windowEnd)} className="@md:max-w-40" />
        </Field>
        <Field label="Fuso horário" htmlFor="timeZone" error={e("timeZone")} className={wide}>
          <TimeZoneSelect id="timeZone" name="timeZone" defaultValue={pickValue(state, "timeZone", values.timeZone)} />
        </Field>
      </FormCard>

      <FormCard title="Clique em Enviar">
        {minorBlocked ? (
          <GuardianNotice profileId={profileId} className={wide}>
            Em perfis de menor de idade, o clique em Enviar é sempre da pessoa até ela ser registrada.
          </GuardianNotice>
        ) : (
          <Switch
            name="formAutoSubmit"
            label="Na fila, a extensão pode clicar em Enviar"
            help="Só nas candidaturas que você aprovou, com tudo respondido, e só em páginas sem login, teste, CAPTCHA ou caixa de aceite. Greenhouse, Lever e Ashby usam CAPTCHA: neles, o clique continua seu."
            defaultChecked={pickBool(state, "formAutoSubmit", values.formAutoSubmit)}
            className={wide}
          />
        )}
      </FormCard>
    </SaveForm>
  );
}

/** Interrompe na hora tudo o que o Farol envia. */
export function PauseSending({ profileId }: { profileId: string }) {
  const [state, action] = useActionState(pauseSendingAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="_profileId" value={profileId} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Pausando…">
        <CirclePause aria-hidden /> Pausar envios
      </SubmitButton>
      {state && !state.ok ? <FormMessage state={state} /> : null}
    </form>
  );
}
