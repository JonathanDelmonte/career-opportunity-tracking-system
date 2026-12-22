"use client";

import { useActionState, useRef, useState, type KeyboardEvent } from "react";
import { Building2, Check, House, Languages, Laptop } from "lucide-react";
import {
  deleteProfileAction,
  saveGuardianAction,
  updatePersonalAction,
  updatePreferencesAction,
  updateProfileSettingsAction,
} from "@/modules/profiles/actions";
import { CONTRACT_TYPE_LABELS, SALARY_PERIOD_LABELS, SHIFT_LABELS, WORK_MODE_LABELS, options } from "@/modules/profiles/labels";
import { LABEL_MAX } from "@/modules/profiles/naming";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { ChoiceGroup, MultiChoice, Switch } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { Disclosure } from "@/components/ui/disclosure";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";
import { TagInput } from "@/components/ui/list-input";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { CountriesPicker } from "./country-fields";
import { LocationFields } from "./location-fields";
import { ProfileAvatar } from "./profile-avatar";
import { TranslationTabs } from "./translation-tabs";

type Values = Record<string, unknown>;

const text = (values: Values, name: string) => (values[name] == null ? "" : String(values[name]));
const list = (values: Values, name: string) => (values[name] as string[] | undefined) ?? [];

export function PersonalForm({ profileId, values, langs }: { profileId: string; values: Values; langs: string[] }) {
  const [state, action] = useActionState(updatePersonalAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  // Campo de texto comum: volta ao valor enviado se o servidor recusar.
  const field = (name: string) => ({
    id: name,
    name,
    defaultValue: pickValue(state, name, values[name]),
    "aria-invalid": e(name) ? true : undefined,
    "aria-describedby": `${name}-msg`,
  });
  const translated = langs.filter((l) => values[`tr.${l}.headline`] || values[`tr.${l}.summary`]);

  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title="Identificação">
        <Field label="Nome completo" htmlFor="fullName" required error={e("fullName")} className="@md:col-span-2">
          <Input {...field("fullName")} maxLength={160} required autoComplete="off" />
        </Field>
        <Field label="Como prefere ser chamado(a)" htmlFor="preferredName" error={e("preferredName")} hint="Opcional. No currículo entra o nome completo.">
          <Input {...field("preferredName")} maxLength={80} autoComplete="off" />
        </Field>
        <Field label="Data de nascimento" htmlFor="birthDate" error={e("birthDate")}>
          <DateField id="birthDate" name="birthDate" title="Data de nascimento" purpose="birth" defaultValue={text(values, "birthDate")} invalid={Boolean(e("birthDate"))} />
        </Field>
      </FormCard>

      <FormCard title="Onde mora">
        <LocationFields state={state} defaults={{ country: text(values, "countryOfResidence"), state: text(values, "state"), city: text(values, "city") }} />
        <Field label="Endereço" htmlFor="address" error={e("address")} hint="Opcional. Nunca vai para o currículo.">
          <Input {...field("address")} maxLength={300} autoComplete="off" />
        </Field>
      </FormCard>

      <FormCard title="Contato e links" description="Aparecem no topo do currículo.">
        <Field label="E-mail" htmlFor="contactEmail" error={e("contactEmail")}>
          <Input {...field("contactEmail")} type="email" inputMode="email" maxLength={254} autoComplete="off" placeholder="nome@exemplo.com" />
        </Field>
        <Field label="Telefone" htmlFor="phone" error={e("phone")}>
          <Input {...field("phone")} type="tel" inputMode="tel" maxLength={40} autoComplete="off" placeholder="+55 32 99999-0000" />
        </Field>
        <Field label="LinkedIn" htmlFor="linkedinUrl" error={e("linkedinUrl")}>
          <Input {...field("linkedinUrl")} type="url" inputMode="url" autoComplete="off" placeholder="linkedin.com/in/…" />
        </Field>
        <Field label="GitHub" htmlFor="githubUrl" error={e("githubUrl")}>
          <Input {...field("githubUrl")} type="url" inputMode="url" autoComplete="off" placeholder="github.com/…" />
        </Field>
        <Field label="Portfólio" htmlFor="portfolioUrl" error={e("portfolioUrl")}>
          <Input {...field("portfolioUrl")} type="url" inputMode="url" autoComplete="off" placeholder="Behance, Dribbble, seu site…" />
        </Field>
        <Field label="Outro site" htmlFor="websiteUrl" error={e("websiteUrl")}>
          <Input {...field("websiteUrl")} type="url" inputMode="url" autoComplete="off" />
        </Field>
      </FormCard>

      <FormCard title="Apresentação" description="Abre o currículo. Cada currículo pode ter a sua própria versão.">
        <Field label="Título profissional" htmlFor="headline" error={e("headline")} hint="Ex.: Estudante de Computação e desenvolvedor front-end júnior" className="@md:col-span-2">
          <Input {...field("headline")} maxLength={160} autoComplete="off" />
        </Field>
        <Field label="Resumo profissional" htmlFor="summary" error={e("summary")} hint="De 3 a 5 frases, só com fatos reais." className="@md:col-span-2">
          <Textarea {...field("summary")} rows={6} maxLength={2500} />
        </Field>
        <Disclosure
          icon={<Languages />}
          title="Traduções"
          summary={translated.length ? translated.map((l) => languageName(l)).join(", ") : "Só para currículos em outros idiomas"}
          className="@md:col-span-2"
        >
          <TranslationTabs langs={langs} initial={translated[0]}>
            {(l) => (
              <>
                <Field label="Título profissional" htmlFor={`tr.${l}.headline`}>
                  <Input {...field(`tr.${l}.headline`)} maxLength={160} autoComplete="off" />
                </Field>
                <Field label="Resumo profissional" htmlFor={`tr.${l}.summary`}>
                  <Textarea {...field(`tr.${l}.summary`)} rows={5} />
                </Field>
              </>
            )}
          </TranslationTabs>
        </Disclosure>
      </FormCard>
    </SaveForm>
  );
}

