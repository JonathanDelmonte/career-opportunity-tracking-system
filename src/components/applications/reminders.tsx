"use client";

import { useActionState, useState } from "react";
import { BellRing, CalendarClock, Check, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { deleteReminderAction, saveReminderAction, setReminderDoneAction } from "@/modules/applications/actions";
import { LEAD_OPTIONS, REMINDER_KINDS, REMINDER_LABELS, type ReminderKind } from "@/modules/applications/reminder-kinds";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";
import { ActionMenu, MenuConfirm, MenuItem, useCloseMenu } from "@/components/ui/menu";

export interface ReminderView {
  id: string;
  kind: ReminderKind;
  title: string;
  /** Valor do campo de data e hora, no fuso do perfil. */
  when: string;
  whenText: string;
  late: boolean;
  leadMinutes: number;
  place: string | null;
  notes: string | null;
  done: boolean;
}

const HINTS: Record<ReminderKind, string> = {
  INTERVIEW: "Se a candidatura já saiu, a etapa muda para Entrevista.",
  TASK: "Teste online, documento para mandar, estudo para a entrevista…",
  FOLLOW_UP: "Lembrar de perguntar sobre o andamento.",
};

function ReminderForm({ applicationId, reminder, nowInput, onClose }: { applicationId: string; reminder: ReminderView | null; nowInput: string; onClose: () => void }) {
  const [state, action] = useActionState(async (prev: Awaited<ReturnType<typeof saveReminderAction>>, fd: FormData) => {
    const result = await saveReminderAction(prev, fd);
    if (result?.ok) onClose();
    return result;
  }, undefined);
  const [kind, setKind] = useState<ReminderKind>(reminder?.kind ?? "INTERVIEW");
  const e = (name: string) => errorsFor(state, name);
  return (
    <Drawer title={reminder ? "Editar lembrete" : "Novo lembrete"} description="O aviso chega em Notificações, com a antecedência que você escolher." icon={<BellRing />} onClose={onClose}>
      <form action={action} className="flex min-h-0 flex-1 flex-col" noValidate>
        <input type="hidden" name="_applicationId" value={applicationId} />
        {reminder ? <input type="hidden" name="_reminderId" value={reminder.id} /> : null}
        <div className="scrollbar-thin flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5 sm:px-6">
          <Field label="Tipo" htmlFor="reminder-kind" group error={e("kind")} hint={HINTS[kind]}>
            <ChoiceGroup id="reminder-kind" name="kind" label="Tipo" options={REMINDER_KINDS.map((k) => ({ value: k, label: REMINDER_LABELS[k] }))} value={kind} onChange={(k) => setKind(k as ReminderKind)} />
          </Field>
          <Field label="Título" htmlFor="reminder-title" error={e("title")} required={kind !== "INTERVIEW"}>
            <Input id="reminder-title" name="title" maxLength={120} placeholder={kind === "INTERVIEW" ? "Entrevista" : kind === "TASK" ? "Ex.: fazer o teste de lógica" : "Ex.: perguntar sobre o andamento"} defaultValue={pickValue(state, "title", reminder?.title ?? "")} />
          </Field>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field label="Data e hora" htmlFor="reminder-when" required error={e("when")}>
              <Input id="reminder-when" name="when" type="datetime-local" min={reminder ? undefined : nowInput} defaultValue={pickValue(state, "when", reminder?.when ?? "")} />
            </Field>
            <Field label="Avisar" htmlFor="reminder-lead" error={e("leadMinutes")}>
              <Select id="reminder-lead" name="leadMinutes" defaultValue={pickValue(state, "leadMinutes", reminder?.leadMinutes ?? 1440)}>
                {LEAD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Local ou link" htmlFor="reminder-place" error={e("place")}>
            <Input id="reminder-place" name="place" maxLength={300} placeholder="Endereço ou link da chamada" defaultValue={pickValue(state, "place", reminder?.place ?? "")} />
          </Field>
          <Field label="Anotações" htmlFor="reminder-notes" error={e("notes")}>
            <Textarea id="reminder-notes" name="notes" rows={4} maxLength={2000} placeholder="Com quem é, o que levar, perguntas para fazer…" defaultValue={pickValue(state, "notes", reminder?.notes ?? "")} />
          </Field>
          <FormMessage state={state} />
        </div>
        <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">
          <DrawerCancel />
          <SubmitButton variant="accent" pendingLabel="Salvando…">
            Salvar
          </SubmitButton>
        </footer>
      </form>
    </Drawer>
  );
}

function ItemMenu({ reminder, onEdit }: { reminder: ReminderView; onEdit: () => void }) {
  const close = useCloseMenu();
  const [confirming, setConfirming] = useState(false);
  const [state, remove] = useActionState(deleteReminderAction, undefined);
  if (confirming)
    return (
      <MenuConfirm title={`Excluir “${reminder.title}”?`} action={remove} error={state && !state.ok ? state.message : undefined} onCancel={() => setConfirming(false)}>
        <input type="hidden" name="_reminderId" value={reminder.id} />
      </MenuConfirm>
    );
  return (
    <>
      <MenuItem
        icon={<Pencil aria-hidden />}
        onClick={() => {
          close();
          onEdit();
        }}
      >
        Editar
      </MenuItem>
      <MenuItem icon={<Trash2 aria-hidden />} tone="danger" onClick={() => setConfirming(true)}>
        Excluir
      </MenuItem>
    </>
  );
}

const isLink = (s: string) => /^https?:\/\/\S+$/i.test(s);

function Item({ reminder, onEdit }: { reminder: ReminderView; onEdit: () => void }) {
  const [state, toggle] = useActionState(setReminderDoneAction, undefined);
  const { done, late, place } = reminder;
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <form action={toggle}>
        <input type="hidden" name="_reminderId" value={reminder.id} />
        {done ? null : <input type="hidden" name="done" value="on" />}
        <button
          type="submit"
          aria-label={done ? `Reabrir ${reminder.title}` : `Concluir ${reminder.title}`}
          className={cn(
            "mt-0.5 flex size-[18px] items-center justify-center rounded-full border transition-colors",
            done ? "border-success bg-success/20 text-success" : "border-white/25 text-transparent hover:border-success hover:text-success",
          )}
        >
          <Check className="size-3" strokeWidth={3} aria-hidden />
        </button>
      </form>
      <div className="min-w-0 flex-1">
        <p className={cn("break-words text-[13px] leading-snug", done ? "text-fg-subtle line-through" : "text-fg")}>{reminder.title}</p>
        <p className={cn("mt-0.5 flex items-center gap-1.5 text-xs", late && !done ? "text-warning" : "text-fg-subtle")}>
          <CalendarClock className="size-3.5 shrink-0" aria-hidden /> {reminder.whenText}
          {reminder.kind !== "FOLLOW_UP" && reminder.title !== REMINDER_LABELS[reminder.kind] ? ` · ${REMINDER_LABELS[reminder.kind].toLowerCase()}` : ""}
        </p>
        {place ? (
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-fg-subtle">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            {isLink(place) ? (
              <a href={place} target="_blank" rel="noopener noreferrer nofollow" className="truncate text-accent hover:underline">
                {place}
              </a>
            ) : (
              <span className="break-words">{place}</span>
            )}
          </p>
        ) : null}
        {reminder.notes ? <p className="mt-1 whitespace-pre-line break-words text-xs leading-relaxed text-fg-muted">{reminder.notes}</p> : null}
        {state && !state.ok ? <p className="mt-1 text-xs text-danger">{state.message}</p> : null}
      </div>
      <ActionMenu label={`Opções de ${reminder.title}`} title={reminder.title} className="-mr-2 -mt-1.5 size-8 sm:size-8">
        <ItemMenu reminder={reminder} onEdit={onEdit} />
      </ActionMenu>
    </li>
  );
}

/** Entrevistas, tarefas e lembretes de acompanhamento desta candidatura. */
export function Reminders({ applicationId, reminders, nowInput }: { applicationId: string; reminders: ReminderView[]; nowInput: string }) {
  const [form, setForm] = useState<{ reminder: ReminderView | null } | null>(null);
  return (
    <section className="surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-fg">Agenda</h2>
        <Button size="sm" variant="ghost" className="-mr-2" onClick={() => setForm({ reminder: null })}>
          <Plus aria-hidden /> Adicionar
        </Button>
      </div>
      <div className="px-5 py-4">
        {reminders.length ? (
          <ul className="divide-y divide-line">
            {reminders.map((r) => (
              <Item key={r.id} reminder={r} onEdit={() => setForm({ reminder: r })} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] leading-relaxed text-fg-subtle">Marque entrevistas, testes e prazos para o Farol avisar antes.</p>
        )}
      </div>
      {form ? <ReminderForm applicationId={applicationId} reminder={form.reminder} nowInput={nowInput} onClose={() => setForm(null)} /> : null}
    </section>
  );
}
