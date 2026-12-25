"use client";

import { useActionState, useId, useState } from "react";
import Link from "@/components/ui/link";
import { Bookmark, Download, Eye, FileDown, History, RotateCcw, Trash2 } from "lucide-react";
import { deleteVersionAction, restoreVersionAction, snapshotResumeAction } from "@/modules/resumes/actions";
import { exportUrl } from "@/modules/resumes/export-url";
import { Drawer } from "@/components/ui/drawer";
import { Field, Input } from "@/components/ui/field";
import { FormMessage, SubmitButton } from "@/components/ui/form-controls";
import { ActionMenu, MenuConfirm, MenuItem, MenuLink, useCloseMenu } from "@/components/ui/menu";

export interface VersionItem {
  id: string;
  number: number;
  label: string | null;
  origin: "MANUAL_SNAPSHOT" | "EXPORT" | "AI_TAILORED";
  /** Data já formatada no servidor (evita divergência de formatação entre servidor e navegador). */
  when: string;
}

interface RowProps {
  resumeId: string;
  version: VersionItem;
  dirty: boolean;
  onRestored: (message: string) => void;
}

function VersionOptions({ resumeId, version, dirty, onRestored }: RowProps) {
  const close = useCloseMenu();
  const [asking, setAsking] = useState<"restore" | "delete" | null>(null);
  const target = (
    <>
      <input type="hidden" name="resumeId" value={resumeId} />
      <input type="hidden" name="versionId" value={version.id} />
    </>
  );
  if (asking === "delete")
    return (
      <MenuConfirm action={deleteVersionAction} title={`Excluir a versão ${version.number}?`} detail="O currículo atual não muda." onCancel={close}>
        {target}
      </MenuConfirm>
    );
  if (asking === "restore")
    return (
      <MenuConfirm
        action={async (fd) => {
          await restoreVersionAction(fd);
          onRestored(`Currículo de volta à versão ${version.number}.`);
        }}
        title={`Voltar à versão ${version.number}?`}
        detail={`Volta o modelo, a ordem e o que aparece. Os dados continuam os do perfil de hoje.${dirty ? " O que você mudou e não salvou se perde." : ""}`}
        confirmLabel="Voltar"
        tone="accent"
        onCancel={close}
      >
        {target}
      </MenuConfirm>
    );
  return (
    <>
      <MenuLink icon={<Download aria-hidden />} href={exportUrl(resumeId, "pdf", version.id)} download onClick={close}>
        Baixar PDF
      </MenuLink>
      <MenuLink icon={<FileDown aria-hidden />} href={exportUrl(resumeId, "docx", version.id)} download onClick={close}>
        Baixar em Word
      </MenuLink>
      <MenuItem icon={<RotateCcw aria-hidden />} onClick={() => setAsking("restore")}>
        Voltar a esta versão
      </MenuItem>
      <MenuItem icon={<Trash2 aria-hidden />} tone="danger" onClick={() => setAsking("delete")}>
        Excluir
      </MenuItem>
    </>
  );
}

function VersionRow(props: RowProps) {
  const { resumeId, version, dirty } = props;
  const name = version.label ?? (version.origin === "EXPORT" ? "Arquivo baixado" : "Guardada por você");
  return (
    <li className="relative flex items-start gap-3.5 pb-5 last:pb-0">
      {/* Linha do tempo ligando uma versão à seguinte. */}
      <span className="absolute bottom-0 left-[18px] top-10 w-px bg-line-strong [li:last-child>&]:hidden" aria-hidden />
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-fg-muted [&_svg]:size-4" aria-hidden>
        {version.origin === "EXPORT" ? <Download /> : <Bookmark />}
      </span>
      {/* Com mudanças pendentes, abre em outra aba: o editor fica como está. */}
      <Link
        href={`/curriculos/${resumeId}/versoes/${version.id}`}
        target={dirty ? "_blank" : undefined}
        className="group min-w-0 flex-1 rounded-lg"
      >
        <span className="block break-words text-sm font-medium leading-snug text-fg group-hover:text-accent">{name}</span>
        <span className="num mt-0.5 block text-[13px] text-fg-subtle">
          Versão {version.number} · {version.when}
        </span>
        <span className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-accent underline-offset-2 group-hover:underline">
          <Eye className="size-3.5" aria-hidden /> Ver como era
        </span>
      </Link>
      <ActionMenu label={`Mais opções da versão ${version.number}`} title={`Versão ${version.number}`}>
        <VersionOptions {...props} />
      </ActionMenu>
    </li>
  );
}

/** Retratos do currículo em um momento: guardar, rever, baixar de novo ou voltar atrás. */
export function VersionsDrawer({
  resumeId,
  versions,
  dirty,
  saveFirst,
  onRestored,
  onClose,
}: {
  resumeId: string;
  versions: VersionItem[];
  /** Há mudanças não salvas no editor. */
  dirty: boolean;
  saveFirst: () => Promise<boolean>;
  onRestored: (message: string) => void;
  onClose: () => void;
}) {
  const labelId = useId();
  const [state, action] = useActionState(snapshotResumeAction, undefined);
  return (
    <Drawer title="Versões" description="Cada uma guarda o currículo como ele estava naquele dia." icon={<History />} onClose={onClose}>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-6 sm:px-6">
        <form
          action={action}
          onSubmit={(e) => {
            if (!dirty) return;
            // A versão é feita do que está gravado: primeiro salva, depois guarda.
            e.preventDefault();
            const form = e.currentTarget;
            void saveFirst().then((ok) => ok && form.requestSubmit());
          }}
          className="rounded-2xl border border-line-strong bg-ink-850 p-4 sm:p-5"
        >
          <input type="hidden" name="resumeId" value={resumeId} />
          <Field label="Guardar como está agora" htmlFor={labelId} hint="O nome é opcional e só você vê.">
            <div className="flex gap-2 max-sm:flex-col">
              <Input id={labelId} name="label" placeholder="Ex.: Enviado à Escola Horizonte" maxLength={80} autoComplete="off" />
              <SubmitButton variant="accent" pendingLabel="Guardando…" className="shrink-0 sm:h-10">
                <Bookmark aria-hidden /> Guardar
              </SubmitButton>
            </div>
          </Field>
          <FormMessage state={state} className="mt-3" />
        </form>
        {versions.length ? (
          <ol className="mt-7">
            {versions.map((v) => (
              <VersionRow key={v.id} resumeId={resumeId} version={v} dirty={dirty} onRestored={onRestored} />
            ))}
          </ol>
        ) : null}
        <p className="mt-7 text-[13px] leading-relaxed text-fg-subtle">Todo PDF ou Word que você baixa também entra aqui sozinho, do jeito que saiu.</p>
      </div>
    </Drawer>
  );
}
