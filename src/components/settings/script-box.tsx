"use client";

import { CopyButton } from "@/components/ui/copy-button";

/** Script do Google Apps Script, ou outro arquivo do projeto dele, para copiar inteiro. */
export function ScriptBox({ script, file, rows = 14 }: { script: string; /** Nome do arquivo, quando são mais de um. */ file?: string; rows?: number }) {
  return (
    <div className="flex flex-col gap-2">
      <textarea
        readOnly
        value={script}
        aria-label={file ?? "Script do Google Apps Script"}
        spellCheck={false}
        rows={rows}
        className="w-full resize-y rounded-lg border border-line bg-ink-950/60 p-3 font-mono text-[12px] leading-relaxed text-fg"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={script} label={file ? `Copiar ${file}` : "Copiar script"} variant="secondary" />
      </div>
    </div>
  );
}
