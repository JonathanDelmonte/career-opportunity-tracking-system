"use client";

import { useActionState, useRef, useState } from "react";
import { Copy, FileDown, Trash2 } from "lucide-react";
import { deleteResumeAction, duplicateResumeAction } from "@/modules/resumes/actions";
import { exportUrl } from "@/modules/resumes/export-url";
import { ActionMenu, MenuConfirm, MenuItem, MenuLink, useCloseMenu } from "@/components/ui/menu";

interface Props {
  resumeId: string;
  title: string;
  /** O principal não pode ser excluído: é a base dos outros. */
  isMain: boolean;
  /** Inclui "Baixar em Word" (no editor, há um botão próprio). */
  word?: boolean;
  /** Salva o que estiver pendente antes de copiar. */
  before?: () => Promise<boolean>;
}

function Options({ resumeId, title, isMain, word, before }: Props) {
  const close = useCloseMenu();
  const [deleting, setDeleting] = useState(false);
  const [state, remove] = useActionState(deleteResumeAction, undefined);
  const copy = useRef<HTMLFormElement>(null);
  if (deleting)
    return (
      <MenuConfirm
        action={remove}
        title={`Excluir “${title}”?`}
        detail="As versões guardadas dele somem junto. Não dá para desfazer."
        error={state && !state.ok ? state.message : undefined}
        onCancel={close}
      >
        <input type="hidden" name="resumeId" value={resumeId} />
      </MenuConfirm>
    );
  return (
    <>
      {word ? (
        <MenuLink icon={<FileDown aria-hidden />} href={exportUrl(resumeId, "docx")} download onClick={close}>
          Baixar em Word
        </MenuLink>
      ) : null}
      <form ref={copy} action={duplicateResumeAction}>
        <input type="hidden" name="resumeId" value={resumeId} />
        {/* Fora da ação do formulário: esperar outra gravação dentro dela travaria as duas. */}
        <MenuItem icon={<Copy aria-hidden />} onClick={async () => (!before || (await before())) && copy.current?.requestSubmit()}>
          Duplicar
        </MenuItem>
      </form>
      {isMain ? null : (
        <MenuItem icon={<Trash2 aria-hidden />} tone="danger" onClick={() => setDeleting(true)}>
          Excluir
        </MenuItem>
      )}
    </>
  );
}

export function ResumeMenu({ className, ...props }: Props & { className?: string }) {
  return (
    <ActionMenu label={`Mais opções de ${props.title}`} title={props.title} className={className}>
      <Options {...props} />
    </ActionMenu>
  );
}
