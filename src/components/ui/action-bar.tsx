import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = { idle: "border-line-strong", accent: "border-accent/40", warning: "border-warning/50", danger: "border-danger/40" } as const;

/** Barra de ações sempre à vista no pé da página, por mais longa que ela seja. */
export function ActionBar({ tone = "idle", className, children }: { tone?: keyof typeof TONES; className?: string; children: ReactNode }) {
  return (
    <div className={cn("sticky bottom-3 z-20", className)}>
      <div
        className={cn(
          "flex min-h-14 flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border bg-ink-800/95 py-2.5 pl-4 pr-2.5 shadow-xl shadow-black/40 backdrop-blur transition-colors",
          TONES[tone],
        )}
      >
        {children}
      </div>
    </div>
  );
}
