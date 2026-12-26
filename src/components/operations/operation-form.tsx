"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { createOperationAction, updateOperationAction } from "@/modules/operations/actions";
import {
  AD_LANGUAGES,
  CURRENCY_OPTIONS,
  JOB_INTERVALS,
  MAX_AGE_OPTIONS,
  OPERATION_NAME_MAX,
  SENIORITY_OPTIONS,
  SOURCE_OPTIONS,
} from "@/modules/operations/options";
import { CONTRACT_TYPE_LABELS, SALARY_PERIOD_LABELS, WORK_MODE_LABELS, options } from "@/modules/profiles/labels";
import { AREA_OPTIONS } from "@/modules/sources/areas";
import { BOARD_SYSTEMS_TEXT } from "@/modules/sources/registry";
import { cn } from "@/lib/utils";
import { ChoiceGroup, MultiChoice, Switch } from "@/components/ui/choice";
import { Field, Input } from "@/components/ui/field";
import { errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { TagInput } from "@/components/ui/list-input";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { CountriesPicker } from "@/components/profiles/country-fields";
import { ExecutionCard, FrequencyField, ObjectiveField, SourcePicker } from "./form-parts";

export interface OperationFormValues {
  name: string;
  objective: string;
  keywords: string[];
  excludedKeywords: string[];
  searchDescription: boolean;
  areas: string[];
  countries: string[];
  excludedCountries: string[];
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
  intervalMinutes: number;
  autoRun: boolean;
  notify: boolean;
  notifyOutside: boolean;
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

export function OperationForm({ mode, profileId, operationId, values, hasConsent, consentTerms, minorBlocked, keyed, boardNames }: Props) {
  const [state, action] = useActionState(mode === "create" ? createOperationAction : updateOperationAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const list = (name: keyof OperationFormValues) => pickList(state, name, (values[name] as string[]) ?? []);
  const missingKeys = SOURCE_OPTIONS.filter((o) => o.needsKey && !keyed.includes(o.value));

  return (
    <SaveForm action={action} state={state} saveLabel={mode === "create" ? "Criar operação" : "Salvar"} idle={mode === "create" ? "Operação ainda não criada" : undefined}>
      {mode === "create" ? <input type="hidden" name="_profileId" value={profileId} /> : <input type="hidden" name="_operationId" value={operationId} />}

      <FormCard title="O que buscar" description="Uma vaga entra quando o título ou as etiquetas têm todas as palavras de pelo menos uma das palavras-chave. Sem nenhuma, só entram as vagas que dizem a área, o contrato e o nível que você marcar em Tipo de vaga.">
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
        <ObjectiveField
          state={state}
          value={values.objective}
          placeholder="Ex.: primeiro estágio na área de dados, para aprender com uma equipe"
          hint="Opcional. O que você quer com esta busca, nas suas palavras. A IA só lê este texto quando você pede termos alternativos."
        />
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
        <Field label="Cidades ou estados" htmlFor="cities" error={e("cities")} hint="Se houver outra cidade com o mesmo nome, escreva o estado: Santa Luzia, MG." className={wide}>
          <TagInput id="cities" name="cities" separator={"\n"} commas={false} defaultValue={list("cities")} placeholder="Ex.: Juiz de Fora ou Minas Gerais" />
        </Field>
        <Field label="Modalidade" htmlFor="workModes" group hint="Vazio: todas." className={wide}>
          <MultiChoice id="workModes" name="workModes" label="Modalidade" options={WORK_MODES} defaultValue={list("workModes")} />
        </Field>
        <Field label="Deixar de fora" htmlFor="excludedCountries" group error={e("excludedCountries")} hint="Vale mais que os países acima. Uma vaga que também serve em outro lugar continua." className={wide}>
          <CountriesPicker id="excludedCountries" name="excludedCountries" title="Países a deixar de fora" defaultValue={list("excludedCountries")} />
        </Field>
      </FormCard>

      <FormCard title="Tipo de vaga" description="Com palavras-chave, a vaga que não informa a área, o contrato, o nível ou o idioma não é descartada por isso.">
        <Field label="Área" htmlFor="areas" group className={wide}>
          <MultiChoice id="areas" name="areas" label="Área" options={AREA_OPTIONS} defaultValue={list("areas")} />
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
          <SourcePicker name="sources" options={SOURCE_OPTIONS} defaultValue={list("sources")} keyed={keyed} />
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
          hint={`Cole o endereço da página de vagas da empresa no ${BOARD_SYSTEMS_TEXT}. Ex.: jobs.lever.co/empresa ou empresa.recruitee.com. O Farol confere se ela existe.`}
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

      <ExecutionCard
        state={state}
        profileId={profileId}
        values={values}
        hasConsent={hasConsent}
        consentTerms={consentTerms}
        minorBlocked={minorBlocked}
        autoHelp="O agendador roda a operação na frequência escolhida e guarda as vagas novas, mesmo com o Farol fechado."
        notifyLabel="Avisar quando aparecerem vagas novas"
      >
        <FrequencyField state={state} value={values.intervalMinutes} intervals={JOB_INTERVALS} />
      </ExecutionCard>
    </SaveForm>
  );
}
