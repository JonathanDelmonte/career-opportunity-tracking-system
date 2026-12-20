"use client";

import { useRef, useState } from "react";
import { FileUp, Plus, ShieldCheck } from "lucide-react";
import { pluralize } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropOverlay } from "@/components/ui/drop-overlay";
import { FileDrop, pickFile, type PickedFile, type UploadLimit } from "@/components/ui/file-drop";
import { PageHeader } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";
import { useFileDrag } from "@/components/ui/use-file-drag";
import { useToast } from "@/components/ui/toast";
import { ProfileAvatar, type Person } from "@/components/profiles/profile-avatar";
import { DocumentCard } from "./document-card";
import { DOCUMENT_ACCEPT, DocumentDrawer, type DocumentItem } from "./document-drawer";

type Open = { personId: string; doc?: DocumentItem; picked?: PickedFile };

/** Documentos de cada pessoa. Escolher ou soltar um arquivo abre o painel que pergunta o que ele é. */
export function DocumentsView({
  people,
  limit,
  storage,
}: {
  /** A pessoa escolhida no menu vem primeiro. */
  people: (Person & { docs: DocumentItem[] })[];
  limit: UploadLimit;
  storage: { percent: number; text: string };
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [owner, setOwner] = useState(people[0]!.id);
  const [open, setOpen] = useState<Open | null>(null);
  const empty = people.every((p) => p.docs.length === 0);

  const add = async (files: FileList | null, personId: string) => {
    const picked = await pickFile(files, DOCUMENT_ACCEPT, limit);
    if (picked) setOpen({ personId, picked });
  };
  const choose = (personId: string) => {
    setOwner(personId);
    input.current?.click();
  };
  const dragging = useFileDrag((files) => {
    // Com a edição de outro documento aberta, um arquivo solto não pode tomar o lugar dela.
    if (!open?.doc) void add(files, open?.personId ?? people[0]!.id);
  });
  const finish = (message: string) => {
    setOpen(null);
    toast.show(message);
  };

  return (
    <>
      <PageHeader
        title="Documentos"
        description="Certificados, histórico escolar e outros arquivos, sempre à mão para uma candidatura."
        actions={
          empty ? null : (
            <Button variant="accent" onClick={() => choose(people[0]!.id)}>
              <Plus aria-hidden /> Adicionar documento
            </Button>
          )
        }
      />
      <input
        ref={input}
        type="file"
        accept={DOCUMENT_ACCEPT}
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={async (e) => {
          const field = e.target;
          await add(field.files, owner);
          field.value = "";
        }}
      />

      {empty ? (
        <FileDrop
          id="doc-first"
          title="Arraste seu primeiro documento para cá"
          touchTitle="Toque para escolher seu primeiro documento"
          hint={`PDF, Word, PNG ou JPG, até ${limit.label}`}
          accept={DOCUMENT_ACCEPT}
          limit={limit}
          onFile={(file) => file && setOpen({ personId: people[0]!.id, picked: { file, problem: null } })}
        />
      ) : (
        <div className="flex flex-col gap-10">
          {people.map((p) => (
            <section key={p.id} aria-labelledby={`docs-${p.id}`}>
              <div className={people.length > 1 ? "mb-4 flex items-center gap-3" : "sr-only"}>
                <ProfileAvatar name={p.name} accent={p.accent} />
                <h2 id={`docs-${p.id}`} className="min-w-0 break-words text-base font-semibold tracking-tight text-fg">
                  {p.name}
                </h2>
                <span className="num shrink-0 text-[13px] text-fg-subtle">{p.docs.length ? pluralize(p.docs.length, "documento", "documentos") : "Nenhum documento"}</span>
              </div>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,350px),1fr))] gap-3">
                {p.docs.map((doc) => (
                  <DocumentCard key={doc.id} doc={doc} onEdit={() => setOpen({ personId: p.id, doc })} onDeleted={() => toast.show("Documento excluído.")} />
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => choose(p.id)}
                    className="group flex h-full min-h-[92px] w-full items-center gap-3.5 rounded-2xl border border-dashed border-white/[0.16] p-4 text-left transition-colors hover:border-accent/50 hover:bg-white/[0.02]"
                  >
                    <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-fg-muted transition-colors group-hover:bg-accent/10 group-hover:text-accent" aria-hidden>
                      <FileUp className="size-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-medium text-fg">Adicionar documento</span>
                      <span className="block text-[13px] text-fg-subtle">
                        <span className="pointer-coarse:hidden">Escolha ou arraste para esta página</span>
                        <span className="hidden pointer-coarse:inline">PDF, Word ou foto</span>
                      </span>
                    </span>
                  </button>
                </li>
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13px] text-fg-subtle">
        <p className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-success" aria-hidden /> Guardados com criptografia, só na sua conta
        </p>
        {empty ? null : (
          <p className="num flex items-center gap-3">
            {storage.text}
            <Meter value={storage.percent} label="Espaço usado" tone={storage.percent > 85 ? "warning" : "accent"} className="!w-28" />
          </p>
        )}
      </div>

      {open ? (
        <DocumentDrawer
          key={open.doc?.id ?? "novo"}
          doc={open.doc}
          picked={open.picked}
          onPick={(picked) => setOpen({ ...open, picked })}
          people={people}
          personId={open.personId}
          limit={limit}
          onDone={finish}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {dragging && !open ? <DropOverlay text="Solte para adicionar" /> : null}
      {toast.view}
    </>
  );
}
