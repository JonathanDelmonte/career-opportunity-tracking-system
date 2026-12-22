"use client";

import { useActionState } from "react";
import { saveAiSettingsAction } from "@/modules/ai/actions";
import { Switch } from "@/components/ui/choice";
import { Field, Input, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";

export interface RouteOptionView {
  /** "provedor:modelo" */
  value: string;
  label: string;
  /** Custo estimado de uma tarefa típica de cada tipo ("grátis", "≈ US$ 0,05"...). */
  estimate: Record<string, string>;
  /** Aviso para um tipo de tarefa (ex.: não cabe no limite por minuto do plano gratuito). */
  warning?: Record<string, string>;
}

export interface RouteKindView {
  kind: string;
  label: string;
  description: string;
  chosen: string[];
  /** Ordem usada quando nada é escolhido. */
  automatic: string;
}

export interface AiSettingsFormView {
  monthlyLimitUsd: string;
  autoAnalysis: boolean;
  autoAnalysisDailyMax: number;
  maxRouteEntries: number;
  options: RouteOptionView[];
  kinds: RouteKindView[];
}

const ORDINAL = ["1ª opção", "2ª opção (se a 1ª falhar)", "3ª opção"];

export function AiSettingsForm({ view }: { view: AiSettingsFormView }) {
  const [state, action] = useActionState(saveAiSettingsAction, undefined);
  const e = (n: string) => errorsFor(state, n);
  const hasOptions = view.options.length > 0;

  return (
    <form action={action} className="@container flex flex-col gap-6" noValidate>
      <div className="grid grid-cols-1 gap-x-4 gap-y-4 @md:grid-cols-2">
        <Field
          label="Limite de gasto por mês (US$)"
          htmlFor="ai-monthly-limit"
          error={e("monthlyLimit")}
          hint="Antes de cada chamada paga, o pior caso é reservado: ao atingir o limite, as tarefas pagas param até o mês seguinte. 0 = só planos gratuitos."
        >
          <Input id="ai-monthly-limit" name="monthlyLimit" inputMode="decimal" defaultValue={view.monthlyLimitUsd} />
        </Field>
        <Field
          label="Análises automáticas por dia"
          htmlFor="ai-auto-daily"
          error={e("autoAnalysisDailyMax")}
          hint="Teto diário quando a análise automática está ligada (de 1 a 50)."
        >
          <Input id="ai-auto-daily" name="autoAnalysisDailyMax" inputMode="numeric" defaultValue={String(view.autoAnalysisDailyMax)} />
        </Field>
        <div className="@md:col-span-2">
          <Switch
            name="autoAnalysis"
            defaultChecked={view.autoAnalysis}
            label="Analisar sozinho as vagas novas"
            help="A cada rodada do agendador, as vagas novas dos últimos 7 dias sem impedimento de elegibilidade são analisadas, nos perfis que autorizaram a IA."
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-line pt-5">
        <div>
          <h3 className="text-sm font-semibold text-fg">Qual modelo faz cada tarefa</h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-fg-subtle">
            Se a 1ª opção falhar (limite do provedor, instabilidade, recusa), o Farol tenta a próxima. Sem escolha, usa os provedores com chave na ordem em que foram
            cadastrados. Os valores são estimativas para uma tarefa típica.
          </p>
        </div>
        {!hasOptions ? (
          <p className="text-[13px] text-fg-muted">Cadastre a chave de um provedor acima para escolher os modelos.</p>
        ) : (
          view.kinds.map((k) => (
            <fieldset key={k.kind} className="flex flex-col gap-3 rounded-xl border border-line p-4">
              <legend className="px-1 text-[13px] font-medium text-fg">{k.label}</legend>
              <p className="-mt-1 text-xs leading-relaxed text-fg-subtle">
                {k.description} Sem escolha: {k.automatic}.
              </p>
              <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
                {Array.from({ length: view.maxRouteEntries }, (_, i) => {
                  const current = k.chosen[i] ?? "";
                  const warn = view.options.find((o) => o.value === current)?.warning?.[k.kind];
                  return (
                    <Field key={i} label={ORDINAL[i] ?? `${i + 1}ª opção`} htmlFor={`route-${k.kind}-${i}`} hint={warn}>
                      <Select id={`route-${k.kind}-${i}`} name={`route.${k.kind}.${i}`} defaultValue={current}>
                        <option value="">{i === 0 ? "Automático" : "—"}</option>
                        {view.options.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label} · {o.estimate[k.kind]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  );
                })}
              </div>
            </fieldset>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendingLabel="Salvando…">Salvar preferências</SubmitButton>
        <FormMessage state={state} className="flex-1" />
      </div>
    </form>
  );
}
