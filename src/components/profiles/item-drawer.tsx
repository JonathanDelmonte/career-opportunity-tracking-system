"use client";

import { useActionState, useEffect, useId, useState, type ReactNode } from "react";
import { Languages, Loader2, Plus, Trash2, X } from "lucide-react";
import { COLLECTIONS, type CollectionKind, type CollectionSpec, type FieldSpec } from "@/modules/profiles/fields";
import { deleteCollectionItemAction, saveCollectionItemAction } from "@/modules/profiles/actions";
import type { EntityItem } from "@/modules/profiles/present";
import { languageName } from "@/lib/languages";
import type { FormState } from "@/lib/forms";
import { buttonClass } from "@/components/ui/button";
import { ChoiceGroup, MultiChoice, Switch } from "@/components/ui/choice";
import { Combobox, SearchPicker } from "@/components/ui/combobox";
import { DateField } from "@/components/ui/date-field";
import { Disclosure } from "@/components/ui/disclosure";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, errorsFor, pickValue } from "@/components/ui/form-controls";
import { BulletInput, TagInput } from "@/components/ui/list-input";
import { useFocusError } from "@/components/ui/use-focus-error";
import { CountrySelect, LanguageSelect, NationalitySelect } from "./country-fields";
import { LevelScale } from "./level-scale";
import { TranslationTabs } from "./translation-tabs";

export interface SkillOption {
  id: string;
  name: string;
  status: "PROVEN" | "PRACTICED" | "LEARNING";
}

type Values = Record<string, unknown>;

const WIDTH: Record<NonNullable<FieldSpec["width"]>, string> = {
  full: "col-span-6",
  half: "col-span-6 sm:col-span-3",
  third: "col-span-6 sm:col-span-2",
};

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? v.split("\n") : []);
const isFilled = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === "boolean" ? v : v != null && v !== "");

