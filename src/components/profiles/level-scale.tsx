"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { LANGUAGE_LEVEL_HELP, LANGUAGE_LEVEL_LABELS } from "@/modules/profiles/labels";
import { cn } from "@/lib/utils";

type Level = keyof typeof LANGUAGE_LEVEL_LABELS;
const LEVELS = Object.keys(LANGUAGE_LEVEL_LABELS) as Level[];

const shortName = (level: Level) => (level === "NATIVE" ? "Nativo" : level);
const longName = (level: Level) => LANGUAGE_LEVEL_LABELS[level].replace(/^[A-C][12] — /, "");

/** Régua A1 → Nativo para ler o nível de relance. */
export function LevelBar({ level, className }: { level: string; className?: string }) {
  const at = LEVELS.indexOf(level as Level);
  return (
    <span className={cn("flex gap-1", className)} aria-hidden>
      {LEVELS.slice(0, 6).map((l, i) => (
        <span key={l} className={cn("h-1.5 flex-1 rounded-full", i <= at ? "bg-accent" : "bg-white/[0.08]")} />
      ))}
    </span>
  );
}

export function levelText(level: string): { code: string | null; name: string } {
  const known = LEVELS.includes(level as Level) ? (level as Level) : null;
  return { code: known && known !== "NATIVE" ? known : null, name: known ? longName(known) : level };
}

/** Escolha do nível na própria régua, com a explicação do que cada um significa. */
export function LevelScale({ id, name, defaultValue = "" }: { id: string; name: string; defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  const ref = useRef<HTMLDivElement>(null);
  const at = LEVELS.indexOf(value as Level);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(LEVELS.length - 1, index + by));
    setValue(LEVELS[next]!);
    ref.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };

  return (
    <div className="flex flex-col gap-2.5">
      <input type="hidden" name={name} value={value} />
      <div ref={ref} id={id} role="radiogroup" aria-label="Nível" className="grid grid-cols-[repeat(6,minmax(0,1fr))_minmax(4.5rem,1.4fr)] gap-1">
        {LEVELS.map((level, i) => (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={value === level}
            aria-label={LANGUAGE_LEVEL_LABELS[level]}
            tabIndex={i === Math.max(0, at) ? 0 : -1}
            onClick={() => setValue(level)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "h-11 border text-sm transition-colors first:rounded-l-[10px] last:rounded-r-[10px] sm:h-10",
              "focus-visible:relative focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              value === level
                ? "border-accent bg-accent font-semibold text-ink-950"
                : i < at
                  ? "border-accent/30 bg-accent/[0.14] text-fg"
                  : "border-line-strong bg-ink-850 text-fg-muted hover:border-white/25 hover:text-fg",
            )}
          >
            {shortName(level)}
          </button>
        ))}
      </div>
      <p className="min-h-5 text-[13px] leading-snug text-fg-subtle" aria-live="polite">
        {at >= 0 ? (
          <>
            <span className="font-medium text-fg">{longName(LEVELS[at]!)}:</span> {LANGUAGE_LEVEL_HELP[LEVELS[at]!]}
          </>
        ) : (
          "Toque em um nível para ver o que ele significa."
        )}
      </p>
    </div>
  );
}
