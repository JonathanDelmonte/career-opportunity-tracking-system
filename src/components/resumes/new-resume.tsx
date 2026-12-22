"use client";

import { useActionState, useId, useState } from "react";
import { FilePlus2, Loader2, Plus } from "lucide-react";
import { createResumeAction } from "@/modules/resumes/actions";
import type { ResumeTemplateKey } from "@/modules/resumes/config";
import { RESUME_TITLE_MAX, resumeLanguageName, suggestedTitle } from "@/modules/resumes/naming";
import { RESUME_LOCALES } from "@/lib/languages";
import { Button, buttonClass } from "@/components/ui/button";
import { ChoiceGroup, Switch } from "@/components/ui/choice";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, errorsFor } from "@/components/ui/form-controls";
import { useFocusError } from "@/components/ui/use-focus-error";
import { personChoice, type Person } from "@/components/profiles/profile-avatar";
import { TemplateTiles } from "./template-tiles";

/** De quem é o currículo. */
interface ResumePerson extends Person {
  /** Idioma em que o perfil foi escrito. */
  language: string;
  mainResumeId: string | null;
}

function NewResumeDrawer({ people, personId, onClose }: { people: ResumePerson[]; personId: string; onClose: () => void }) {
  const uid = useId();
  const [state, action, pending] = useActionState(createResumeAction, undefined);
  const formRef = useFocusError(state);
  const [person, setPerson] = useState(() => people.find((p) => p.id === personId) ?? people[0]!);
  const [language, setLanguage] = useState(person.language);
  const [template, setTemplate] = useState<ResumeTemplateKey>("PROFESSIONAL");
  const [title, setTitle] = useState("");
  const [area, setArea] = useState("");

  return (
    <Drawer title="Novo currículo" description="Usa os dados do perfil. Você escolhe o que aparece." icon={<FilePlus2 />} onClose={onClose}>
      <form id={`${uid}-form`} ref={formRef} action={action} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6" noValidate>
        <input type="hidden" name="profileId" value={person.id} />
        <input type="hidden" name="masterId" value={person.mainResumeId ?? ""} />
        <div className="flex flex-col gap-7">
          {people.length > 1 ? (
            <Field label="De quem" htmlFor={`${uid}-person`} group>
              <ChoiceGroup
                id={`${uid}-person`}
                label="De quem"
                options={people.map(personChoice)}
                value={person.id}
                onChange={(id) => {
                  const next = people.find((p) => p.id === id)!;
                  setPerson(next);
                  setLanguage(next.language);
                }}
              />
            </Field>
          ) : null}
          <Field
            label="Idioma"
            htmlFor={`${uid}-language`}
            group
            hint={language === person.language ? undefined : `O que não tiver tradução no perfil sai em ${resumeLanguageName(person.language)}. Dá para traduzir depois.`}
          >
            <ChoiceGroup id={`${uid}-language`} name="language" label="Idioma" options={RESUME_LOCALES} value={language} onChange={setLanguage} />
          </Field>
          <Field label="Modelo" group>
            <TemplateTiles name="template" value={template} onChange={setTemplate} />
          </Field>
          <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Área ou vaga" htmlFor={`${uid}-area`} hint="Opcional. Só para você se organizar.">
              <Input id={`${uid}-area`} name="targetArea" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Ex.: Desenvolvimento web" maxLength={60} autoComplete="off" />
            </Field>
            <Field label="Nome do currículo" htmlFor={`${uid}-title`} error={errorsFor(state, "title")} hint="Opcional. Em branco, fica o nome sugerido.">
              <Input id={`${uid}-title`} name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={suggestedTitle(language, area)} maxLength={RESUME_TITLE_MAX} autoComplete="off" />
            </Field>
          </div>
          {person.mainResumeId ? (
            <Switch name="copyMaster" defaultChecked label="Começar igual ao currículo principal" help="Copia a ordem das seções, o que está escondido e os contatos. Depois, um não muda o outro." />
          ) : null}
        </div>
      </form>
      <footer className="shrink-0 border-t border-line px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-6">
        {state && !state.ok ? <FormMessage state={state} className="mb-3" /> : null}
        <div className="flex justify-end gap-2">
          <DrawerCancel />
          <button type="submit" form={`${uid}-form`} disabled={pending} className={buttonClass("accent", "md", "max-sm:flex-1")}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {pending ? "Criando…" : "Criar currículo"}
          </button>
        </div>
      </footer>
    </Drawer>
  );
}

/** Abre o painel "Novo currículo": botão do cabeçalho ou, com `tile`, o último quadro da lista de uma pessoa. */
export function NewResume({ people, personId, tile = false }: { people: ResumePerson[]; personId: string; tile?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {tile ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="group flex h-full min-h-32 w-full flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.16] p-6 text-center transition-colors hover:border-accent/50 hover:bg-white/[0.02]"
        >
          <span className="mb-3 flex size-11 items-center justify-center rounded-xl bg-white/[0.05] text-fg-muted transition-colors group-hover:bg-accent/10 group-hover:text-accent" aria-hidden>
            <Plus className="size-5" />
          </span>
          <span className="text-[15px] font-medium text-fg">Novo currículo</span>
          <span className="mt-0.5 text-[13px] text-fg-subtle">Para outro idioma ou outra vaga</span>
        </button>
      ) : (
        <Button variant="accent" onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Novo currículo
        </Button>
      )}
      {open ? <NewResumeDrawer people={people} personId={personId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
