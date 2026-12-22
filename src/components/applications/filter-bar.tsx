"use client";

import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Visões de um lado e filtros do outro. Quando os dois não cabem na mesma linha, os filtros descem juntos;
 * no celular, ficam atrás de um botão para o conteúdo aparecer antes.
 */
export function FilterBar({ views, active, children }: { views: ReactNode; active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line pb-3">
      <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
        {views}
        {children ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls="filtros"
            onClick={() => setOpen(!open)}
            className={cn("inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors hover:text-fg sm:hidden", open || active ? "bg-white/[0.06] text-fg" : "text-fg-muted")}
          >
            <SlidersHorizontal className="size-4" aria-hidden /> Filtros
            {active ? <span className="num text-xs text-accent">{active}</span> : null}
          </button>
        ) : null}
      </div>
      {children ? (
        <div id="filtros" className={cn("w-full sm:w-auto", !open && "max-sm:hidden")}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