export function GuardianForm({ profileId, values }: { profileId: string; values: Values }) {
  const [state, action] = useActionState(saveGuardianAction, undefined);
  const v = (name: string) => pickValue(state, name, values[name]);
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @md:grid-cols-2">
        <Field label="Nome do responsável" htmlFor="guardianName" required error={errorsFor(state, "guardianName")}>
          <Input id="guardianName" name="guardianName" defaultValue={v("guardianName")} maxLength={160} autoComplete="off" />
        </Field>
        <Field label="Contato do responsável" htmlFor="guardianContact" error={errorsFor(state, "guardianContact")} hint="Opcional. Guardado com criptografia.">
          <Input id="guardianContact" name="guardianContact" defaultValue={v("guardianContact")} maxLength={200} autoComplete="off" />
        </Field>
      </div>
      <div>
        <Checkbox
          name="consent"
          label="Declaro ser o responsável legal (ou agir com a autorização dele) e autorizo o tratamento dos dados deste perfil para cadastro, geração de currículos e busca de oportunidades, no melhor interesse do adolescente."
          help="A autorização fica registrada com data e versão e pode ser revogada a qualquer momento."
        />
        {errorsFor(state, "consent") ? <p className="mt-1.5 text-[13px] text-danger">{errorsFor(state, "consent")![0]}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="accent" pendingLabel="Registrando…">
          Registrar autorização
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

const WORK_MODES = [
  { value: "ONSITE", label: WORK_MODE_LABELS.ONSITE, icon: <Building2 className="size-4" aria-hidden /> },
  { value: "HYBRID", label: WORK_MODE_LABELS.HYBRID, icon: <House className="size-4" aria-hidden /> },
  { value: "REMOTE", label: WORK_MODE_LABELS.REMOTE, icon: <Laptop className="size-4" aria-hidden /> },
];
const AREAS = ["Tecnologia", "Design", "Marketing", "Administração", "Vendas", "Finanças", "Engenharia", "Saúde", "Educação", "Logística"];
const CURRENCIES = [
  { value: "BRL", label: "R$ Real" },
  { value: "EUR", label: "€ Euro" },
  { value: "USD", label: "US$ Dólar" },
  { value: "GBP", label: "£ Libra" },
  { value: "CHF", label: "CHF Franco" },
];

export function PreferencesForm({ profileId, values, isMinor }: { profileId: string; values: Values; isMinor: boolean }) {
  const [state, action] = useActionState(updatePreferencesAction, undefined);
  const [moving, setMoving] = useState(Boolean(values.openToRelocation));
  const e = (name: string) => errorsFor(state, name);
  const number = (name: string) => ({
    id: name,
    name,
    type: "number",
    inputMode: "numeric" as const,
    defaultValue: pickValue(state, name, values[name]),
    "aria-invalid": e(name) ? true : undefined,
    "aria-describedby": `${name}-msg`,
  });
  const wide = "@md:col-span-2";
  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title="O que procura">
        <Field label="Cargos" htmlFor="desiredRoles" error={e("desiredRoles")} hint="Aperte Enter a cada um." className={wide}>
          <TagInput id="desiredRoles" name="desiredRoles" separator={"\n"} defaultValue={list(values, "desiredRoles")} placeholder="Ex.: Desenvolvedor front-end" invalid={Boolean(e("desiredRoles"))} />
        </Field>
        <Field label="Áreas" htmlFor="desiredAreas" error={e("desiredAreas")} className={wide}>
          <TagInput
            id="desiredAreas"
            name="desiredAreas"
            separator={"\n"}
            defaultValue={list(values, "desiredAreas")}
            placeholder="Digite ou escolha abaixo"
            suggestions={AREAS}
            invalid={Boolean(e("desiredAreas"))}
          />
        </Field>
      </FormCard>

      <FormCard
        title="Como quer trabalhar"
        description={isMinor ? "Antes dos 18 anos a lei limita a jornada e proíbe o trabalho noturno (das 22h às 5h)." : "Marque tudo o que serve."}
      >
        <Field label="Modalidade" htmlFor="workModes" group className={wide}>
          <MultiChoice id="workModes" name="workModes" label="Modalidade" options={WORK_MODES} defaultValue={list(values, "workModes")} />
        </Field>
        <Field label="Tipo de contrato" htmlFor="contractTypes" group className={wide}>
          <MultiChoice id="contractTypes" name="contractTypes" label="Tipo de contrato" options={options(CONTRACT_TYPE_LABELS)} defaultValue={list(values, "contractTypes")} />
        </Field>
        <Field label="Turnos em que pode" htmlFor="availableShifts" group className={wide}>
          <MultiChoice id="availableShifts" name="availableShifts" label="Turnos em que pode" options={options(SHIFT_LABELS)} defaultValue={list(values, "availableShifts")} />
        </Field>
        <Field label="Máximo de horas por semana" htmlFor="weeklyHoursMax" error={e("weeklyHoursMax")}>
          <Input {...number("weeklyHoursMax")} min={1} max={60} placeholder="Ex.: 30" />
        </Field>
        <Field label="Pode começar em" htmlFor="availableFrom" error={e("availableFrom")} hint="Vazio: pode começar já.">
          <DateField id="availableFrom" name="availableFrom" title="Pode começar em" defaultValue={text(values, "availableFrom")} invalid={Boolean(e("availableFrom"))} />
        </Field>
      </FormCard>

      <FormCard title="Mudança">
        <Switch
          name="openToRelocation"
          label="Aceito me mudar para outra cidade ou país"
          defaultChecked={Boolean(values.openToRelocation)}
          onChange={setMoving}
          className={wide}
        />
        {/* Só escondido, nunca desmontado: os países já escolhidos continuam salvos se a pessoa desligar a mudança. */}
        <Field label="Países que interessam" htmlFor="relocationCountries" group error={e("relocationCountries")} className={cn(wide, !moving && "hidden")}>
          <CountriesPicker id="relocationCountries" name="relocationCountries" defaultValue={list(values, "relocationCountries")} />
        </Field>
      </FormCard>

      <FormCard title="Salário" description="Opcional. Nunca entra no currículo.">
        <Field label="A partir de" htmlFor="salaryMin" error={e("salaryMin")}>
          <Input {...number("salaryMin")} min={0} placeholder="Ex.: 2500" />
        </Field>
        <Field label="Até" htmlFor="salaryMax" error={e("salaryMax")}>
          <Input {...number("salaryMax")} min={0} />
        </Field>
        <Field label="Moeda" htmlFor="salaryCurrency" group error={e("salaryCurrency")} className={wide}>
          <ChoiceGroup id="salaryCurrency" name="salaryCurrency" label="Moeda" options={CURRENCIES} defaultValue={text(values, "salaryCurrency")} clearable />
        </Field>
        <Field label="Período" htmlFor="salaryPeriod" group error={e("salaryPeriod")} className={wide}>
          <ChoiceGroup id="salaryPeriod" name="salaryPeriod" label="Período" options={options(SALARY_PERIOD_LABELS)} defaultValue={text(values, "salaryPeriod")} clearable />
        </Field>
      </FormCard>
    </SaveForm>
  );
}

const ACCENTS = [
  { value: "cyan", className: "bg-accent", label: "Ciano" },
  { value: "sky", className: "bg-blue", label: "Azul" },
  { value: "violet", className: "bg-[#a78bfa]", label: "Violeta" },
  { value: "emerald", className: "bg-success", label: "Verde" },
  { value: "amber", className: "bg-warning", label: "Âmbar" },
  { value: "rose", className: "bg-danger", label: "Rosa" },
];

function ColorChoice({ id, name, value, onChange }: { id: string; name: string; value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (index + by + ACCENTS.length) % ACCENTS.length;
    onChange(ACCENTS[next]!.value);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };
  return (
    <div ref={ref} id={id} role="radiogroup" aria-label="Cor do perfil" className="flex flex-wrap gap-2.5">
      <input type="hidden" name={name} value={value} />
      {ACCENTS.map((a, i) => (
        <button
          key={a.value}
          type="button"
          role="radio"
          aria-checked={value === a.value}
          aria-label={a.label}
          title={a.label}
          tabIndex={value === a.value ? 0 : -1}
          onClick={() => onChange(a.value)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={cn(
            "inline-flex size-10 items-center justify-center rounded-full text-ink-950 transition sm:size-9",
            "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent",
            a.className,
            value === a.value ? "ring-2 ring-fg ring-offset-2 ring-offset-ink-900" : "opacity-70 hover:opacity-100",
          )}
        >
          {value === a.value ? <Check className="size-4" strokeWidth={3} aria-hidden /> : null}
        </button>
      ))}
    </div>
  );
}

const RELATIONS = [
  { value: "SELF", label: "Meu" },
  { value: "FAMILY", label: "De um familiar" },
  { value: "OTHER", label: "De outra pessoa" },
];
const BASE_LANGUAGES = ["pt-BR", "en", "es", "it", "fr", "de"].map((value) => ({ value, label: languageName(value) }));

export function ProfileSettingsForm({ profileId, values, name }: { profileId: string; values: Values; name: string }) {
  const [state, action] = useActionState(updateProfileSettingsAction, undefined);
  const [accent, setAccent] = useState(text(values, "accentColor") || "cyan");
  const wide = "@md:col-span-2";
  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title="Aparência" description="Como este perfil aparece no menu e nas listas.">
        <div className={cn("flex flex-wrap items-center gap-x-6 gap-y-4", wide)}>
          <ProfileAvatar name={name} accent={accent} size="lg" />
          <Field label="Cor" htmlFor="accentColor" group>
            <ColorChoice id="accentColor" name="accentColor" value={accent} onChange={setAccent} />
          </Field>
        </div>
        <Field label="Nome no menu" htmlFor="label" required error={errorsFor(state, "label")} hint="Um apelido também serve. O currículo usa sempre o nome completo." className={wide}>
          <Input id="label" name="label" defaultValue={pickValue(state, "label", values.label)} maxLength={LABEL_MAX} autoComplete="off" aria-describedby="label-msg" />
        </Field>
      </FormCard>
      <FormCard title="Sobre este perfil">
        <Field label="De quem é" htmlFor="relation" group error={errorsFor(state, "relation")} className={wide}>
          <ChoiceGroup id="relation" name="relation" label="De quem é" options={RELATIONS} defaultValue={text(values, "relation")} />
        </Field>
        <Field label="Idioma em que você escreve" htmlFor="primaryLanguage" group hint="Os textos do perfil são nesse idioma. Os outros entram como tradução." className={wide}>
          <ChoiceGroup id="primaryLanguage" name="primaryLanguage" label="Idioma em que você escreve" options={BASE_LANGUAGES} defaultValue={text(values, "primaryLanguage")} />
        </Field>
      </FormCard>
    </SaveForm>
  );
}

export function DeleteProfileForm({ profileId, label }: { profileId: string; label: string }) {
  const [state, action] = useActionState(deleteProfileAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <p className="max-w-xl text-sm leading-relaxed text-fg-muted">
        Apaga de vez os dados pessoais, a formação, as experiências, as competências, os currículos (com todas as versões) e os documentos deste perfil. Não dá
        para desfazer.
      </p>
      <Field
        label={
          <>
            Para confirmar, digite <span className="font-semibold text-fg">{label}</span>
          </>
        }
        htmlFor="confirmation"
        error={errorsFor(state, "confirmation")}
        className="max-w-sm"
      >
        <Input id="confirmation" name="confirmation" autoComplete="off" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="danger" pendingLabel="Excluindo…">
          Excluir perfil para sempre
        </SubmitButton>
        {state?.fieldErrors ? null : <FormMessage state={state} />}
      </div>
    </form>
  );
}
