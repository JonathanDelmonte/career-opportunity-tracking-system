"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { KeyRound, ShieldAlert } from "lucide-react";
import { createOperationAction, updateOperationAction } from "@/modules/operations/actions";
import {
  AD_LANGUAGES,
  CURRENCY_OPTIONS,
  MAX_AGE_OPTIONS,
  OPERATION_NAME_MAX,
  SENIORITY_OPTIONS,
  SOURCE_OPTIONS,
} from "@/modules/operations/options";
import { CONTRACT_TYPE_LABELS, SALARY_PERIOD_LABELS, WORK_MODE_LABELS, options } from "@/modules/profiles/labels";
import { cn } from "@/lib/utils";
import { ChoiceGroup, MultiChoice, Switch, chipClass } from "@/components/ui/choice";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { TagInput } from "@/components/ui/list-input";
import { Notice } from "@/components/ui/layout";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { CountriesPicker } from "@/components/profiles/country-fields";

export interface OperationFormValues {
  name: string;
  keywords: string[];
  excludedKeywords: string[];
  searchDescription: boolean;
  countries: string[];
  cities: string[];
  workModes: string[];
  contractTypes: string[];
  seniorities: string[];
  languages: string[];
  salaryMin: number | null;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  maxAgeDays: number | null;
  sources: string[];
  /** Endereços dos quadros de empresas, como a pessoa os vê. */
  boards: string[];
  autoRun: boolean;
  notify: boolean;
}

interface Props {
  mode: "create" | "edit";
  profileId: string;
  operationId?: string;
  values: OperationFormValues;
  /** O perfil já autorizou buscas automáticas? */
  hasConsent: boolean;
  consentTerms: string;
  /** Menor de idade sem autorização do responsável: sem busca automática. */
  minorBlocked: boolean;
  /** Fontes com chave cadastrada. */
  keyed: string[];
  /** Quadros já acompanhados, com o nome da empresa. */
  boardNames: { url: string; label: string }[];
}

const wide = "@md:col-span-2";
const WORK_MODES = options(WORK_MODE_LABELS);

