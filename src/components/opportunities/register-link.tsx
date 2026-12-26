"use client";

import { useActionState, useState } from "react";
import { Link2 } from "lucide-react";
import { registerLinkAction } from "@/modules/opportunities/actions";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

/** "Registrar por link": guarda uma vaga achada em qualquer site, só para este perfil. */
export function RegisterLink({ profileId, profileLabel }: { profileId: string; profileLabel: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(registerLinkAction, undefined);
  const e = (name: string) => errorsFor(state, name);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Link2 aria-hidden /> Registrar por link
      </Button>
      {open ? (
        <Drawer
          title="Registrar vaga por link"
          description={`A vaga fica salva só no perfil ${profileLabel}.`}
          icon={<Link2 />}
          onClose={() => setOpen(false)}
        >
          <form action={action} className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6" noValidate>
            <input type="hidden" name="_profileId" value={profileId} />
            <Field label="Endereço da vaga" htmlFor="url" required error={e("url")} hint="O Farol lê a página uma vez para pegar título, empresa, local e descrição. LinkedIn, Indeed e Glassdoor não permitem leitura automatizada: para eles, preencha os campos abaixo e, depois, cole o texto da vaga.">
              <Input id="url" name="url" type="url" inputMode="url" required defaultValue={pickValue(state, "url", "")} placeholder="https://…" aria-describedby="url-msg" />
            </Field>
            <Field label="Título da vaga" htmlFor="title" error={e("title")} hint="Opcional quando a página traz os dados da vaga.">
              <Input id="title" name="title" maxLength={240} defaultValue={pickValue(state, "title", "")} aria-describedby="title-msg" />
            </Field>
            <Field label="Empresa" htmlFor="company" error={e("company")}>
              <Input id="company" name="company" maxLength={160} defaultValue={pickValue(state, "company", "")} />
            </Field>
            <Field label="Local" htmlFor="location" hint="Cidade e país, com “remoto” ou “híbrido” se for o caso. Serve para conferir se você pode trabalhar lá.">
              <Input id="location" name="location" maxLength={160} defaultValue={pickValue(state, "location", "")} placeholder="Recife, PE (híbrido)" aria-describedby="location-msg" />
            </Field>
            <FormMessage state={state} />
            <div className="flex justify-end gap-2">
              <DrawerCancel />
              <SubmitButton variant="accent" pendingLabel="Lendo a página…">
                Registrar
              </SubmitButton>
            </div>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
