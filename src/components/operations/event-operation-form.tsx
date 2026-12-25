"use client";

import { useActionState } from "react";
import Link from "@/components/ui/link";
import { createEventOperationAction, updateEventOperationAction } from "@/modules/operations/actions";
import { AD_LANGUAGES, frequencyLabel, OPERATION_NAME_MAX } from "@/modules/operations/options";
import type { EventOperationValues } from "@/modules/operations/event-service";
import { cn } from "@/lib/utils";
import { PlacesPicker } from "@/components/events/places-picker";
import { ChoiceGroup, MultiChoice, Switch, type Choice } from "@/components/ui/choice";
import { Field, Input } from "@/components/ui/field";
import { errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { TagInput } from "@/components/ui/list-input";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { ExecutionCard, SourcePicker, type SourceChoice } from "./form-parts";

interface Props {
  mode: "create" | "edit";
  profileId: string;
  operationId?: string;
  values: EventOperationValues;
  themes: Choice[];
  types: Choice[];
  sources: SourceChoice[];
  horizons: readonly number[];
  intervals: readonly number[];
  hasConsent: boolean;
  consentTerms: string;
  minorBlocked: boolean;
  keyed: string[];
}

const wide = "@md:col-span-2";
const FORMATS = [
  { value: "ONSITE", label: "Presencial" },
  { value: "ONLINE", label: "Online" },
  { value: "HYBRID", label: "Híbrido" },
];

export function EventOperationForm({ mode, profileId, operationId, values, themes, types, sources, horizons, intervals, hasConsent, consentTerms, minorBlocked, keyed }: Props) {
  const [state, action] = useActionState(mode === "create" ? createEventOperationAction : updateEventOperationAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  const list = (name: keyof EventOperationValues) => pickList(state, name, values[name] as string[]);
  const missingKeys = sources.filter((o) => o.needsKey && !keyed.includes(o.value));

  return (
    <SaveForm action={action} state={state} saveLabel={mode === "create" ? "Criar operação" : "Salvar"} idle={mode === "create" ? "Operação ainda não criada" : undefined}>
      {mode === "create" ? <input type="hidden" name="_profileId" value={profileId} /> : <input type="hidden" name="_operationId" value={operationId} />}

      <FormCard title="O que procurar" description="Os assuntos somam entre si, os tipos também. Marcando dos dois, o evento precisa combinar com ambos: “Workshops” e “Finanças” traz só workshops de finanças.">
        <Field label="Nome da operação" htmlFor="name" required error={e("name")} className={wide}>
          <Input
            id="name"
            name="name"
            defaultValue={pickValue(state, "name", values.name)}
            maxLength={OPERATION_NAME_MAX}
            placeholder="Ex.: Empreendedorismo em São Paulo"
            aria-invalid={e("name") ? true : undefined}
            aria-describedby="name-msg"
          />
        </Field>
        <Field label="Assuntos" htmlFor="themes" group error={e("categories")} className={wide}>
          <MultiChoice id="themes" name="categories" label="Assuntos" options={themes} defaultValue={list("categories").filter((c) => themes.some((t) => t.value === c))} />
        </Field>
        <Field label="Tipos de evento" htmlFor="types" group className={wide}>
          <MultiChoice id="types" name="categories" label="Tipos de evento" options={types} defaultValue={list("categories").filter((c) => types.some((t) => t.value === c))} />
        </Field>
        <Field label="Palavras-chave" htmlFor="keywords" error={e("keywords")} hint="Aperte Enter a cada uma. Basta uma aparecer no evento. Ex.: robótica, python, exportação." className={wide}>
          <TagInput id="keywords" name="keywords" separator={"\n"} defaultValue={list("keywords")} placeholder="Ex.: robótica" invalid={Boolean(e("keywords"))} />
        </Field>
        <Field label="Ignorar eventos com estes termos" htmlFor="excludedKeywords" error={e("excludedKeywords")} className={wide}>
          <TagInput id="excludedKeywords" name="excludedKeywords" separator={"\n"} defaultValue={list("excludedKeywords")} placeholder="Ex.: criptomoedas" />
        </Field>
      </FormCard>

      <FormCard title="Onde" description="Com um lugar escolhido, os eventos online só entram se você marcar “Online”.">
        <Field label="Países, estados ou regiões" htmlFor="places" group error={e("places")} hint="Vazio: qualquer lugar." className={wide}>
          <PlacesPicker id="places" name="places" title="Países, estados ou regiões" defaultValue={list("places")} />
        </Field>
        <Field label="Cidades" htmlFor="cities" error={e("cities")} hint="Aperte Enter a cada uma. A busca fica nas cidades escolhidas, e não no país inteiro. Se houver outra com o mesmo nome, escreva o estado ou o país: Santa Luzia, MG." className={wide}>
          <TagInput id="cities" name="cities" separator={"\n"} commas={false} defaultValue={list("cities")} placeholder="Ex.: Juiz de Fora" />
        </Field>
        <Field label="Modalidade" htmlFor="formats" group hint="Vazio: todas." className={wide}>
          <MultiChoice id="formats" name="formats" label="Modalidade" options={FORMATS} defaultValue={list("formats")} />
        </Field>
        <Field label="Deixar de fora" htmlFor="excludedCountries" group error={e("excludedCountries")} className={wide}>
          <PlacesPicker id="excludedCountries" name="excludedCountries" title="Países a deixar de fora" countriesOnly defaultValue={list("excludedCountries")} />
        </Field>
      </FormCard>

      <FormCard title="Quando e quanto">
        <Field label="Eventos nos próximos" htmlFor="horizonDays" group error={e("horizonDays")} className={wide}>
          <ChoiceGroup
            id="horizonDays"
            name="horizonDays"
            label="Eventos nos próximos"
            options={horizons.map((d) => ({ value: String(d), label: d === 365 ? "1 ano" : `${d} dias` }))}
            defaultValue={pickValue(state, "horizonDays", values.horizonDays)}
          />
        </Field>
        <Switch
          name="freeOnly"
          label="Só eventos gratuitos"
          help="Entram só os que a fonte informa como gratuitos. Muitas não informam o preço."
          defaultChecked={pickBool(state, "freeOnly", values.freeOnly)}
          className={wide}
        />
        <Field label="Idioma do evento" htmlFor="languages" group hint="Quando a fonte não informa o idioma, o evento não é descartado por isso." className={wide}>
          <MultiChoice id="languages" name="languages" label="Idioma do evento" options={AD_LANGUAGES} defaultValue={list("languages")} />
        </Field>
      </FormCard>

      <FormCard title="Fontes" description="O mesmo evento vindo de fontes diferentes aparece uma vez só. As agendas que você acompanha entram em todas as operações.">
        <Field label="Fontes de eventos" htmlFor="sources" group error={e("sources")} className={wide}>
          <SourcePicker name="sources" options={sources} defaultValue={list("sources")} keyed={keyed} />
        </Field>
        {missingKeys.length ? (
          <p className={cn(wide, "text-[13px] text-fg-subtle")}>
            A busca na web usa uma chave gratuita da Tavily, sua:{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              cadastrar em Integrações
            </Link>
            .
          </p>
        ) : null}
      </FormCard>

      <ExecutionCard
        state={state}
        profileId={profileId}
        values={values}
        hasConsent={hasConsent}
        consentTerms={consentTerms}
        minorBlocked={minorBlocked}
        autoLabel="Buscar sozinha"
        autoHelp="O agendador roda a operação na frequência escolhida e guarda os eventos novos, mesmo com o Farol fechado."
        notifyLabel="Avisar quando aparecerem eventos novos"
      >
        <Field label="Com que frequência" htmlFor="intervalMinutes" group error={e("intervalMinutes")} className={wide}>
          <ChoiceGroup
            id="intervalMinutes"
            name="intervalMinutes"
            label="Com que frequência"
            options={intervals.map((m) => ({ value: String(m), label: frequencyLabel(m) }))}
            defaultValue={pickValue(state, "intervalMinutes", values.intervalMinutes)}
          />
        </Field>
      </ExecutionCard>
    </SaveForm>
  );
}