function SourcePicker({ name, defaultValue, keyed }: { name: string; defaultValue: string[]; keyed: string[] }) {
  const [selected, setSelected] = useState<string[]>(defaultValue);
  return (
    <div className="grid gap-2 @lg:grid-cols-2">
      {selected.map((s) => (
        <input key={s} type="hidden" name={name} value={s} />
      ))}
      {SOURCE_OPTIONS.map((o) => {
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

export function OperationForm({ mode, profileId, operationId, values, hasConsent, consentTerms, minorBlocked, keyed, boardNames }: Props) {
  const [state, action] = useActionState(mode === "create" ? createOperationAction : updateOperationAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const list = (name: keyof OperationFormValues) => pickList(state, name, (values[name] as string[]) ?? []);
  const [autoRun, setAutoRun] = useState(pickBool(state, "autoRun", values.autoRun && !minorBlocked));
  const missingKeys = SOURCE_OPTIONS.filter((o) => o.needsKey && !keyed.includes(o.value));

  return (
    <SaveForm action={action} state={state} saveLabel={mode === "create" ? "Criar operação" : "Salvar"}>
      {mode === "create" ? <input type="hidden" name="_profileId" value={profileId} /> : <input type="hidden" name="_operationId" value={operationId} />}

      <FormCard title="O que buscar" description="Uma vaga entra quando o título (ou as etiquetas da vaga) tem todas as palavras de pelo menos uma das palavras-chave.">
        <Field label="Nome da operação" htmlFor="name" required error={e("name")} className={wide}>
          <Input
            id="name"
            name="name"
            defaultValue={pickValue(state, "name", values.name)}
            maxLength={OPERATION_NAME_MAX}
            placeholder="Ex.: Estágio em tecnologia"
            aria-invalid={e("name") ? true : undefined}
            aria-describedby="name-msg"
          />
        </Field>
        <Field label="Palavras-chave" htmlFor="keywords" error={e("keywords")} hint="Aperte Enter a cada uma. Ex.: desenvolvedor front-end, react, estágio TI." className={wide}>
          <TagInput id="keywords" name="keywords" separator={"\n"} defaultValue={list("keywords")} placeholder="Ex.: desenvolvedor" invalid={Boolean(e("keywords"))} />
        </Field>
        <Field label="Ignorar vagas com estes termos no título" htmlFor="excludedKeywords" error={e("excludedKeywords")} className={wide}>
          <TagInput id="excludedKeywords" name="excludedKeywords" separator={"\n"} defaultValue={list("excludedKeywords")} placeholder="Ex.: sênior, vendas" />
        </Field>
        <Switch
          name="searchDescription"
          label="Procurar as palavras-chave também na descrição"
          help="Acha mais vagas, mas com mais ruído."
          defaultChecked={pickBool(state, "searchDescription", values.searchDescription)}
          className={wide}
        />
      </FormCard>

      <FormCard title="Onde" description="Vagas remotas passam pelo país só quando a empresa aceita pessoas desse país; cidades valem só para presenciais e híbridas.">
        <Field label="Países" htmlFor="countries" group error={e("countries")} hint="Vazio: qualquer país." className={wide}>
          <CountriesPicker id="countries" name="countries" defaultValue={list("countries")} />
        </Field>
        <Field label="Cidades" htmlFor="cities" error={e("cities")} className={wide}>
          <TagInput id="cities" name="cities" separator={"\n"} defaultValue={list("cities")} placeholder="Ex.: São Paulo" />
        </Field>
        <Field label="Modalidade" htmlFor="workModes" group hint="Vazio: todas." className={wide}>
          <MultiChoice id="workModes" name="workModes" label="Modalidade" options={WORK_MODES} defaultValue={list("workModes")} />
        </Field>
      </FormCard>

      <FormCard title="Tipo de vaga" description="Quando o anúncio não informa o contrato, o nível ou o idioma, a vaga não é descartada por isso.">
        <Field label="Contrato" htmlFor="contractTypes" group className={wide}>
          <MultiChoice id="contractTypes" name="contractTypes" label="Contrato" options={options(CONTRACT_TYPE_LABELS)} defaultValue={list("contractTypes")} />
        </Field>
        <Field label="Nível" htmlFor="seniorities" group className={wide}>
          <MultiChoice id="seniorities" name="seniorities" label="Nível" options={SENIORITY_OPTIONS} defaultValue={list("seniorities")} />
        </Field>
        <Field label="Idioma do anúncio" htmlFor="languages" group className={wide}>
          <MultiChoice id="languages" name="languages" label="Idioma do anúncio" options={AD_LANGUAGES} defaultValue={list("languages")} />
        </Field>
        <Field label="Publicadas há no máximo" htmlFor="maxAgeDays" group className={wide}>
          <ChoiceGroup
            id="maxAgeDays"
            name="maxAgeDays"
            label="Publicadas há no máximo"
            options={MAX_AGE_OPTIONS}
            defaultValue={pickValue(state, "maxAgeDays", values.maxAgeDays === null ? "any" : String(values.maxAgeDays)) || "any"}
          />
        </Field>
      </FormCard>

      <FormCard title="Salário mínimo" description="Opcional. Só elimina vagas que informam salário na mesma moeda e abaixo do mínimo.">
        <Field label="A partir de" htmlFor="salaryMin" error={e("salaryMin")}>
          <Input id="salaryMin" name="salaryMin" inputMode="numeric" defaultValue={pickValue(state, "salaryMin", values.salaryMin)} placeholder="Ex.: 2500" aria-describedby="salaryMin-msg" />
        </Field>
        <div className="hidden @md:block" />
        <Field label="Moeda" htmlFor="salaryCurrency" group error={e("salaryCurrency")} className={wide}>
          <ChoiceGroup id="salaryCurrency" name="salaryCurrency" label="Moeda" options={CURRENCY_OPTIONS} defaultValue={pickValue(state, "salaryCurrency", values.salaryCurrency)} clearable />
        </Field>
        <Field label="Período" htmlFor="salaryPeriod" group error={e("salaryPeriod")} className={wide}>
          <ChoiceGroup id="salaryPeriod" name="salaryPeriod" label="Período" options={options(SALARY_PERIOD_LABELS)} defaultValue={pickValue(state, "salaryPeriod", values.salaryPeriod)} clearable />
        </Field>
      </FormCard>

      <FormCard title="Fontes" description="Cada fonte é consultada no intervalo que os termos dela permitem; as vagas iguais vindas de fontes diferentes aparecem uma vez só.">
        <Field label="Fontes de vagas" htmlFor="sources" group error={e("sources")} className={wide}>
          <SourcePicker name="sources" defaultValue={list("sources")} keyed={keyed} />
        </Field>
        {missingKeys.length ? (
          <p className={cn(wide, "text-[13px] text-fg-subtle")}>
            {missingKeys.map((k) => k.label).join(" e ")} precisam de uma chave gratuita:{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              cadastrar em Integrações
            </Link>
            .
          </p>
        ) : null}
        <Field
          label="Quadros de vagas de empresas"
          htmlFor="boards"
          error={e("boards")}
          hint="Cole o endereço do quadro oficial: job-boards.greenhouse.io/empresa, jobs.lever.co/empresa ou jobs.ashbyhq.com/empresa. O Farol confere se ele existe."
          className={wide}
        >
          <TagInput id="boards" name="boards" separator={"\n"} defaultValue={list("boards")} placeholder="Ex.: jobs.lever.co/empresa" invalid={Boolean(e("boards"))} />
        </Field>
        {boardNames.length ? (
          <ul className={cn(wide, "flex flex-wrap gap-1.5 text-xs text-fg-subtle")} aria-label="Quadros acompanhados">
            {boardNames.map((b) => (
              <li key={b.url} className="rounded-md border border-line px-2 py-1">
                <span className="text-fg">{b.label}</span> · {b.url}
              </li>
            ))}
          </ul>
        ) : null}
      </FormCard>

      <FormCard title="Execução">
        {minorBlocked ? (
          <Notice tone="warning" icon={<ShieldAlert />} className={wide}>
            Este perfil é de menor de idade e ainda não tem a autorização do responsável legal registrada. A busca automática fica desligada; você ainda pode
            executar a operação manualmente.
          </Notice>
        ) : null}
        <Switch
          name={minorBlocked ? undefined : "autoRun"}
          label="Buscar sozinha a cada 30 minutos"
          help="O agendador roda a operação e guarda as vagas novas, mesmo com o Farol fechado."
          checked={autoRun}
          onChange={(on) => setAutoRun(on && !minorBlocked)}
          className={wide}
        />
        <Switch
          name="notify"
          label="Avisar quando aparecerem vagas novas"
          help="Aviso dentro do Farol (sino de notificações), só nas execuções automáticas."
          defaultChecked={pickBool(state, "notify", values.notify)}
          className={wide}
        />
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
    </SaveForm>
  );
}