/** Competências vinculadas: botões quando são poucas, busca quando são muitas. */
function SkillsField({ id, name, label, skills, defaultValue }: { id: string; name: string; label: string; skills: SkillOption[]; defaultValue: string[] }) {
  const [ids, setIds] = useState<readonly string[]>(defaultValue);
  if (!skills.length) return <p className="text-[13px] text-fg-subtle">Cadastre primeiro na seção Competências. Depois é só marcar aqui.</p>;
  const options = skills.map((s) => ({ value: s.id, label: s.name }));
  if (skills.length <= 14) return <MultiChoice id={id} name={name} label={label} options={options} defaultValue={defaultValue} />;
  const toggle = (v: string) => setIds((list) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]));
  return (
    <div className="flex flex-col gap-2.5">
      {ids.map((v) => (
        <input key={v} type="hidden" name={name} value={v} />
      ))}
      <SearchPicker id={id} title={label} placeholder="Buscar competência…" options={options} selected={ids} onPick={toggle} keepOpen />
      {ids.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {options
            .filter((o) => ids.includes(o.value))
            .map((o) => (
              <li key={o.value} className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/[0.08] pl-3 text-[13px] text-fg">
                {o.label}
                <button type="button" onClick={() => toggle(o.value)} aria-label={`Remover ${o.label}`} className="inline-flex size-8 items-center justify-center text-fg-subtle hover:text-fg">
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

function FieldControl({
  field,
  id,
  state,
  values,
  skills,
  onWatch,
}: {
  field: FieldSpec;
  id: string;
  state: FormState;
  values: Values;
  skills: SkillOption[];
  onWatch?: (value: string | boolean) => void;
}) {
  const errors = errorsFor(state, field.name);
  const invalid = errors ? true : undefined;
  const initial = values[field.name];
  const text = initial == null ? "" : String(initial);
  const { name, label, placeholder } = field;
  const className = WIDTH[field.width ?? "full"];

  if (field.type === "checkbox")
    return <Switch name={name} label={label} help={field.help} defaultChecked={Boolean(initial)} onChange={onWatch} className={className} />;

  // Campos de texto voltam ao valor enviado quando o servidor recusa (o React reinicia o formulário).
  const typed = { id, name, placeholder, defaultValue: pickValue(state, name, initial), "aria-invalid": invalid, "aria-describedby": `${id}-msg` };
  const group = field.display !== undefined || field.type === "skills" || undefined;

  let control: ReactNode;
  switch (field.type) {
    case "textarea":
      control = <Textarea {...typed} rows={field.rows ?? 4} />;
      break;
    case "lines":
      control = <BulletInput id={id} name={name} defaultValue={asList(initial)} placeholder={placeholder} />;
      break;
    case "list":
      control = <TagInput id={id} name={name} defaultValue={asList(initial)} placeholder={placeholder} invalid={invalid} />;
      break;
    case "select": {
      const options = field.options ?? [];
      if (field.display === "scale") control = <LevelScale id={id} name={name} defaultValue={text} />;
      else if (field.display)
        control = (
          <ChoiceGroup
            id={id}
            name={name}
            label={label}
            options={options}
            defaultValue={text}
            variant={field.display}
            clearable={!field.required}
            onChange={onWatch}
          />
        );
      else control = <Combobox id={id} name={name} title={label} options={options} defaultValue={text} clearable={!field.required} invalid={invalid} onChange={onWatch} />;
      break;
    }
    case "country":
      control = <CountrySelect id={id} name={name} title={label} defaultValue={text} clearable={!field.required} invalid={invalid} />;
      break;
    case "nationality":
      control = <NationalitySelect id={id} name={name} defaultValue={text} invalid={invalid} />;
      break;
    case "language":
      control = <LanguageSelect id={id} name={name} defaultValue={text} invalid={invalid} />;
      break;
    case "month":
    case "date":
      control = <DateField id={id} name={name} title={label} precision={field.type === "month" ? "month" : "day"} defaultValue={text} invalid={invalid} />;
      break;
    case "skills":
      control = <SkillsField id={id} name={name} label={label} skills={skills} defaultValue={asList(initial)} />;
      break;
    case "number":
      control = <Input {...typed} type="number" inputMode="numeric" min={field.min} max={field.max} />;
      break;
    case "url":
      control = <Input {...typed} type="url" inputMode="url" autoComplete="off" />;
      break;
    default:
      control = <Input {...typed} autoComplete="off" />;
  }

  return (
    <Field label={label} htmlFor={id} hint={field.help} error={errors} required={field.required} group={group} className={className}>
      {control}
    </Field>
  );
}

function Translations({ spec, state, values, langs }: { spec: CollectionSpec; state: FormState; values: Values; langs: string[] }) {
  const fields = spec.translatable ?? [];
  if (!fields.length || !langs.length) return null;
  const filled = langs.filter((l) => fields.some((t) => isFilled(values[`tr.${l}.${t.name}`])));
  return (
    <Disclosure icon={<Languages />} title="Traduções" summary={filled.length ? filled.map((l) => languageName(l)).join(", ") : "Só para currículos em outros idiomas"}>
      <TranslationTabs langs={langs} initial={filled[0]}>
        {(l) =>
          fields.map((t) => {
            const name = `tr.${l}.${t.name}`;
            const value = pickValue(state, name, values[name]);
            return (
              <Field key={name} label={t.label} htmlFor={name}>
                {t.type === "text" ? (
                  <Input id={name} name={name} defaultValue={value} autoComplete="off" />
                ) : t.type === "textarea" ? (
                  <Textarea id={name} name={name} rows={3} defaultValue={value} />
                ) : (
                  <BulletInput id={name} name={name} defaultValue={asList(values[name])} />
                )}
              </Field>
            );
          })
        }
      </TranslationTabs>
    </Disclosure>
  );
}

function DeleteItem({ kind, profileId, itemId, onDone }: { kind: CollectionKind; profileId: string; itemId: string; onDone: (message: string) => void }) {
  const [state, action] = useActionState(deleteCollectionItemAction, undefined);
  useEffect(() => {
    if (state?.ok) onDone("Excluído.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);
  return (
    <form action={action}>
      <input type="hidden" name="_kind" value={kind} />
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_itemId" value={itemId} />
      <ConfirmSubmit size="md" icon={<Trash2 aria-hidden />} confirmLabel="Excluir mesmo?" className="max-sm:px-3">
        Excluir
      </ConfirmSubmit>
      {state && !state.ok ? <span className="text-[13px] text-danger">{state.message}</span> : null}
    </form>
  );
}

/** Painel com os campos de um item. Para onde eles vão, quem usa decide (`action`). */
export function ItemForm({
  kind,
  title,
  description,
  icon,
  values,
  skills,
  translationLangs = [],
  hidden = {},
  state,
  action,
  pending,
  submit,
  intro,
  aside,
  onClose,
}: {
  kind: CollectionKind;
  title: string;
  description?: string;
  icon?: ReactNode;
  /** Valores de quando o painel abriu. */
  values: Values;
  skills: SkillOption[];
  translationLangs?: string[];
  /** Enviados junto com os campos. */
  hidden?: Record<string, string | undefined>;
  state: FormState;
  action: (formData: FormData) => void;
  pending: boolean;
  submit: { label: string; pending: string };
  /** Antes dos campos. */
  intro?: ReactNode;
  /** À esquerda dos botões. */
  aside?: ReactNode;
  onClose: () => void;
}) {
  const spec = COLLECTIONS[kind];
  const uid = useId();
  const formId = `${uid}-form`;
  const formRef = useFocusError(state);
  const byName = new Map(spec.fields.map((f) => [f.name, f]));
  const controllers = new Set(spec.fields.flatMap((f) => (f.showWhen ? [f.showWhen.field] : [])));
  const [watched, setWatched] = useState<Values>(() =>
    Object.fromEntries([...controllers].map((n) => [n, byName.get(n)?.type === "checkbox" ? Boolean(values[n]) : (values[n] ?? "")])),
  );

  const visible = (f: FieldSpec) =>
    !f.showWhen || watched[f.showWhen.field] === f.showWhen.is || Boolean(f.showWhen.keep && isFilled(values[f.name]));

  const renderFields = (names: string[]) => (
    <div className="grid grid-cols-6 gap-x-4 gap-y-5">
      {names
        .map((n) => byName.get(n)!)
        .filter(visible)
        .map((f) => (
          <FieldControl
            key={f.name}
            field={f}
            id={`${uid}-${f.name}`}
            state={state}
            values={values}
            skills={skills}
            onWatch={controllers.has(f.name) ? (v) => setWatched((w) => ({ ...w, [f.name]: v })) : undefined}
          />
        ))}
    </div>
  );

  return (
    <Drawer title={title} description={description} icon={icon} onClose={onClose}>
      <form id={formId} ref={formRef} action={action} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6" noValidate>
        <input type="hidden" name="_kind" value={kind} />
        {Object.entries(hidden).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
        <div className="flex flex-col gap-7">
          {intro}
          {spec.groups.map((g, i) =>
            g.more ? (
              <Disclosure key={i} icon={<Plus />} title="Mais detalhes" summary={g.more} open={g.fields.some((n) => isFilled(values[n]))}>
                {renderFields(g.fields)}
              </Disclosure>
            ) : (
              <section key={i}>
                {g.title ? <h3 className="mb-4 border-t border-line pt-6 text-sm font-semibold text-fg">{g.title}</h3> : null}
                {renderFields(g.fields)}
              </section>
            ),
          )}
          <Translations spec={spec} state={state} values={values} langs={translationLangs} />
        </div>
      </form>
      <footer className="shrink-0 border-t border-line px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-6">
        {state && !state.ok && state.message ? <FormMessage state={state} className="mb-3" /> : null}
        <div className="flex items-center gap-2">
          {aside}
          <div className="ml-auto flex gap-2 max-sm:flex-1 max-sm:justify-end">
            <DrawerCancel />
            <button type="submit" form={formId} disabled={pending} className={buttonClass("accent", "md", aside ? undefined : "max-sm:flex-1")}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
              {pending ? submit.pending : submit.label}
            </button>
          </div>
        </div>
      </footer>
    </Drawer>
  );
}

/** Painel de adicionar/editar um item de qualquer coleção do perfil. `item.id` vazio = novo. */
export function ItemDrawer({
  kind,
  profileId,
  item,
  onDone,
  ...rest
}: {
  kind: CollectionKind;
  profileId: string;
  item: EntityItem | null;
  skills: SkillOption[];
  translationLangs: string[];
  icon?: ReactNode;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const spec = COLLECTIONS[kind];
  const [state, action, pending] = useActionState(saveCollectionItemAction, undefined);
  const [values] = useState<Values>(() => ({
    ...Object.fromEntries(spec.fields.filter((f) => !item?.id && f.initial !== undefined).map((f) => [f.name, f.initial])),
    ...item?.values,
  }));

  useEffect(() => {
    if (state?.ok) onDone(item?.id ? "Alterações salvas." : "Adicionado ao perfil.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);

  return (
    <ItemForm
      kind={kind}
      title={item?.id ? `Editar ${spec.singular}` : spec.addLabel}
      description={item?.id ? item.title : undefined}
      values={values}
      hidden={{ _profileId: profileId, _itemId: item?.id }}
      state={state}
      action={action}
      pending={pending}
      submit={{ label: item?.id ? "Salvar" : "Adicionar", pending: "Salvando…" }}
      aside={item?.id ? <DeleteItem kind={kind} profileId={profileId} itemId={item.id} onDone={onDone} /> : null}
      {...rest}
    />
  );
}
