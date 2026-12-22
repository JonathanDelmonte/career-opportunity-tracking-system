"use client";

import { useActionState, useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { saveEventRemindersAction } from "@/modules/events/actions";
import { DEADLINE_LEAD_OPTIONS, LEAD_DAY_OPTIONS, MINUTE_LEAD_OPTIONS, minutesLabel } from "@/modules/events/reminder-plan";
import { Button } from "@/components/ui/button";
import { MultiChoice } from "@/components/ui/choice";
import { Field, Input } from "@/components/ui/field";
import { errorsFor, FormMessage, SubmitButton } from "@/components/ui/form-controls";

const dayLabel = (n: number) => (n === 0 ? "No dia" : n === 1 ? "1 dia antes" : `${n} dias antes`);
export const LEAD_DAY_CHOICES = LEAD_DAY_OPTIONS.map((n) => ({ value: String(n), label: dayLabel(n) }));
export const DEADLINE_CHOICES = DEADLINE_LEAD_OPTIONS.map((n) => ({ value: String(n), label: n === 0 ? "No último dia" : dayLabel(n) }));
const MINUTE_CHOICES = MINUTE_LEAD_OPTIONS.map((n) => ({ value: String(n), label: minutesLabel(n).replace(/^Uma/, "1") }));

const DATES_MAX = 5;

interface Selected {
  days: number[];
  minutes: number[];
  deadline: number[];
  /** "AAAA-MM-DDTHH:MM", no fuso da pessoa. */
  dates: string[];
}

interface Props {
  profileId: string;
  eventId: string;
  selected: Selected;
  /** Os lembretes foram escolhidos só para este evento. */
  custom: boolean;
  /** O evento tem horário: cabe avisar minutos antes. */
  timed: boolean;
  hasDeadline: boolean;
}

/** Lembretes de um evento salvo: antecedências prontas, datas marcadas e o caminho de volta ao padrão do perfil. */
export function EventReminders({ profileId, eventId, selected, custom, timed, hasDeadline }: Props) {
  const [state, action] = useActionState(saveEventRemindersAction, undefined);
  const hidden = (
    <>
      <input type="hidden" name="_profileId" value={profileId} />
      <input type="hidden" name="_eventId" value={eventId} />
    </>
  );
  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-5" noValidate>
        {hidden}
        {/* Depois de salvar ou de voltar ao padrão, as opções começam do que ficou gravado; a mensagem continua à vista. */}
        <ReminderFields key={JSON.stringify(selected)} selected={selected} timed={timed} hasDeadline={hasDeadline} dateError={errorsFor(state, "date")} />
        <FormMessage state={state} />
        <SubmitButton variant="secondary" pendingLabel="Salvando…" className="self-start">
          Salvar lembretes
        </SubmitButton>
      </form>
      {custom ? (
        <form action={action} className="border-t border-line pt-4">
          {hidden}
          <input type="hidden" name="mode" value="default" />
          <SubmitButton variant="ghost" size="sm">
            <RotateCcw aria-hidden /> Voltar aos lembretes padrão do perfil
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

function ReminderFields({ selected, timed, hasDeadline, dateError }: Pick<Props, "selected" | "timed" | "hasDeadline"> & { dateError?: string[] }) {
  // Controlado: depois de uma data recusada, o que a pessoa digitou continua no campo.
  const [dates, setDates] = useState(() => selected.dates.map((value, i) => ({ id: i, value })));
  const [nextId, setNextId] = useState(selected.dates.length);
  const change = (id: number, value: string) => setDates((v) => v.map((d) => (d.id === id ? { ...d, value } : d)));
  return (
    <>
      <Field label="Antes do evento" htmlFor="r-days" group>
        <MultiChoice id="r-days" name="days" label="Antes do evento" options={LEAD_DAY_CHOICES} defaultValue={selected.days.map(String)} />
      </Field>
      {timed ? (
        <Field label="No próprio dia" htmlFor="r-minutes" group>
          <MultiChoice id="r-minutes" name="minutes" label="No próprio dia" options={MINUTE_CHOICES} defaultValue={selected.minutes.map(String)} />
        </Field>
      ) : null}
      {hasDeadline ? (
        <Field label="Antes do fim das inscrições" htmlFor="r-deadline" group hint="Para de avisar quando você marca que se inscreveu.">
          <MultiChoice id="r-deadline" name="deadline" label="Antes do fim das inscrições" options={DEADLINE_CHOICES} defaultValue={selected.deadline.map(String)} />
        </Field>
      ) : null}
      <Field label="Em datas que você marcar" htmlFor="r-dates" group error={dateError}>
        {dates.length ? (
          <ul className="flex flex-col gap-2">
            {dates.map((d, i) => (
              <li key={d.id} className="flex items-center gap-1.5">
                <Input name="date" type="datetime-local" value={d.value} onChange={(e) => change(d.id, e.target.value)} aria-label={`Data e hora do lembrete ${i + 1}`} aria-invalid={dateError ? true : undefined} className="max-w-64" />
                <button
                  type="button"
                  aria-label={`Tirar o lembrete ${i + 1}`}
                  onClick={() => setDates((v) => v.filter((x) => x.id !== d.id))}
                  className="inline-flex size-10 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {dates.length < DATES_MAX ? (
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            onClick={() => {
              setDates((v) => [...v, { id: nextId, value: "" }]);
              setNextId(nextId + 1);
            }}
          >
            <Plus aria-hidden /> Marcar data e hora
          </Button>
        ) : null}
      </Field>
    </>
  );
}
