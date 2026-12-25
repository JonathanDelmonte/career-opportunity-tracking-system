"use client";

import { useState, type ReactNode } from "react";
import { KeyRound } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { frequencyLabel, OBJECTIVE_MAX } from "@/modules/operations/options";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { ChoiceGroup, Switch, chipClass } from "@/components/ui/choice";
import { Checkbox, Field, Textarea } from "@/components/ui/field";
import { errorsFor, pickBool, pickValue } from "@/components/ui/form-controls";
import { FormCard } from "@/components/ui/save-form";

/** Partes iguais nos formulários de operação de vagas e de eventos. */

const wide = "@md:col-span-2";

export interface SourceChoice {
  value: string;
  label: string;
  description: string;
  needsKey: boolean;
}

/** Fontes em botões. As que precisam de chave só ligam depois de ela ser cadastrada. */
export function SourcePicker({ name, options, defaultValue, keyed }: { name: string; options: readonly SourceChoice[]; defaultValue: string[]; keyed: string[] }) {
  const [selected, setSelected] = useState<string[]>(defaultValue);
  return (
    <div className="grid grid-cols-1 gap-2 @lg:grid-cols-2">
      {selected.map((s) => (
        <input key={s} type="hidden" name={name} value={s} />
      ))}
      {options.map((o) => {
        const missingKey = o.needsKey && !keyed.includes(o.value);
        const on = selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            disabled={missingKey && !on}
            onClick={() => setSelected((v) => (on ? v.filter((x) => x !== o.value) : [...v, o.value]))}
            className={cn(chipClass(on), "flex-col items-start gap-1 py-2.5 disabled:cursor-not-allowed disabled:opacity-60")}
          >
            <span className="flex w-full items-center justify-between gap-2 font-medium text-fg">
              {o.label}
              {o.needsKey ? (
                <span className={cn("inline-flex items-center gap-1 text-[11px] font-normal", missingKey ? "text-warning" : "text-fg-subtle")}>
                  <KeyRound className="size-3" aria-hidden />
                  {missingKey ? "precisa de chave" : "chave cadastrada"}
                </span>
              ) : null}
            </span>
            <span className="text-xs font-normal leading-snug text-fg-subtle">{o.description}</span>
          </button>
        );
      })}
    </div>
  );
}

/** O que a pessoa quer com a busca, nas palavras dela. */
export function ObjectiveField({ state, value, placeholder, hint }: { state: FormState; value: string; placeholder: string; hint: string }) {
  return (
    <Field label="Objetivo" htmlFor="objective" error={errorsFor(state, "objective")} hint={hint} className={wide}>
      <Textarea id="objective" name="objective" rows={2} maxLength={OBJECTIVE_MAX} defaultValue={pickValue(state, "objective", value)} placeholder={placeholder} />
    </Field>
  );
}

export function FrequencyField({ state, value, intervals }: { state: FormState; value: number; intervals: readonly number[] }) {
  return (
    <Field label="Com que frequência" htmlFor="intervalMinutes" group error={errorsFor(state, "intervalMinutes")} className={wide}>
      <ChoiceGroup
        id="intervalMinutes"
        name="intervalMinutes"
        label="Com que frequência"
        options={intervals.map((m) => ({ value: String(m), label: frequencyLabel(m) }))}
        defaultValue={pickValue(state, "intervalMinutes", value)}
      />
    </Field>
  );
}

/** Busca automática, avisos e, na primeira vez, a autorização do perfil. */
export function ExecutionCard({
  state,
  profileId,
  values,
  hasConsent,
  consentTerms,
  minorBlocked,
  autoHelp,
  notifyLabel,
  children,
}: {
  state: FormState;
  profileId: string;
  values: { autoRun: boolean; notify: boolean; notifyOutside: boolean };
  hasConsent: boolean;
  consentTerms: string;
  minorBlocked: boolean;
  autoHelp: string;
  notifyLabel: string;
  /** Campos que só valem com a busca automática ligada. */
  children?: ReactNode;
}) {
  const [autoRun, setAutoRun] = useState(pickBool(state, "autoRun", values.autoRun && !minorBlocked));
  const [notify, setNotify] = useState(pickBool(state, "notify", values.notify));
  const e = (name: string) => errorsFor(state, name);
  return (
    <FormCard title="Execução">
      {minorBlocked ? (
        <GuardianNotice profileId={profileId} className={wide}>
          Em perfis de menor de idade, a busca automática só liga depois dela. Dá para executar a operação à mão.
        </GuardianNotice>
      ) : null}
      <Switch name={minorBlocked ? undefined : "autoRun"} label="Buscar sozinha" help={autoHelp} checked={autoRun} onChange={(on) => setAutoRun(on && !minorBlocked)} className={wide} />
      {children ? <div className={autoRun ? "contents" : "hidden"}>{children}</div> : null}
      <Switch
        name="notify"
        label={notifyLabel}
        help="No sino do Farol, só nas execuções automáticas."
        checked={notify}
        onChange={setNotify}
        className={wide}
      />
      {/* Escondido, e não removido: a escolha continua a mesma se os avisos forem desligados e ligados de novo. */}
      <div className={notify ? "contents" : "hidden"}>
        <Switch
          name="notifyOutside"
          label="Avisar também fora do Farol"
          help="No celular, no e-mail ou no Telegram, conforme o que você escolheu em Avisos fora do Farol."
          defaultChecked={pickBool(state, "notifyOutside", values.notifyOutside)}
          className={wide}
        />
      </div>
      {autoRun && !hasConsent ? (
        <div className={cn(wide, "rounded-xl border border-accent/20 bg-accent/[0.04] p-4")}>
          <Checkbox name="consent" label="Autorizo as buscas automáticas deste perfil" help={consentTerms} defaultChecked={pickBool(state, "consent", false)} />
          {e("consent") ? (
            <p id="consent-msg" role="alert" className="mt-2 text-[13px] text-danger">
              {e("consent")![0]}
            </p>
          ) : null}
        </div>
      ) : null}
      {e("autoRun") ? (
        <p role="alert" className={cn(wide, "text-[13px] text-danger")}>
          {e("autoRun")![0]}
        </p>
      ) : null}
    </FormCard>
  );
}
