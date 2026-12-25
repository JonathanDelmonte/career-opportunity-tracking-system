"use client";

import { useActionState, useEffect, useId, useState } from "react";
import Link from "@/components/ui/link";
import { Award, File, FileUser, FolderPlus, GraduationCap, IdCard, Images, Loader2, MailOpen, PencilLine, ShieldAlert, Sparkles } from "lucide-react";
import type { DocumentKind } from "@/generated/prisma/client";
import { updateDocumentAction, uploadDocumentAction } from "@/modules/documents/actions";
import { DOCUMENT_KIND_LABELS, DOCUMENT_NAME_MAX, DOCUMENT_NOTES_MAX, guessKind, kindsFor, looksLikeResume, withoutExtension } from "@/modules/documents/kinds";
import { buttonClass } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice";
import { Drawer, DrawerCancel } from "@/components/ui/drawer";
import { Field, Input, Textarea } from "@/components/ui/field";
import { FileDrop, type PickedFile, type UploadLimit } from "@/components/ui/file-drop";
import { FormMessage, errorsFor } from "@/components/ui/form-controls";
import { Notice } from "@/components/ui/layout";
import { useFocusError } from "@/components/ui/use-focus-error";
import { personChoice, type Person } from "@/components/profiles/profile-avatar";

export const DOCUMENT_ACCEPT = ".pdf,.docx,.png,.jpg,.jpeg";

const ICONS: Record<DocumentKind, typeof File> = {
  RESUME_IMPORT: FileUser,
  CERTIFICATE: Award,
  TRANSCRIPT: GraduationCap,
  ID_DOCUMENT: IdCard,
  COVER_LETTER: MailOpen,
  PORTFOLIO: Images,
  OTHER: File,
};

export interface DocumentItem {
  id: string;
  name: string;
  kind: DocumentKind;
  notes: string | null;
  size: string;
  /** Dia em que foi guardado, já formatado no servidor. */
  when: string;
}

/** Guarda um arquivo novo (com `picked`) ou muda os dados de um já guardado (com `doc`). */
export function DocumentDrawer({
  doc,
  picked,
  onPick,
  people,
  personId,
  limit,
  onDone,
  onClose,
}: {
  doc?: DocumentItem;
  picked?: PickedFile;
  onPick: (picked: PickedFile) => void;
  people: Person[];
  personId: string;
  limit: UploadLimit;
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const file = picked?.file ?? null;
  const [state, action, pending] = useActionState(doc ? updateDocumentAction : uploadDocumentAction, undefined);
  const formRef = useFocusError(state);
  const [person, setPerson] = useState(personId);
  // O que o servidor disse vale para o arquivo enviado, e não para o que veio depois.
  const [sent, setSent] = useState<File | null>(null);

  useEffect(() => {
    if (state?.ok) onDone(state.message!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);

  // Só o que a pessoa escreveu ou escolheu fica guardado. O resto vem do arquivo, e muda se ela trocar de arquivo.
  const fileName = doc?.name ?? file?.name ?? "";
  const kinds = kindsFor(fileName);
  const [typedName, setTypedName] = useState<string | null>(null);
  const [chosenKind, setChosenKind] = useState<string | null>(doc?.kind ?? null);
  const name = typedName ?? withoutExtension(fileName);
  const kind = kinds.find((k) => k === chosenKind) ?? guessKind(fileName) ?? "";
  const word = /\.docx$/i.test(fileName);

  return (
    <Drawer
      title={doc ? "Editar documento" : "Novo documento"}
      description={doc ? doc.name : "Fica guardado com criptografia, só na sua conta."}
      icon={doc ? <PencilLine /> : <FolderPlus />}
      onClose={onClose}
    >
      <form
        id={`${uid}-form`}
        ref={formRef}
        action={(fd) => {
          if (file) fd.set("file", file);
          setSent(file);
          action(fd);
        }}
        className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6"
        noValidate
      >
        <div className="flex flex-col gap-7">
          {doc ? (
            <input type="hidden" name="documentId" value={doc.id} />
          ) : (
            <FileDrop
              id={`${uid}-file`}
              title="Arraste o arquivo para cá"
              hint={`PDF, Word, PNG ou JPG, até ${limit.label}`}
              accept={DOCUMENT_ACCEPT}
              limit={limit}
              file={file}
              onFile={(next) => onPick({ file: next, problem: null })}
              error={file ? (file === sent ? errorsFor(state, "file")?.[0] : null) : picked?.problem}
            />
          )}
          {doc || file ? (
            <>
              {file && looksLikeResume(file.name) ? (
                <Notice tone="accent" icon={<Sparkles />} title="Parece um currículo">
                  Em{" "}
                  <Link href="/curriculos/importar" className="text-accent underline-offset-2 hover:underline">
                    Importar currículo
                  </Link>
                  , as informações dele vão direto para o perfil.
                </Notice>
              ) : null}
              <Field label="Nome" htmlFor={`${uid}-name`}>
                <Input id={`${uid}-name`} name="name" value={name} onChange={(e) => setTypedName(e.target.value)} placeholder="Ex.: Certificado de React" maxLength={DOCUMENT_NAME_MAX} autoComplete="off" />
              </Field>
              {doc?.kind === "RESUME_IMPORT" ? (
                <input type="hidden" name="kind" value={doc.kind} />
              ) : (
                <Field
                  label="O que é"
                  htmlFor={`${uid}-kind`}
                  group
                  error={errorsFor(state, "kind")}
                  hint={word ? "Certificados e documentos pessoais precisam ser PDF ou imagem." : undefined}
                >
                  <ChoiceGroup
                    id={`${uid}-kind`}
                    name="kind"
                    label="O que é"
                    options={kinds.map((k) => {
                      const Icon = ICONS[k];
                      return { value: k, label: DOCUMENT_KIND_LABELS[k], icon: <Icon className="size-4 text-fg-subtle" aria-hidden /> };
                    })}
                    value={kind}
                    onChange={setChosenKind}
                  />
                </Field>
              )}
              {kind === "ID_DOCUMENT" ? (
                <Notice tone="warning" icon={<ShieldAlert />} className="-mt-3">
                  RG, CPF e passaporte são dados sensíveis: guarde só se for mesmo precisar. O Farol nunca envia este arquivo a ninguém.
                </Notice>
              ) : null}
              {doc ? null : people.length > 1 ? (
                <Field label="De quem" htmlFor={`${uid}-person`} group>
                  <ChoiceGroup
                    id={`${uid}-person`}
                    name="profileId"
                    label="De quem"
                    options={people.map(personChoice)}
                    value={person}
                    onChange={setPerson}
                  />
                </Field>
              ) : (
                <input type="hidden" name="profileId" value={person} />
              )}
              <Field label="Observação" htmlFor={`${uid}-notes`} hint="Opcional. Só você vê.">
                <Textarea id={`${uid}-notes`} name="notes" rows={2} defaultValue={doc?.notes ?? ""} maxLength={DOCUMENT_NOTES_MAX} placeholder="Ex.: emitido em 2024, carga de 40 horas" />
              </Field>
            </>
          ) : null}
        </div>
      </form>
      <footer className="shrink-0 border-t border-line px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5 sm:px-6">
        {state && !state.ok && file === sent ? <FormMessage state={state} className="mb-3" /> : null}
        <div className="flex justify-end gap-2">
          <DrawerCancel />
          <button type="submit" form={`${uid}-form`} disabled={pending || !(doc || file)} className={buttonClass("accent", "md", "max-sm:flex-1")}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
            {doc ? (pending ? "Salvando…" : "Salvar") : pending ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </footer>
    </Drawer>
  );
}
