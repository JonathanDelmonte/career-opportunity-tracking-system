"use client";

import { useActionState } from "react";
import { saveAiSettingsAction } from "@/modules/ai/provider-actions";
import { Switch } from "@/components/ui/choice";
import { Disclosure } from "@/components/ui/disclosure";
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

/** Um tipo de tarefa: recolhido, já diz quem o faz. */
function RouteFields({ kind: k, view }: { kind: RouteKindView; view: AiSettingsFormView }) {
  const chosen = k.chosen.map((value) => view.options.find((o) => o.value === value)?.label ?? value);
  return (
    <Disclosure title={k.label} summary={chosen.length ? `Sua escolha: ${chosen.join(" → ")}` : `Automático: ${k.automatic}`}>
      <div className="flex flex-col gap-4">
        <p className="text-[13px] leading-relaxed text-fg-subtle">{k.description}</p>
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-3">
          {Array.from({ length: view.maxRouteEntries }, (_, i) => {
            const current = k.chosen[i] ?? "";
            const warn = view.options.find((o) => o.value === current)?.warning?.[k.kind];
            return (
              <Field key={i} label={ORDINAL[i] ?? `${i + 1}ª opção`} htmlFor={`route-${k.kind}-${i}`} hint={warn}>
                <Select id={`route-${k.kind}-${i}`} name={`route.${k.kind}.${i}`} defaultValue={current}>
                  <option value="">{i === 0 ? "Automático" : "Nenhuma"}</option>
                  {view.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {[o.label, o.estimate[k.kind]].filter(Boolean).join(" · ")}
                    </option>
                  ))}
                </Select>
              </Field>
            );
          })}
        </div>
      </div>
    </Disclosure>
  );
}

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
            help="A cada rodada do agendador, as vagas novas dos últimos 7 dias sem impedimento de elegibilidade são analisadas, nos perfis que autorizaram a IA. As que chegam sem o anúncio, como as dos alertas por e-mail e as da ONU, esperam você colar o texto."
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-line pt-5">
        <div>
          <h3 className="text-sm font-semibold text-fg">Qual modelo faz cada tarefa</h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-fg-subtle">
            No automático, vale a ordem dos seus provedores. Escolha aqui só quando quiser um modelo específico para um tipo de tarefa: se a 1ª opção falhar (cota,
            instabilidade, recusa), o Farol tenta a próxima. Os valores são estimativas para uma tarefa típica.
          </p>
        </div>
        {!hasOptions ? (
          <p className="text-[13px] text-fg-muted">Cadastre um provedor acima para escolher os modelos.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {view.kinds.map((k) => (
              <RouteFields key={k.kind} kind={k} view={view} />
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pendingLabel="Salvando…">Salvar preferências</SubmitButton>
        <FormMessage state={state} className="flex-1" />
      </div>
    </form>
  );
}
