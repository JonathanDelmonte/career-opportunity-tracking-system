"use client";

import { useActionState, useMemo, useState } from "react";
import { Languages, ChevronDown } from "lucide-react";
import {
  deleteProfileAction,
  saveGuardianAction,
  updatePersonalAction,
  updatePreferencesAction,
  updateProfileSettingsAction,
} from "@/modules/profiles/actions";
import { CONTRACT_TYPE_LABELS, SALARY_PERIOD_LABELS, SHIFT_LABELS, WORK_MODE_LABELS } from "@/modules/profiles/labels";
import { countryOptions } from "@/lib/countries";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { CountryMultiSelect } from "./country-multi";

type Values = Record<string, unknown>;

function useCountries() {
  return useMemo(() => countryOptions(), []);
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-4 border-t border-line pt-6 first:border-t-0 first:pt-0 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div>
        <h3 className="text-sm font-medium text-fg">{title}</h3>
        {description ? <p className="mt-1 text-xs leading-relaxed text-fg-subtle">{description}</p> : null}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

export function PersonalForm({ profileId, values, age, langs }: { profileId: string; values: Values; age: number | null; langs: string[] }) {
  const [state, action] = useActionState(updatePersonalAction, undefined);
  const countries = useCountries();
  const [lang, setLang] = useState(langs[0] ?? "en");
  const v = (name: string) => pickValue(state, name, values[name]);
  const e = (name: string) => errorsFor(state, name);
  const filled = langs.filter((l) => v(`tr.${l}.headline`) || v(`tr.${l}.summary`));

  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <Section title="Identificação" description="A idade nunca é digitada: é calculada a partir da data de nascimento.">
        <Field label="Nome completo" htmlFor="fullName" required error={e("fullName")} className="sm:col-span-2">
          <Input id="fullName" name="fullName" defaultValue={v("fullName")} maxLength={160} required />
        </Field>
        <Field label="Nome preferido" htmlFor="preferredName" error={e("preferredName")} hint="Opcional. Ex.: como prefere ser chamado.">
          <Input id="preferredName" name="preferredName" defaultValue={v("preferredName")} maxLength={80} />
        </Field>
        <Field label="Data de nascimento" htmlFor="birthDate" error={e("birthDate")} hint={age !== null ? `Idade calculada: ${age} anos.` : undefined}>
          <Input id="birthDate" name="birthDate" type="date" defaultValue={v("birthDate")} />
        </Field>
      </Section>

      <Section title="Residência" description="Usada para elegibilidade e, na fase 2, para priorizar oportunidades próximas.">
        <Field label="País" htmlFor="countryOfResidence" error={e("countryOfResidence")}>
          <Select id="countryOfResidence" name="countryOfResidence" defaultValue={v("countryOfResidence")}>
            <option value="">—</option>
            {countries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado / região" htmlFor="state" error={e("state")}>
          <Input id="state" name="state" defaultValue={v("state")} maxLength={60} />
        </Field>
        <Field label="Cidade" htmlFor="city" error={e("city")}>
          <Input id="city" name="city" defaultValue={v("city")} maxLength={100} />
        </Field>
        <Field label="Endereço" htmlFor="address" error={e("address")} hint="Opcional e criptografado. Não é incluído nos currículos." className="sm:col-span-2">
          <Input id="address" name="address" defaultValue={v("address")} maxLength={300} autoComplete="off" />
        </Field>
      </Section>

      <Section title="Contato" description="E-mail, telefone e endereço são criptografados no banco (AES-256-GCM).">
        <Field label="E-mail de contato" htmlFor="contactEmail" error={e("contactEmail")}>
          <Input id="contactEmail" name="contactEmail" type="email" defaultValue={v("contactEmail")} maxLength={254} autoComplete="off" />
        </Field>
        <Field label="Telefone" htmlFor="phone" error={e("phone")} hint="Com DDI e DDD. Ex.: +55 32 99999-0000">
          <Input id="phone" name="phone" type="tel" defaultValue={v("phone")} maxLength={40} autoComplete="off" />
        </Field>
        <Field label="LinkedIn" htmlFor="linkedinUrl" error={e("linkedinUrl")}>
          <Input id="linkedinUrl" name="linkedinUrl" type="url" placeholder="linkedin.com/in/…" defaultValue={v("linkedinUrl")} />
        </Field>
        <Field label="GitHub" htmlFor="githubUrl" error={e("githubUrl")}>
          <Input id="githubUrl" name="githubUrl" type="url" placeholder="github.com/…" defaultValue={v("githubUrl")} />
        </Field>
        <Field label="Portfólio" htmlFor="portfolioUrl" error={e("portfolioUrl")}>
          <Input id="portfolioUrl" name="portfolioUrl" type="url" defaultValue={v("portfolioUrl")} />
        </Field>
        <Field label="Site pessoal" htmlFor="websiteUrl" error={e("websiteUrl")}>
          <Input id="websiteUrl" name="websiteUrl" type="url" defaultValue={v("websiteUrl")} />
        </Field>
      </Section>

      <Section title="Apresentação" description="Base do currículo mestre. Cada currículo pode sobrescrever o título e o resumo.">
        <Field label="Título profissional" htmlFor="headline" error={e("headline")} className="sm:col-span-2" hint="Ex.: Estudante de Ciência da Computação · Desenvolvedor front-end júnior">
          <Input id="headline" name="headline" defaultValue={v("headline")} maxLength={160} />
        </Field>
        <Field label="Resumo profissional" htmlFor="summary" error={e("summary")} className="sm:col-span-2" hint="3 a 5 frases, apenas com fatos reais. Até 2.500 caracteres.">
          <Textarea id="summary" name="summary" rows={6} defaultValue={v("summary")} maxLength={2500} />
        </Field>
        <details className="group rounded-lg border border-line bg-ink-850/50 sm:col-span-2" open={filled.length > 0 || undefined}>
          <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] text-fg-muted hover:text-fg">
            <Languages className="size-4" aria-hidden /> Traduções do título e do resumo
            {filled.length ? <span className="text-xs text-fg-subtle">({filled.map((l) => l.toUpperCase()).join(", ")})</span> : null}
            <ChevronDown className="ml-auto size-4 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="border-t border-line p-3">
            <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Idioma">
              {langs.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="tab"
                  aria-selected={lang === l}
                  onClick={() => setLang(l)}
                  className={cn("h-7 rounded-md px-2.5 text-xs", lang === l ? "bg-white/[0.08] text-fg" : "text-fg-subtle hover:text-fg")}
                >
                  {languageName(l)}
                </button>
              ))}
            </div>
            {langs.map((l) => (
              <div key={l} hidden={lang !== l} className="flex flex-col gap-3">
                <Field label={`Título (${l.toUpperCase()})`} htmlFor={`tr.${l}.headline`}>
                  <Input id={`tr.${l}.headline`} name={`tr.${l}.headline`} defaultValue={v(`tr.${l}.headline`)} maxLength={160} />
                </Field>
                <Field label={`Resumo (${l.toUpperCase()})`} htmlFor={`tr.${l}.summary`}>
                  <Textarea id={`tr.${l}.summary`} name={`tr.${l}.summary`} rows={5} defaultValue={v(`tr.${l}.summary`)} />
                </Field>
              </div>
            ))}
          </div>
        </details>
      </Section>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <SubmitButton pendingLabel="Salvando…">Salvar dados pessoais</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function GuardianForm({ profileId, values }: { profileId: string; values: Values }) {
  const [state, action] = useActionState(saveGuardianAction, undefined);
  const v = (name: string) => pickValue(state, name, values[name]);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome do responsável legal" htmlFor="guardianName" required error={errorsFor(state, "guardianName")}>
          <Input id="guardianName" name="guardianName" defaultValue={v("guardianName")} maxLength={160} />
        </Field>
        <Field label="Contato do responsável" htmlFor="guardianContact" error={errorsFor(state, "guardianContact")} hint="Opcional e criptografado.">
          <Input id="guardianContact" name="guardianContact" defaultValue={v("guardianContact")} maxLength={200} autoComplete="off" />
        </Field>
      </div>
      <div>
        <Checkbox
          name="consent"
          label="Declaro ser o responsável legal (ou agir com a autorização dele) e autorizo o tratamento dos dados deste perfil para cadastro, geração de currículos e busca de oportunidades, no melhor interesse do adolescente."
          help="A autorização fica registrada com data e versão e pode ser revogada a qualquer momento."
        />
        {errorsFor(state, "consent") ? <p className="mt-1 text-xs text-danger">{errorsFor(state, "consent")![0]}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" pendingLabel="Registrando…">
          Registrar autorização
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function CheckGroup({ name, labels, selected, label }: { name: string; labels: Record<string, string>; selected: string[]; label: string }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-2 text-[13px] font-medium text-fg-muted">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(labels).map(([value, text]) => (
          <label key={value} className="cursor-pointer">
            <input type="checkbox" name={name} value={value} defaultChecked={selected.includes(value)} className="peer sr-only" />
            <span className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-ink-850 px-3 text-[13px] text-fg-muted transition-colors hover:border-white/25 peer-checked:border-accent/50 peer-checked:bg-accent/10 peer-checked:text-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40">
              {text}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PreferencesForm({ profileId, values, isMinor }: { profileId: string; values: Values; isMinor: boolean }) {
  const [state, action] = useActionState(updatePreferencesAction, undefined);
  const v = (name: string) => pickValue(state, name, values[name]);
  const l = (name: string) => pickList(state, name, (values[name] as string[] | undefined) ?? []);
  const e = (name: string) => errorsFor(state, name);
  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <Section title="Objetivos" description="Usados na fase 2 para sugerir operações de busca e, na fase 3, na análise de compatibilidade.">
        <Field label="Cargos desejados" htmlFor="desiredRoles" error={e("desiredRoles")} hint="Um por linha. Ex.: Desenvolvedor front-end">
          <Textarea id="desiredRoles" name="desiredRoles" rows={4} defaultValue={v("desiredRoles")} />
        </Field>
        <Field label="Áreas de interesse" htmlFor="desiredAreas" error={e("desiredAreas")} hint="Uma por linha. Ex.: Tecnologia, Design">
          <Textarea id="desiredAreas" name="desiredAreas" rows={4} defaultValue={v("desiredAreas")} />
        </Field>
        <CheckGroup name="workModes" label="Modalidades" labels={WORK_MODE_LABELS} selected={l("workModes")} />
        <CheckGroup name="contractTypes" label="Tipos de contrato" labels={CONTRACT_TYPE_LABELS} selected={l("contractTypes")} />
      </Section>

      <Section
        title="Disponibilidade"
        description={isMinor ? "Para menores de 18 anos, a jornada legal é limitada e o trabalho noturno (22h–5h) é proibido." : "Ajuda a filtrar oportunidades incompatíveis com sua rotina."}
      >
        <Field label="Disponível a partir de" htmlFor="availableFrom" error={e("availableFrom")}>
          <Input id="availableFrom" name="availableFrom" type="date" defaultValue={v("availableFrom")} />
        </Field>
        <Field label="Horas semanais (máximo)" htmlFor="weeklyHoursMax" error={e("weeklyHoursMax")}>
          <Input id="weeklyHoursMax" name="weeklyHoursMax" type="number" min={1} max={60} inputMode="numeric" defaultValue={v("weeklyHoursMax")} />
        </Field>
        <CheckGroup name="availableShifts" label="Turnos disponíveis" labels={SHIFT_LABELS} selected={l("availableShifts")} />
      </Section>

      <Section title="Mudança e mobilidade" description="Use os atalhos para selecionar a União Europeia inteira de uma vez.">
        <div className="sm:col-span-2">
          <Checkbox name="openToRelocation" label="Aceito me mudar para outra cidade ou país" defaultChecked={pickBool(state, "openToRelocation", Boolean(values.openToRelocation))} />
        </div>
        <Field label="Países de interesse para mudança" className="sm:col-span-2" error={e("relocationCountries")}>
          <CountryMultiSelect name="relocationCountries" defaultValue={l("relocationCountries")} />
        </Field>
      </Section>

      <Section title="Remuneração" description="Opcional. Faixa pretendida — nunca é incluída automaticamente em currículos.">
        <Field label="Mínimo" htmlFor="salaryMin" error={e("salaryMin")}>
          <Input id="salaryMin" name="salaryMin" type="number" min={0} inputMode="numeric" defaultValue={v("salaryMin")} />
        </Field>
        <Field label="Máximo" htmlFor="salaryMax" error={e("salaryMax")}>
          <Input id="salaryMax" name="salaryMax" type="number" min={0} inputMode="numeric" defaultValue={v("salaryMax")} />
        </Field>
        <Field label="Moeda" htmlFor="salaryCurrency" error={e("salaryCurrency")}>
          <Select id="salaryCurrency" name="salaryCurrency" defaultValue={v("salaryCurrency")}>
            <option value="">—</option>
            {["BRL", "EUR", "USD", "GBP", "CHF"].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Período" htmlFor="salaryPeriod" error={e("salaryPeriod")}>
          <Select id="salaryPeriod" name="salaryPeriod" defaultValue={v("salaryPeriod")}>
            <option value="">—</option>
            {Object.entries(SALARY_PERIOD_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </Section>

      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
        <SubmitButton pendingLabel="Salvando…">Salvar preferências</SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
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

export function ProfileSettingsForm({ profileId, values }: { profileId: string; values: Values }) {
  const [state, action] = useActionState(updateProfileSettingsAction, undefined);
  const v = (name: string) => pickValue(state, name, values[name]);
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome do perfil" htmlFor="label" required error={errorsFor(state, "label")}>
          <Input id="label" name="label" defaultValue={v("label")} maxLength={60} />
        </Field>
        <Field label="Relação" htmlFor="relation" error={errorsFor(state, "relation")}>
          <Select id="relation" name="relation" defaultValue={v("relation")}>
            <option value="SELF">Meu perfil</option>
            <option value="FAMILY">Familiar</option>
            <option value="OTHER">Outra pessoa</option>
          </Select>
        </Field>
        <Field label="Idioma-base dos textos" htmlFor="primaryLanguage" hint="Idioma em que você escreve os textos do perfil. Os demais viram traduções.">
          <Select id="primaryLanguage" name="primaryLanguage" defaultValue={v("primaryLanguage")}>
            {["pt-BR", "en", "es", "it", "fr", "de"].map((l) => (
              <option key={l} value={l}>
                {languageName(l)}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-fg-muted">Cor de identificação</legend>
          <div className="flex gap-2">
            {ACCENTS.map((a) => (
              <label key={a.value} className="cursor-pointer" title={a.label}>
                <input type="radio" name="accentColor" value={a.value} defaultChecked={v("accentColor") === a.value} className="peer sr-only" />
                <span className={cn("block size-7 rounded-full ring-offset-2 ring-offset-ink-900 transition peer-checked:ring-2 peer-checked:ring-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent", a.className)} />
                <span className="sr-only">{a.label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" pendingLabel="Salvando…">
          Salvar configurações
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteProfileForm({ profileId, label }: { profileId: string; label: string }) {
  const [state, action] = useActionState(deleteProfileAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="_profileId" value={profileId} />
      <Field
        label={
          <>
            Digite <span className="font-mono text-fg">{label}</span> para confirmar
          </>
        }
        htmlFor="confirmation"
        error={errorsFor(state, "confirmation")}
      >
        <Input id="confirmation" name="confirmation" autoComplete="off" className="max-w-sm" />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="danger" size="sm" pendingLabel="Excluindo…">
          Excluir perfil definitivamente
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
