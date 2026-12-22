"use client";

import { useActionState, useState } from "react";
import { Link2 } from "lucide-react";
import { registerEventLinkAction } from "@/modules/events/actions";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";
import { EventDrawerForm, type EventFormOptions } from "./event-form";

interface Props {
  profileId: string;
  profileLabel: string;
  options: EventFormOptions;
}

/** "Registrar por link": o Farol lê a página do evento uma vez; o que faltar, a pessoa completa. */
export function RegisterEventLink(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Link2 aria-hidden /> Registrar por link
      </Button>
      {open ? <LinkDrawer {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function LinkDrawer({ profileId, profileLabel, options, onClose }: Props & { onClose: () => void }) {
  const [state, action] = useActionState(registerEventLinkAction, undefined);
  const error = errorsFor(state, "url");
  const draft = state?.ok ? state.data : undefined;
  return (
    <Drawer title={draft ? "Completar o evento" : "Registrar evento por link"} description={`O evento fica no calendário do perfil ${profileLabel}, só para ele.`} icon={<Link2 />} onClose={onClose}>
      {draft ? (
        <EventDrawerForm profileId={profileId} link={draft.link} values={draft.values} options={options} message={state?.message} />
      ) : (
        <form action={action} className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6" noValidate>
          <input type="hidden" name="_profileId" value={profileId} />
          <Field
            label="Endereço do evento"
            htmlFor="event-url"
            required
            error={error}
            hint="Sympla, Even3, Eventbrite, Doity, Meetup, Luma, Sebrae ou o site do próprio evento. O Farol abre a página uma vez e pega nome, data, lugar e preço."
          >
            <Input
              id="event-url"
              name="url"
              type="url"
              inputMode="url"
              required
              autoFocus
              defaultValue={pickValue(state, "url", "")}
              placeholder="https://…"
              aria-invalid={error ? true : undefined}
              aria-describedby="event-url-msg"
            />
          </Field>
          {error ? null : <FormMessage state={state} />}
          <div className="flex justify-end gap-2">
            <DrawerCancel />
            <SubmitButton variant="accent" pendingLabel="Lendo a página…">
              Registrar
            </SubmitButton>
          </div>
        </form>
      )}
    </Drawer>
  );
}
