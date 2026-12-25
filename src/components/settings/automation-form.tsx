"use client";

import { useActionState, useState } from "react";
import Link from "@/components/ui/link";
import { saveAutomationAction } from "@/modules/applications/settings-actions";
import type { AutoCriteria } from "@/modules/applications/settings";
import { AD_LANGUAGES, CURRENCY_OPTIONS, SENIORITY_OPTIONS } from "@/modules/operations/options";
import { CONTRACT_TYPE_LABELS, SALARY_PERIOD_LABELS, WORK_MODE_LABELS, options } from "@/modules/profiles/labels";
import { cn } from "@/lib/utils";
import { CountriesPicker } from "@/components/profiles/country-fields";
import { GuardianNotice } from "@/components/profiles/guardian-notice";
import { ChoiceGroup, MultiChoice, Switch } from "@/components/ui/choice";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { TagInput } from "@/components/ui/list-input";
import { FormCard, SaveForm } from "@/components/ui/save-form";

export interface AutomationView {
  enabled: boolean;
  dailyMax: number;
  operationMax: number;
  coverLetter: boolean;
  sendEmail: boolean;
  criteria: AutoCriteria;
}

interface Props {
  profileId: string;
  values: AutomationView;
  hasConsent: boolean;
  consentTerms: string;
  /** Menor de idade sem a autorização do responsável registrada. */
  minorBlocked: boolean;
  /** O envio sem confirmação existe para este perfil? Se não, por quê. */
  unattended: "ok" | "minor" | "no_birth_date" | "no_gmail";
}

const wide = "@md:col-span-2";

