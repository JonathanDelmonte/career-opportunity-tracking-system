"use client";

import { useActionState, useState } from "react";
import { saveWeightsAction } from "@/modules/market/actions";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";

export interface WeightField {
  key: string;
  label: string;
  question: string;
  value: number;
  standard: number;
}

/** Quanto cada parte pesa na nota, de 0 (não conta) a 5. */
export function WeightsForm({ profileId, fields, max }: { profileId: string; fields: WeightField[]; max: number }) {
  const [state, action] = useActionState(saveWeightsAction, undefined);
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const nothing = fields.every((f) => values[f.key] === 0);
  const custom = fields.some((f) => values[f.key] !== f.standard);
  return (
    <form action={action} className="flex flex-col gap-5">
      <input type="hidden" name="_profileId" value={profileId} />
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2 xl:grid-cols-3">
        {fields.map((f) => (
          <div key={f.key} className="flex flex-col">
            <label htmlFor={`peso-${f.key}`} className="flex items-baseline justify-between gap-3 text-sm font-medium text-fg">
              {f.label}
              <span className="num text-[13px] font-normal text-fg-muted">{values[f.key] === 0 ? "não conta" : `peso ${values[f.key]}`}</span>
            </label>
            <span id={`peso-${f.key}-msg`} className="text-[13px] leading-snug text-fg-subtle">
              {f.question}
            </span>
            <input
              id={`peso-${f.key}`}
              name={f.key}
              type="range"
              min={0}
              max={max}
              step={1}
              value={values[f.key]}
              aria-describedby={`peso-${f.key}-msg`}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: Number(e.target.value) }))}
              className="mt-1 h-8 w-full cursor-pointer accent-accent"
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton variant="accent" disabled={nothing} pendingLabel="Refazendo…">
          Refazer o ranking
        </SubmitButton>
        {/* Escondido, e não removido: fora da página, o botão perderia o envio que o próprio clique começou. */}
        <SubmitButton name="acao" value="padrao" variant="ghost" hidden={!custom} onClick={() => setValues(Object.fromEntries(fields.map((f) => [f.key, f.standard])))}>
          Voltar aos pesos padrão
        </SubmitButton>
        {nothing ? <span className="text-[13px] text-fg-subtle">Pelo menos um item precisa ter peso.</span> : null}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
