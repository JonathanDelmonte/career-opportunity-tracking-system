"use client";

import { useState, type ReactNode } from "react";
import { languageName } from "@/lib/languages";
import { cn } from "@/lib/utils";

/** Um idioma por vez, com todos montados: o que está escondido também é enviado no formulário. */
export function TranslationTabs({ langs, initial, children }: { langs: string[]; initial?: string; children: (lang: string) => ReactNode }) {
  const [lang, setLang] = useState(initial ?? langs[0] ?? "en");
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Idioma da tradução">
        {langs.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={lang === l}
            onClick={() => setLang(l)}
            className={cn(
              "h-10 rounded-lg px-3 text-[13px] transition-colors sm:h-8",
              lang === l ? "bg-white/[0.1] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.05] hover:text-fg",
            )}
          >
            {languageName(l)}
          </button>
        ))}
      </div>
      {langs.map((l) => (
        <div key={l} hidden={lang !== l} className="flex flex-col gap-4">
          {children(l)}
        </div>
      ))}
      <p className="mt-4 text-[13px] text-fg-subtle">O que ficar vazio sai no idioma original.</p>
    </>
  );
}
