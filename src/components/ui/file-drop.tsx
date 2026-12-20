"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { UploadCloud, X } from "lucide-react";
import { originalSize, shrinkPhoto } from "@/lib/shrink-photo";
import { cn, formatBytes } from "@/lib/utils";
import { FileTile } from "./file-tile";

/** Limite de tamanho de arquivo, calculado no servidor e repassado aos formulários. */
export interface UploadLimit {
  bytes: number;
  label: string;
}

const extension = (name: string) => name.slice(name.lastIndexOf(".")).toLowerCase();

/**
 * Confere antes de enviar: na Vercel, um envio grande é recusado pela própria plataforma antes de
 * chegar ao servidor, e a pessoa veria só um erro genérico. O conteúdo é verificado no servidor.
 */
function fileProblem(file: File, accept: string, limit: UploadLimit): string | null {
  if (!accept.split(",").includes(extension(file.name))) return "Este tipo de arquivo não é aceito.";
  if (file.size === 0) return "O arquivo está vazio.";
  if (file.size > limit.bytes) return `O arquivo tem ${formatBytes(file.size)}; o limite é ${limit.label}.`;
  return null;
}

export interface PickedFile {
  file: File | null;
  /** Por que o arquivo escolhido não serve. */
  problem: string | null;
}

/** O arquivo que a pessoa soltou ou escolheu, já conferido. Nulo se ela desistiu. */
export async function pickFile(files: FileList | null, accept: string, limit: UploadLimit): Promise<PickedFile | null> {
  if (!files?.length) return null;
  if (files.length > 1) return { file: null, problem: "Envie um arquivo por vez." };
  const file = await shrinkPhoto(files[0]!, limit.bytes);
  const problem = fileProblem(file, accept, limit);
  return { file: problem ? null : file, problem };
}

/**
 * Área para soltar ou escolher um arquivo. O arquivo fica com quem usa (`onFile`), e não no campo
 * nativo: o React reinicia os formulários depois de cada envio e a escolha se perderia.
 */
export function FileDrop({
  id,
  title,
  touchTitle = "Toque para escolher o arquivo",
  hint,
  accept,
  limit,
  file,
  onFile,
  error,
  icon,
  className,
}: {
  id: string;
  title: string;
  /** No celular não há o que arrastar. */
  touchTitle?: string;
  hint: ReactNode;
  /** Extensões aceitas, separadas por vírgula e em minúsculas: ".pdf,.docx". */
  accept: string;
  limit: UploadLimit;
  file?: File | null;
  onFile: (file: File | null) => void;
  /** Problema apontado por quem usa (o servidor, por exemplo). */
  error?: string | null;
  icon?: ReactNode;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  // Entrar num filho da área dispara "leave" no pai: conta as entradas para o destaque não piscar.
  const depth = useRef(0);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const take = async (files: FileList | null) => {
    const picked = await pickFile(files, accept, limit);
    if (!picked) return;
    setProblem(picked.problem);
    onFile(picked.file);
  };
  const hover = (e: DragEvent, by: 1 | -1) => {
    e.preventDefault();
    depth.current += by;
    setOver(depth.current > 0);
  };

  const message = problem ?? error;
  return (
    <div className={className}>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        aria-describedby={`${id}-msg`}
        aria-invalid={message ? true : undefined}
        className="peer sr-only"
        onChange={async (e) => {
          const field = e.target;
          await take(field.files);
          // Escolher de novo o mesmo arquivo (já corrigido, por exemplo) também precisa avisar.
          field.value = "";
        }}
      />
      {file ? (
        <div className="flex items-center gap-3.5 rounded-xl border border-line-strong bg-ink-850 p-3">
          <FileTile name={file.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-fg" title={file.name}>
              {file.name}
            </p>
            <p className="num text-[13px] text-fg-subtle">
              {formatBytes(file.size)}
              {originalSize(file) ? ` · foto reduzida para caber (tinha ${formatBytes(originalSize(file)!)})` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onFile(null);
              inputRef.current?.focus();
            }}
            aria-label="Tirar este arquivo"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-white/[0.06] hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragEnter={(e) => hover(e, 1)}
          onDragLeave={(e) => hover(e, -1)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            depth.current = 0;
            setOver(false);
            void take(e.dataTransfer.files);
          }}
          className={cn(
            "group flex cursor-pointer flex-col items-center rounded-2xl border border-dashed px-6 py-10 text-center transition-colors",
            over ? "border-accent bg-accent/[0.07]" : "border-white/[0.18] hover:border-accent/50 hover:bg-white/[0.02]",
            message && !over && "border-danger/50",
          )}
        >
          <span
            className={cn(
              "mb-4 flex size-14 items-center justify-center rounded-2xl bg-accent/10 text-accent transition-transform [&_svg]:size-6",
              over ? "-translate-y-1" : "group-hover:-translate-y-0.5",
            )}
            aria-hidden
          >
            {icon ?? <UploadCloud />}
          </span>
          <span className="text-[15px] font-medium text-fg pointer-coarse:hidden">{over ? "Pode soltar" : title}</span>
          <span className="mt-1 text-sm text-accent underline-offset-2 group-hover:underline pointer-coarse:hidden">Escolher no aparelho</span>
          <span className="hidden text-[15px] font-medium text-fg pointer-coarse:inline">{touchTitle}</span>
          <span className="mt-3 text-[13px] text-fg-subtle pointer-coarse:mt-1.5">{hint}</span>
        </label>
      )}
      <p id={`${id}-msg`} role={message ? "alert" : undefined} className="mt-2 text-[13px] text-danger empty:hidden">
        {message}
      </p>
    </div>
  );
}
