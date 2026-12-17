"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { Pencil, Plus, Trash2, Languages, ChevronDown } from "lucide-react";
import { COLLECTIONS, type CollectionKind, type FieldSpec } from "@/modules/profiles/fields";
import { deleteCollectionItemAction, saveCollectionItemAction } from "@/modules/profiles/actions";
import type { EntityItem } from "@/modules/profiles/present";
import { countryOptions } from "@/lib/countries";
import { languageName, languageOptions } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor, pickBool, pickList, pickValue } from "@/components/ui/form-controls";
import { EmptyState } from "@/components/ui/layout";
import type { FormState } from "@/lib/forms";

export interface SkillOption {
  id: string;
  name: string;
  status: "PROVEN" | "PRACTICED" | "LEARNING";
}

const WIDTH: Record<NonNullable<FieldSpec["width"]>, string> = {
  full: "sm:col-span-6",
  half: "sm:col-span-3",
  third: "sm:col-span-2",
};

function FieldControl({
  field,
  state,
  values,
  skills,
  idPrefix,
}: {
  field: FieldSpec;
  state: FormState;
  values: Record<string, unknown>;
  skills: SkillOption[];
  idPrefix: string;
}) {
  const id = `${idPrefix}-${field.name}`;
  const errors = errorsFor(state, field.name);
  const invalid = errors ? true : undefined;
  const value = pickValue(state, field.name, values[field.name]);
  const countries = useMemo(() => (field.type === "country" ? countryOptions() : []), [field.type]);
  const langs = useMemo(() => (field.type === "language" ? languageOptions() : []), [field.type]);

  if (field.type === "checkbox") {
    return (
      <div className={cn("col-span-6 flex items-end pb-1.5", WIDTH[field.width ?? "full"])}>
        <Checkbox name={field.name} label={field.label} help={field.help} defaultChecked={pickBool(state, field.name, Boolean(values[field.name]))} />
      </div>
    );
  }

  if (field.type === "skills") {
    const selected = new Set(pickList(state, field.name, (values[field.name] as string[] | undefined) ?? []));
    return (
      <Field label={field.label} className={cn("col-span-6", WIDTH[field.width ?? "full"])} hint={skills.length ? undefined : "Cadastre competências na seção Competências para vinculá-las aqui."}>
        {skills.length ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={field.label}>
            {skills.map((s) => (
              <label key={s.id} className="cursor-pointer">
                <input type="checkbox" name={field.name} value={s.id} defaultChecked={selected.has(s.id)} className="peer sr-only" />
                <span className="inline-flex h-7 items-center rounded-md border border-line-strong bg-ink-850 px-2.5 text-xs text-fg-muted transition-colors hover:border-white/25 peer-checked:border-accent/50 peer-checked:bg-accent/10 peer-checked:text-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40">
                  {s.name}
                  {s.status === "LEARNING" ? <span className="ml-1 text-[10px] opacity-70">(aprendendo)</span> : null}
                </span>
              </label>
            ))}
          </div>
        ) : null}
      </Field>
    );
  }

  let control: React.ReactNode;
  switch (field.type) {
    case "textarea":
    case "lines":
      control = (
        <Textarea
          id={id}
          name={field.name}
          rows={field.rows ?? (field.type === "lines" ? 3 : 4)}
          defaultValue={value}
          placeholder={field.placeholder ?? (field.type === "lines" ? "Um item por linha" : undefined)}
          aria-invalid={invalid}
        />
      );
      break;
    case "select":
      control = (
        <Select id={id} name={field.name} defaultValue={value} aria-invalid={invalid} required={field.required}>
          {!field.required || field.allowEmpty ? <option value="">—</option> : <option value="" disabled hidden>Selecione…</option>}
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
      break;
    case "country":
      control = (
        <Select id={id} name={field.name} defaultValue={value} aria-invalid={invalid}>
          <option value="">{field.required ? "Selecione…" : "—"}</option>
          {countries.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
      break;
    case "language":
      control = (
        <Select id={id} name={field.name} defaultValue={value} aria-invalid={invalid}>
          <option value="">Selecione…</option>
          {langs.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
      break;
    case "number":
      control = <Input id={id} name={field.name} type="number" inputMode="numeric" min={field.min} max={field.max} defaultValue={value} aria-invalid={invalid} />;
      break;
    case "month":
      control = <Input id={id} name={field.name} type="month" defaultValue={value} aria-invalid={invalid} placeholder="AAAA-MM" />;
      break;
    case "date":
      control = <Input id={id} name={field.name} type="date" defaultValue={value} aria-invalid={invalid} />;
      break;
    case "url":
      control = <Input id={id} name={field.name} type="url" inputMode="url" placeholder={field.placeholder ?? "https://"} defaultValue={value} aria-invalid={invalid} />;
      break;
    case "list": {
      const raw = state && !state.ok && state.values && field.name in state.values ? state.values[field.name] : values[field.name];
      const text = Array.isArray(raw) ? raw.join(", ") : raw == null ? "" : String(raw);
      control = <Input id={id} name={field.name} defaultValue={text} placeholder={field.placeholder} aria-invalid={invalid} />;
      break;
    }
    default:
      control = <Input id={id} name={field.name} defaultValue={value} placeholder={field.placeholder} aria-invalid={invalid} />;
  }

  return (
    <Field
      label={field.label}
      htmlFor={id}
      hint={field.help}
      error={errors}
      required={field.required}
      className={cn("col-span-6", WIDTH[field.width ?? "full"])}
    >
      {control}
    </Field>
  );
}

function TranslationsEditor({
  kind,
  state,
  values,
  langs,
}: {
  kind: CollectionKind;
  state: FormState;
  values: Record<string, unknown>;
  langs: string[];
}) {
  const spec = COLLECTIONS[kind];
  const [lang, setLang] = useState(langs[0] ?? "en");
  if (!spec.translatable?.length || !langs.length) return null;
  const filled = langs.filter((l) => spec.translatable!.some((t) => pickValue(state, `tr.${l}.${t.name}`, values[`tr.${l}.${t.name}`])));
  return (
    <details className="col-span-6 group rounded-lg border border-line bg-ink-850/50" open={filled.length > 0 || undefined}>
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] text-fg-muted hover:text-fg">
        <Languages className="size-4" aria-hidden />
        Traduções para currículos em outros idiomas
        {filled.length ? <span className="text-xs text-fg-subtle">({filled.map((l) => l.toUpperCase()).join(", ")})</span> : null}
        <ChevronDown className="ml-auto size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line p-3">
        <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Idioma da tradução">
          {langs.map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              aria-selected={lang === l}
              onClick={() => setLang(l)}
              className={cn(
                "h-7 rounded-md px-2.5 text-xs transition-colors",
                lang === l ? "bg-white/[0.08] text-fg" : "text-fg-subtle hover:text-fg",
              )}
            >
              {languageName(l)}
            </button>
          ))}
        </div>
        <p className="mb-3 text-xs text-fg-subtle">
          Traduza apenas o que for verdadeiro no original. Campos vazios usam o texto original no currículo.
        </p>
        {langs.map((l) => (
          <div key={l} hidden={lang !== l} className="grid grid-cols-1 gap-3">
            {spec.translatable!.map((t) => {
              const name = `tr.${l}.${t.name}`;
              const v = pickValue(state, name, values[name]);
              return (
                <Field key={name} label={`${t.label} (${l.toUpperCase()})`} htmlFor={name}>
                  {t.type === "text" ? (
                    <Input id={name} name={name} defaultValue={v} />
                  ) : (
                    <Textarea id={name} name={name} rows={t.type === "lines" ? 3 : 3} defaultValue={v} placeholder={t.type === "lines" ? "Um item por linha" : undefined} />
                  )}
                </Field>
              );
            })}
          </div>
        ))}
      </div>
    </details>
  );
}

function ItemForm({
  kind,
  profileId,
  item,
  skills,
  translationLangs,
  onDone,
}: {
  kind: CollectionKind;
  profileId: string;
  item: EntityItem | null;
  skills: SkillOption[];
  translationLangs: string[];
  onDone: () => void;
}) {
  const spec = COLLECTIONS[kind];
  const [state, action] = useActionState(saveCollectionItemAction, undefined);
  const values = item?.values ?? {};
  useEffect(() => {
    if (state?.ok) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);
  const idPrefix = `${kind}-${item?.id ?? "new"}`;

  return (
    <form action={action} className="animate-rise" noValidate>
      <input type="hidden" name="_kind" value={kind} />
      <input type="hidden" name="_profileId" value={profileId} />
      {item?.id ? <input type="hidden" name="_itemId" value={item.id} /> : null}
      <div className="grid grid-cols-6 gap-x-4 gap-y-4">
        {spec.fields.map((f) => (
          <FieldControl key={f.name} field={f} state={state} values={values} skills={skills} idPrefix={idPrefix} />
        ))}
        <TranslationsEditor kind={kind} state={state} values={values} langs={translationLangs} />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <SubmitButton size="sm" pendingLabel="Salvando…">
          {item?.id ? "Salvar alterações" : spec.addLabel}
        </SubmitButton>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancelar
        </Button>
        <FormMessage state={state?.ok ? undefined : state} className="w-full sm:w-auto sm:ml-2" />
      </div>
    </form>
  );
}

function DeleteItem({ kind, profileId, itemId }: { kind: CollectionKind; profileId: string; itemId: string }) {
  const [state, action] = useActionState(deleteCollectionItemAction, undefined);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="_kind" value={kind} />
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_itemId" value={itemId} />
      <ConfirmSubmit icon={<Trash2 aria-hidden />} confirmLabel="Excluir?">
        <span className="sr-only sm:not-sr-only">Excluir</span>
      </ConfirmSubmit>
      {state && !state.ok ? <span className="text-xs text-danger">{state.message}</span> : null}
    </form>
  );
}

export function EntityManager({
  kind,
  profileId,
  items,
  skills = [],
  translationLangs = [],
  emptyIcon,
  prefill,
}: {
  kind: CollectionKind;
  profileId: string;
  items: EntityItem[];
  skills?: SkillOption[];
  translationLangs?: string[];
  emptyIcon?: React.ReactNode;
  /** valores iniciais sugeridos para um novo item (ex.: modelos de instrução) */
  prefill?: { label: string; values: Record<string, unknown> }[];
}) {
  const spec = COLLECTIONS[kind];
  const [editing, setEditing] = useState<string | null>(null); // id | "new"
  const [draft, setDraft] = useState<EntityItem | null>(null);

  const startNew = (values?: Record<string, unknown>) => {
    setDraft(values ? { id: "", title: "", values } : null);
    setEditing("new");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-fg-subtle num">
          {items.length} {items.length === 1 ? "item" : "itens"}
        </p>
        {editing !== "new" ? (
          <Button size="sm" variant="secondary" onClick={() => startNew()}>
            <Plus aria-hidden /> {spec.addLabel}
          </Button>
        ) : null}
      </div>

      {prefill?.length && editing !== "new" ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-subtle">
          <span>Modelos:</span>
          {prefill.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => startNew(p.values)}
              className="rounded-md border border-line-strong px-2 py-1 text-xs text-fg-muted hover:border-white/25 hover:text-fg"
            >
              {p.label}
            </button>
          ))}
        </div>
      ) : null}

      {editing === "new" ? (
        <div className="surface p-5">
          <p className="mb-4 text-sm font-medium text-fg">{spec.addLabel}</p>
          <ItemForm
            kind={kind}
            profileId={profileId}
            item={draft ? { ...draft, id: "" } : null}
            skills={skills}
            translationLangs={translationLangs}
            onDone={() => {
              setEditing(null);
              setDraft(null);
            }}
          />
        </div>
      ) : null}

      {items.length === 0 && editing !== "new" ? (
        <div className="surface">
          <EmptyState icon={emptyIcon} title={spec.emptyText} description={spec.description} />
        </div>
      ) : null}

      {items.length ? (
        <ul className="surface divide-y divide-line">
          {items.map((item) =>
            editing === item.id ? (
              <li key={item.id} className="p-5">
                <ItemForm
                  key={item.id}
                  kind={kind}
                  profileId={profileId}
                  item={item}
                  skills={skills}
                  translationLangs={translationLangs}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li key={item.id} className="group flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="text-sm font-medium text-fg">{item.title}</h3>
                    {item.meta ? <span className="text-xs text-fg-subtle num">{item.meta}</span> : null}
                  </div>
                  {item.subtitle ? <p className="mt-0.5 text-[13px] text-fg-muted">{item.subtitle}</p> : null}
                  {item.badges?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {item.badges.map((b, i) => (
                        <Badge key={i} tone={b.tone}>
                          {b.label}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                  {item.body ? <p className="mt-2 max-w-3xl whitespace-pre-line text-[13px] leading-relaxed text-fg-muted line-clamp-4">{item.body}</p> : null}
                  {item.bullets?.length ? (
                    <ul className="mt-2 flex max-w-3xl list-disc flex-col gap-0.5 pl-4 text-[13px] text-fg-muted marker:text-fg-subtle">
                      {item.bullets.slice(0, 4).map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                      {item.bullets.length > 4 ? <li className="list-none text-fg-subtle">+{item.bullets.length - 4}</li> : null}
                    </ul>
                  ) : null}
                  {item.chips?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {item.chips.map((c) => (
                        <span key={c} className="rounded border border-line px-1.5 text-[11px] text-fg-subtle">
                          {c}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1 sm:opacity-60 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(item.id)}>
                    <Pencil aria-hidden /> <span className="sr-only sm:not-sr-only">Editar</span>
                  </Button>
                  <DeleteItem kind={kind} profileId={profileId} itemId={item.id} />
                </div>
              </li>
            ),
          )}
        </ul>
      ) : null}
    </div>
  );
}
