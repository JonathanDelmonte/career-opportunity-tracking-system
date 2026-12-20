"use client";

import { useActionState, useEffect, useId, type ReactNode } from "react";
import { FileText, IdCard } from "lucide-react";
import { callAction } from "@/lib/call-action";
import type { FormState } from "@/lib/forms";
import { COLLECTIONS } from "@/modules/profiles/fields";
import { checkImportItemAction } from "@/modules/resumes/import/actions";
import type { ItemData, PersonalImportField } from "@/modules/resumes/import/items";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Textarea } from "@/components/ui/field";
import { ItemForm, type SkillOption } from "@/components/profiles/item-drawer";
import { KIND_ICON } from "@/components/profiles/sections";
import { PERSONAL_LABELS, type Draft, type PersonalDraft } from "./import-items";

/** Corrige um item lido, com os mesmos campos do perfil. Nada é gravado: ele volta para a revisão. */
export function ImportItemDrawer({ draft, skills, onSave, onClose }: { draft: Draft; skills: SkillOption[]; onSave: (data: ItemData) => void; onClose: () => void }) {
  const spec = COLLECTIONS[draft.kind];
  const Icon = KIND_ICON[draft.kind];
  // Abre já mostrando o que falta.
  const initial: FormState<ItemData> = draft.errors ? { ok: false, fieldErrors: draft.errors, nonce: 1 } : undefined;
  const [state, action, pending] = useActionState((prev: FormState<ItemData>, fd: FormData) => callAction(() => checkImportItemAction(prev, fd)), initial);

  useEffect(() => {
    if (state?.ok && state.data) onSave(state.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);

  return (
    <ItemForm
      kind={draft.kind}
      title={`${draft.errors ? "Completar" : "Editar"} ${spec.singular}`}
      description="Só vai para o perfil quando você adicionar, no fim."
      icon={<Icon />}
      values={draft.data}
      skills={skills}
      state={state}
      action={action}
      pending={pending}
      submit={{ label: "Confirmar", pending: "Conferindo…" }}
      intro={
        draft.source ? (
          <Disclosure icon={<FileText />} title="Como estava no arquivo" summary="Para comparar com o que foi lido">
            <p className="whitespace-pre-line break-words text-sm leading-relaxed text-fg-muted">{draft.source}</p>
          </Disclosure>
        ) : null
      }
      onClose={onClose}
    />
  );
}

/** Corrige os dados pessoais lidos. Um campo deixado em branco sai da lista. */
export function ImportPersonalDrawer({ rows, onSave, onClose }: { rows: PersonalDraft[]; onSave: (values: Partial<Record<PersonalImportField, string>>) => void; onClose: () => void }): ReactNode {
  const uid = useId();
  return (
    <Drawer title="Editar dados pessoais" description="Só vão para o perfil quando você adicionar, no fim." icon={<IdCard />} onClose={onClose}>
      <form
        id={`${uid}-form`}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          onSave(Object.fromEntries(rows.map((r) => [r.field, String(fd.get(r.field) ?? "").trim()])));
        }}
        className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6"
        noValidate
      >
        {rows.map((r) => {
          const props = { id: `${uid}-${r.field}`, name: r.field, defaultValue: r.value, autoComplete: "off" };
          return (
            <Field key={r.field} label={PERSONAL_LABELS[r.field]} htmlFor={props.id} error={r.error} hint={r.current ? `No perfil hoje: ${r.current}` : undefined}>
              {r.field === "summary" ? <Textarea {...props} rows={7} /> : <Input {...props} />}
            </Field>
          );
        })}
      </form>
      <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-6">
        <DrawerCancel />
        <button type="submit" form={`${uid}-form`} className={buttonClass("accent", "md", "max-sm:flex-1")}>
          Confirmar
        </button>
      </footer>
    </Drawer>
  );
}
