"use client";

import { useActionState, useState } from "react";
import { Trash2, Upload } from "lucide-react";
import { deleteDocumentAction, uploadDocumentAction } from "@/modules/documents/actions";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { ConfirmSubmit, FormMessage, SubmitButton, errorsFor } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { useFileSizeLimit, type UploadLimit } from "@/components/ui/file-limit";

export function UploadDocumentForm({
  profiles,
  defaultProfileId,
  kinds,
  limit,
}: {
  profiles: { id: string; label: string }[];
  defaultProfileId: string;
  kinds: { value: string; label: string; formats: string }[];
  limit: UploadLimit;
}) {
  const [state, action] = useActionState(uploadDocumentAction, undefined);
  const size = useFileSizeLimit(limit);
  const [kind, setKind] = useState("CERTIFICATE");
  const current = kinds.find((k) => k.value === kind);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Perfil" htmlFor="doc-profile">
        <Select id="doc-profile" name="profileId" defaultValue={defaultProfileId}>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Tipo" htmlFor="doc-kind" error={errorsFor(state, "kind")} hint={current ? `Formatos aceitos: ${current.formats}.` : undefined}>
        <Select id="doc-kind" name="kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
          {kinds.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>
      {kind === "ID_DOCUMENT" ? (
        <Notice tone="warning">
          Documentos de identificação são dados sensíveis. Guarde aqui apenas se for realmente necessário — o Farol nunca os anexa a candidaturas
          automaticamente.
        </Notice>
      ) : null}
      <Field
        label="Arquivo"
        htmlFor="doc-file"
        error={size.error ? [size.error] : errorsFor(state, "file")}
        hint={`Até ${limit.label}. O tipo é verificado pelo conteúdo do arquivo.`}
      >
        <Input
          id="doc-file"
          name="file"
          type="file"
          required
          onChange={size.onChange}
          accept=".pdf,.docx,.png,.jpg,.jpeg"
          className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-white/[0.08] file:px-2.5 file:py-1 file:text-[13px] file:text-fg"
        />
      </Field>
      <Field label="Observações" htmlFor="doc-notes" hint="Opcional. Ex.: certificado emitido pela escola em 2024.">
        <Textarea id="doc-notes" name="notes" rows={2} maxLength={500} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingLabel="Enviando…" disabled={Boolean(size.error)}>
          <Upload aria-hidden /> Guardar documento
        </SubmitButton>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function DeleteDocumentButton({ documentId }: { documentId: string }) {
  return (
    <form action={deleteDocumentAction}>
      <input type="hidden" name="documentId" value={documentId} />
      <ConfirmSubmit icon={<Trash2 aria-hidden />} confirmLabel="Excluir?">
        <span className="sr-only">Excluir documento</span>
      </ConfirmSubmit>
    </form>
  );
}
