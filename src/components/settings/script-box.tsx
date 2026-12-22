"use client";

import { CopyButton } from "@/components/ui/copy-button";

/** Script do Google Apps Script para copiar inteiro. */
export function ScriptBox({ script }: { script: string }) {
  return (
    <div className="flex flex-col gap-2">
      <textarea
        readOnly
        value={script}
        aria-label="Script do Google Apps Script"
        spellCheck={false}
        rows={14}
        className="w-full resize-y rounded-lg border border-line bg-ink-950/60 p-3 font-mono text-[12px] leading-relaxed text-fg"
        onFocus={(e) => e.currentTarget.select()}
      />
      <div className="flex flex-wrap gap-2">
        <CopyButton text={script} label="Copiar script" variant="secondary" />
      </div>
    </div>
  );
}
