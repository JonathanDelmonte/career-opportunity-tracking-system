"use client";

import { useState } from "react";
import { PencilLine, Trash2 } from "lucide-react";
import { deleteDocumentAction } from "@/modules/documents/actions";
import { DOCUMENT_KIND_LABELS, withoutExtension } from "@/modules/documents/kinds";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { FileTile } from "@/components/ui/file-tile";
import { ActionMenu, MenuConfirm, MenuItem, useCloseMenu } from "@/components/ui/menu";
import type { DocumentItem } from "./document-drawer";

interface Props {
  doc: DocumentItem;
  onEdit: () => void;
  onDeleted: () => void;
}

function Options({ doc, onEdit, onDeleted }: Props) {
  const close = useCloseMenu();
  const [deleting, setDeleting] = useState(false);
  if (deleting)
    return (
      <MenuConfirm
        action={async (fd) => {
          await deleteDocumentAction(fd);
          onDeleted();
        }}
        title={`Excluir “${withoutExtension(doc.name)}”?`}
        detail="O arquivo é apagado de vez. Não dá para desfazer."
        onCancel={close}
      >
        <input type="hidden" name="documentId" value={doc.id} />
      </MenuConfirm>
    );
  return (
    <>
      <MenuItem
        icon={<PencilLine aria-hidden />}
        onClick={() => {
          close();
          onEdit();
        }}
      >
        Editar
      </MenuItem>
      <MenuItem icon={<Trash2 aria-hidden />} tone="danger" onClick={() => setDeleting(true)}>
        Excluir
      </MenuItem>
    </>
  );
}

export function DocumentCard(props: Props) {
  const { doc } = props;
  const name = withoutExtension(doc.name);
  return (
    <li className="surface flex items-start gap-3.5 p-4">
      <FileTile name={doc.name} />
      <div className="min-w-0 flex-1">
        <h3 className="line-clamp-2 break-words text-[15px] font-medium leading-snug text-fg [overflow-wrap:anywhere]" title={name}>
          {name}
        </h3>
        <p className="mt-0.5 text-[13px] leading-snug text-fg-muted">{DOCUMENT_KIND_LABELS[doc.kind]}</p>
        <p className="num mt-0.5 text-[13px] leading-snug text-fg-subtle">
          {doc.when} · {doc.size}
        </p>
        {doc.notes ? (
          <p className="mt-2 line-clamp-2 break-words text-[13px] leading-snug text-fg-subtle" title={doc.notes}>
            {doc.notes}
          </p>
        ) : null}
      </div>
      <div className="-mr-1.5 flex shrink-0 items-center gap-1">
        <DownloadLink href={`/api/v1/documents/${doc.id}`} aria-label={`Baixar ${name}`} title="Baixar" className={buttonClass("secondary", "icon", "max-sm:size-10 sm:size-9")} />
        <ActionMenu label={`Mais opções de ${name}`} title={name}>
          <Options {...props} />
        </ActionMenu>
      </div>
    </li>
  );
}
