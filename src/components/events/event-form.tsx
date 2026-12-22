"use client";

import { useActionState, useId, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { createEventAction, updateEventAction } from "@/modules/events/actions";
import type { EventFormValues } from "@/modules/events/event-form";
import { FORMAT_LABELS, STATUS_LABELS } from "@/modules/events/present";
import type { FormState } from "@/lib/forms";
import { buttonClass } from "@/components/ui/button";
import { ChoiceGroup, MultiChoice, type Choice } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Textarea } from "@/components/ui/field";
import { errorsFor, FormMessage, pickList, pickValue } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import { useFocusError } from "@/components/ui/use-focus-error";

export interface EventFormOptions {
  themes: Choice[];
  types: Choice[];
}

const wide = "@md:col-span-2";
const choices = <T extends string>(labels: Record<T, string>, keys: T[]) => keys.map((value) => ({ value, label: labels[value] }));

/** No painel lateral, as partes do formulário não viram cartões. */
function DrawerSection({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="@container border-t border-line pt-6 first:border-0 first:pt-0">
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      {description ? <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</p> : null}
      <div className="mt-4 grid grid-cols-1 gap-x-4 gap-y-5 @md:grid-cols-2">{children}</div>
    </section>
  );
}

function Fields({ state, values, options, drawer }: { state: FormState; values: EventFormValues; options: EventFormOptions; drawer: boolean }) {
  const uid = useId();
  const Section = drawer ? DrawerSection : FormCard;
  const e = (name: string) => errorsFor(state, name);
  const v = (name: keyof EventFormValues) => pickValue(state, name, values[name]);
  const categories = pickList(state, "categories", values.categories);
  const id = (name: string) => `${uid}-${name}`;
  const text = (name: keyof EventFormValues, max: number, extra?: { type?: string; placeholder?: string; inputMode?: "url" | "numeric" }) => (
    <Input id={id(name)} name={name} maxLength={max} defaultValue={v(name)} aria-invalid={e(name) ? true : undefined} aria-describedby={`${id(name)}-msg`} {...extra} />
  );
  return (
    <>
      <Section title="O evento">
        <Field label="Nome" htmlFor={id("title")} required error={e("title")} className={wide}>
          {text("title", 240)}
        </Field>
        <Field label="Página oficial" htmlFor={id("url")} error={e("url")} className={wide}>
          {text("url", 2000, { type: "url", inputMode: "url", placeholder: "https://…" })}
        </Field>
        <Field label="Assuntos" htmlFor={id("themes")} group error={e("categories")} className={wide}>
          <MultiChoice id={id("themes")} name="categories" label="Assuntos" options={options.themes} defaultValue={categories.filter((c) => options.themes.some((t) => t.value === c))} />
        </Field>
        <Field label="Tipo" htmlFor={id("types")} group className={wide}>
          <MultiChoice id={id("types")} name="categories" label="Tipo" options={options.types} defaultValue={categories.filter((c) => options.types.some((t) => t.value === c))} />
        </Field>
      </Section>

      <Section title="Quando" description="No horário do lugar do evento. Se ele for online, no seu horário.">
        <Field label="Data" htmlFor={id("startDate")} required error={e("startDate")}>
          <DateField id={id("startDate")} name="startDate" title="Data do evento" defaultValue={v("startDate")} invalid={Boolean(e("startDate"))} />
        </Field>
        <Field label="Último dia" htmlFor={id("endDate")} error={e("endDate")} hint="Só quando dura mais de um dia.">
          <DateField id={id("endDate")} name="endDate" title="Último dia" defaultValue={v("endDate")} invalid={Boolean(e("endDate"))} />
        </Field>
        <Field label="Começa às" htmlFor={id("startTime")} error={e("startTime")}>
          <Input id={id("startTime")} name="startTime" type="time" defaultValue={v("startTime")} aria-invalid={e("startTime") ? true : undefined} aria-describedby={`${id("startTime")}-msg`} />
        </Field>
        <Field label="Termina às" htmlFor={id("endTime")} error={e("endTime")}>
          <Input id={id("endTime")} name="endTime" type="time" defaultValue={v("endTime")} aria-invalid={e("endTime") ? true : undefined} aria-describedby={`${id("endTime")}-msg`} />
        </Field>
      </Section>

      <Section title="Onde">
        <Field label="Modalidade" htmlFor={id("format")} group error={e("format")} className={wide}>
          <ChoiceGroup id={id("format")} name="format" label="Modalidade" clearable options={choices(FORMAT_LABELS, ["ONSITE", "ONLINE", "HYBRID"])} defaultValue={v("format")} />
        </Field>
        <Field label="Cidade" htmlFor={id("place")} error={e("place")} hint="Com o estado ou o país: Juiz de Fora, MG · Lisboa, Portugal.">
          {text("place", 120)}
        </Field>
        <Field label="Local" htmlFor={id("venue")} error={e("venue")}>
          {text("venue", 200, { placeholder: "Ex.: Centro de convenções" })}
        </Field>
        <Field label="Endereço" htmlFor={id("address")} error={e("address")} className={wide}>
          {text("address", 300)}
        </Field>
      </Section>

      <Section title="Inscrição e preço">
        <Field label="É gratuito?" htmlFor={id("free")} group error={e("free")}>
          <ChoiceGroup id={id("free")} name="free" label="É gratuito?" clearable options={[{ value: "yes", label: "Gratuito" }, { value: "no", label: "Pago" }]} defaultValue={v("free")} />
        </Field>
        <Field label="Preço" htmlFor={id("price")} error={e("price")}>
          {text("price", 200, { placeholder: "Ex.: R$ 80" })}
        </Field>
        <Field label="Link de inscrição" htmlFor={id("registrationUrl")} error={e("registrationUrl")}>
          {text("registrationUrl", 2000, { type: "url", inputMode: "url", placeholder: "https://…" })}
        </Field>
        <Field label="Inscrições até" htmlFor={id("registrationDate")} error={e("registrationDate")}>
          <DateField id={id("registrationDate")} name="registrationDate" title="Prazo de inscrição" defaultValue={v("registrationDate")} invalid={Boolean(e("registrationDate"))} />
        </Field>
      </Section>

      <Section title="Quem participa">
        <Field label="Organizador" htmlFor={id("organizer")} error={e("organizer")}>
          {text("organizer", 200)}
        </Field>
        <Field label="Idade mínima" htmlFor={id("minAge")} error={e("minAge")}>
          {text("minAge", 3, { inputMode: "numeric" })}
        </Field>
        <Field label="Público-alvo" htmlFor={id("audience")} error={e("audience")}>
          {text("audience", 320)}
        </Field>
        <Field label="Requisitos para participar" htmlFor={id("requirements")} error={e("requirements")}>
          {text("requirements", 320)}
        </Field>
        <Field label="Descrição" htmlFor={id("description")} error={e("description")} className={wide}>
          <Textarea id={id("description")} name="description" rows={6} maxLength={4000} defaultValue={v("description")} aria-describedby={`${id("description")}-msg`} />
        </Field>
        <Field label="Situação" htmlFor={id("status")} group error={e("status")} className={wide}>
          <ChoiceGroup id={id("status")} name="status" label="Situação" options={choices(STATUS_LABELS, ["SCHEDULED", "POSTPONED", "CANCELLED"])} defaultValue={v("status")} />
        </Field>
      </Section>
    </>
  );
}

