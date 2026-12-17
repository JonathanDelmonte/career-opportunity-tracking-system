"use client";

import { useActionState, useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { createResumeAction, deleteResumeAction, duplicateResumeAction } from "@/modules/resumes/actions";
import { RESUME_LOCALES } from "@/lib/languages";
import { Checkbox, Field, Input, Select } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";
import { buttonClass } from "@/components/ui/button";

export function NewResumeForm({
  profiles,
  defaultProfileId,
}: {
  profiles: { id: string; label: string; masterId: string | null }[];
  defaultProfileId: string | null;
}) {
  const [state, action] = useActionState(createResumeAction, undefined);
  const [profileId, setProfileId] = useState(defaultProfileId ?? profiles[0]?.id ?? "");
  const masterId = profiles.find((p) => p.id === profileId)?.masterId ?? "";
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="masterId" value={masterId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Perfil" htmlFor="nr-profile">
          <Select id="nr-profile" name="profileId" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Título" htmlFor="nr-title" error={errorsFor(state, "title")}>
          <Input id="nr-title" name="title" placeholder="Ex.: CV em inglês — tecnologia" maxLength={100} defaultValue={pickValue(state, "title", "")} />
        </Field>
        <Field label="Idioma" htmlFor="nr-lang">
          <Select id="nr-lang" name="language" defaultValue={pickValue(state, "language", "en")}>
            {RESUME_LOCALES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Modelo" htmlFor="nr-template">
          <Select id="nr-template" name="template" defaultValue={pickValue(state, "template", "PROFESSIONAL")}>
            <option value="PROFESSIONAL">Profissional</option>
            <option value="CLASSIC">Clássico (ATS)</option>
            <option value="MODERN">Moderno</option>
          </Select>
        </Field>
        <Field label="Área-alvo" htmlFor="nr-area" className="sm:col-span-2">
          <Input id="nr-area" name="targetArea" placeholder="Opcional. Ex.: Desenvolvimento web" maxLength={100} defaultValue={pickValue(state, "targetArea", "")} />
        </Field>
      </div>
      <Checkbox name="copyMaster" defaultChecked label="Partir da configuração do currículo mestre" help="Copia ordem de seções, itens ocultos e dados de contato exibidos." />
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton size="sm" pendingLabel="Criando…" disabled={!profiles.length}>
          Criar currículo
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function ResumeRowActions({ resumeId, canDelete }: { resumeId: string; canDelete: boolean }) {
  const [state, action] = useActionState(deleteResumeAction, undefined);
  return (
    <div className="flex items-center gap-1">
      <form action={duplicateResumeAction}>
        <input type="hidden" name="resumeId" value={resumeId} />
        <button type="submit" className={buttonClass("ghost", "sm")} title="Duplicar">
          <Copy aria-hidden /> <span className="sr-only sm:not-sr-only">Duplicar</span>
        </button>
      </form>
      {canDelete ? (
        <form action={action}>
          <input type="hidden" name="resumeId" value={resumeId} />
          <ConfirmSubmit icon={<Trash2 aria-hidden />} confirmLabel="Excluir?">
            <span className="sr-only sm:not-sr-only">Excluir</span>
          </ConfirmSubmit>
        </form>
      ) : null}
      {state && !state.ok ? <span className="text-xs text-danger">{state.message}</span> : null}
    </div>
  );
}