export function AutomationForm({ profileId, values, hasConsent, consentTerms, minorBlocked, unattended }: Props) {
  const [state, action] = useActionState(saveAutomationAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const of = (name: string) => errorsFor(state, `criteria.${name}`);
  const c = values.criteria;
  const list = (name: "allowedCompanies" | "blockedCompanies" | "countries" | "cities" | "workModes" | "contractTypes" | "seniorities" | "languages") => pickList(state, name, c[name]);
  const [enabled, setEnabled] = useState(pickBool(state, "enabled", values.enabled && !minorBlocked));

  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />

      <FormCard
        title="Preparar candidaturas sozinho"
        description="A cada rodada de buscas, o Farol escolhe as vagas que atendem aos seus critérios, cria a candidatura e pede à IA o currículo e a carta. Elas param em “Aguardando aprovação”."
      >
        {minorBlocked ? (
          <GuardianNotice profileId={profileId} className={wide}>
            Em perfis de menor de idade, o modo automático só liga depois dela.
          </GuardianNotice>
        ) : null}
        <Switch
          name={minorBlocked ? undefined : "enabled"}
          label="Modo automático"
          help="Vale a partir da próxima rodada de buscas."
          checked={enabled}
          onChange={(on) => setEnabled(on && !minorBlocked)}
          className={wide}
        />
        {enabled && !hasConsent ? (
          <div className={cn(wide, "rounded-xl border border-accent/20 bg-accent/[0.04] p-4")}>
            <Checkbox name="consent" label="Autorizo o modo automático neste perfil" help={consentTerms} defaultChecked={pickBool(state, "consent", false)} />
          </div>
        ) : null}
        <Field label="No máximo por dia" htmlFor="dailyMax" error={e("dailyMax")} hint="Cada uma faz até três pedidos à sua IA.">
          <Input id="dailyMax" name="dailyMax" inputMode="numeric" maxLength={2} defaultValue={pickValue(state, "dailyMax", values.dailyMax)} className="@md:max-w-40" />
        </Field>
        <Field label="No máximo por operação, por dia" htmlFor="operationMax" error={e("operationMax")}>
          <Input id="operationMax" name="operationMax" inputMode="numeric" maxLength={2} defaultValue={pickValue(state, "operationMax", values.operationMax)} className="@md:max-w-40" />
        </Field>
        <Switch name="coverLetter" label="Preparar também a carta de apresentação" defaultChecked={pickBool(state, "coverLetter", values.coverLetter)} className={wide} />
        {unattended === "ok" ? (
          <Switch
            name="sendEmail"
            label="Enviar sem perguntar quando a vaga pede currículo por e-mail"
            help="Só com o currículo e a carta prontos e conferidos, dentro dos seus limites. As outras candidaturas continuam esperando a sua aprovação."
            defaultChecked={pickBool(state, "sendEmail", values.sendEmail)}
            className={wide}
          />
        ) : (
          <p className={cn(wide, "text-[13px] leading-snug text-fg-subtle")}>
            {unattended === "minor" ? (
              "Em perfil de menor de idade, toda candidatura espera a aprovação, inclusive as que saem por e-mail."
            ) : unattended === "no_birth_date" ? (
              "Para o Farol poder enviar sem perguntar quando a vaga pede currículo por e-mail, preencha antes a data de nascimento em Perfil › Dados pessoais."
            ) : (
              <>
                Quando a vaga pede currículo por e-mail, o Farol pode enviar sem perguntar. Para ter essa opção, conecte antes o{" "}
                <Link href="/configuracoes/integracoes/gmail" className="text-accent hover:underline">
                  envio pelo Gmail
                </Link>
                .
              </>
            )}
          </p>
        )}
      </FormCard>

      <FormCard title="Quais vagas" description="Deixe em branco o que não importa. Quando o anúncio não informa contrato, nível, idioma ou salário, a vaga não é descartada por isso.">
        <Field label="Compatibilidade mínima (%)" htmlFor="minScore" error={of("minScore")} hint="Nota da análise da IA. 75 ou mais é “Muito compatível”.">
          <Input id="minScore" name="minScore" inputMode="numeric" maxLength={3} defaultValue={pickValue(state, "minScore", c.minScore)} className="@md:max-w-40" />
        </Field>
        <Switch
          name="includeConditional"
          label="Incluir vagas com condições"
          help="Visto a pedir, idioma a conferir ou dado que o anúncio não traz."
          defaultChecked={pickBool(state, "includeConditional", c.includeConditional)}
          className={wide}
        />
        <Field label="Só estas empresas" htmlFor="allowedCompanies" error={of("allowedCompanies")} hint="Vazio: qualquer empresa." className={wide}>
          <TagInput id="allowedCompanies" name="allowedCompanies" separator={"\n"} defaultValue={list("allowedCompanies")} placeholder="Nome da empresa" />
        </Field>
        <Field label="Nunca estas empresas" htmlFor="blockedCompanies" error={of("blockedCompanies")} className={wide}>
          <TagInput id="blockedCompanies" name="blockedCompanies" separator={"\n"} defaultValue={list("blockedCompanies")} placeholder="Nome da empresa" />
        </Field>
        <Field label="Países" htmlFor="countries" group error={of("countries")} hint="Vagas remotas entram quando a empresa aceita pessoas do país escolhido." className={wide}>
          <CountriesPicker id="countries" name="countries" defaultValue={list("countries")} />
        </Field>
        <Field label="Cidades" htmlFor="cities" error={of("cities")} hint="Valem para vagas presenciais e híbridas." className={wide}>
          <TagInput id="cities" name="cities" separator={"\n"} defaultValue={list("cities")} placeholder="Ex.: São Paulo" />
        </Field>
        <Field label="Modalidade" htmlFor="workModes" group className={wide}>
          <MultiChoice id="workModes" name="workModes" label="Modalidade" options={options(WORK_MODE_LABELS)} defaultValue={list("workModes")} />
        </Field>
        <Field label="Contrato" htmlFor="contractTypes" group className={wide}>
          <MultiChoice id="contractTypes" name="contractTypes" label="Contrato" options={options(CONTRACT_TYPE_LABELS)} defaultValue={list("contractTypes")} />
        </Field>
        <Field label="Nível" htmlFor="seniorities" group className={wide}>
          <MultiChoice id="seniorities" name="seniorities" label="Nível" options={SENIORITY_OPTIONS} defaultValue={list("seniorities")} />
        </Field>
        <Field label="Idioma do anúncio" htmlFor="languages" group className={wide}>
          <MultiChoice id="languages" name="languages" label="Idioma do anúncio" options={AD_LANGUAGES} defaultValue={list("languages")} />
        </Field>
        <Field label="Salário a partir de" htmlFor="salaryMin" error={of("salaryMin")}>
          <Input id="salaryMin" name="salaryMin" inputMode="numeric" defaultValue={pickValue(state, "salaryMin", c.salaryMin)} placeholder="Ex.: 2500" className="@md:max-w-40" />
        </Field>
        <Field label="Período" htmlFor="salaryPeriod" group error={of("salaryPeriod")}>
          <ChoiceGroup id="salaryPeriod" name="salaryPeriod" label="Período" options={options(SALARY_PERIOD_LABELS)} defaultValue={pickValue(state, "salaryPeriod", c.salaryPeriod)} clearable />
        </Field>
        <Field label="Moeda" htmlFor="salaryCurrency" group error={of("salaryCurrency")} className={wide}>
          <ChoiceGroup id="salaryCurrency" name="salaryCurrency" label="Moeda" options={CURRENCY_OPTIONS} defaultValue={pickValue(state, "salaryCurrency", c.salaryCurrency)} clearable />
        </Field>
      </FormCard>
    </SaveForm>
  );
}