/** Página de cadastro ou de edição de um evento da pessoa. */
export function EventPageForm({ profileId, eventId, values, options }: { profileId: string; eventId?: string; values: EventFormValues; options: EventFormOptions }) {
  const [state, action] = useActionState(eventId ? updateEventAction : createEventAction, undefined);
  return (
    <SaveForm action={action} state={state} saveLabel={eventId ? "Salvar" : "Cadastrar evento"} idle={eventId ? undefined : "Só o nome e a data são obrigatórios"}>
      <input type="hidden" name="_profileId" value={profileId} />
      {eventId ? <input type="hidden" name="_eventId" value={eventId} /> : null}
      <Fields state={state} values={values} options={options} drawer={false} />
    </SaveForm>
  );
}

/** No painel "Registrar por link", quando a página do evento não trouxe tudo. */
export function EventDrawerForm({ profileId, link, values, options, message }: { profileId: string; link: string; values: EventFormValues; options: EventFormOptions; message?: string }) {
  const [state, action, pending] = useActionState(createEventAction, undefined);
  const formId = `${useId()}-form`;
  const formRef = useFocusError(state);
  return (
    <>
      <form id={formId} ref={formRef} action={action} noValidate className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6">
        <input type="hidden" name="_profileId" value={profileId} />
        <input type="hidden" name="_link" value={link} />
        {message ? <Notice tone="accent">{message}</Notice> : null}
        <Fields state={state} values={values} options={options} drawer />
      </form>
      <footer className="shrink-0 border-t border-line px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-6">
        {state && !state.ok && state.message ? <FormMessage state={state} className="mb-3" /> : null}
        <div className="flex justify-end gap-2">
          <DrawerCancel />
          <button type="submit" form={formId} disabled={pending} className={buttonClass("accent", "md", "max-sm:flex-1")}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {pending ? "Salvando…" : "Salvar evento"}
          </button>
        </div>
      </footer>
    </>
  );
}
