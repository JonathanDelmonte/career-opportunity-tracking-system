"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface Choice {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  /** Quantos itens a opção tem, ao lado do nome. */
  count?: number;
}

export const chipClass = (selected: boolean) =>
  cn(
    "inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border px-3.5 py-1.5 text-left text-sm transition-colors sm:min-h-9",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    selected
      ? "border-accent/60 bg-accent/[0.12] font-medium text-fg"
      : "border-line-strong bg-ink-850 text-fg-muted hover:border-white/25 hover:text-fg",
  );

/**
 * Escolha única com todas as opções à vista. O valor vai num campo oculto: o React reinicia os
 * formulários depois de cada envio e desmarcaria botões de rádio nativos controlados.
 * `clearable`: tocar de novo na opção escolhida desfaz a escolha.
 * `value`: o valor fica com quem usa; sem `name`, nada é enviado.
 */
export function ChoiceGroup({
  id,
  name,
  label,
  options,
  defaultValue = "",
  value: controlled,
  onChange,
  variant = "chips",
  stacked = false,
  clearable = false,
  className,
}: {
  id?: string;
  name?: string;
  /** Nome do grupo para leitores de tela. */
  label: string;
  options: readonly Choice[];
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  /** `tiles`: desenho grande em cima, nome embaixo. */
  variant?: "chips" | "cards" | "tiles";
  /** Cartões com o ícone em cima (para lado a lado em telas largas). */
  stacked?: boolean;
  clearable?: boolean;
  className?: string;
}) {
  const [inner, setValue] = useState(defaultValue);
  const value = controlled ?? inner;
  const groupRef = useRef<HTMLDivElement>(null);
  const choose = (next: string) => {
    setValue(next);
    onChange?.(next);
  };

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by || clearable) return;
    e.preventDefault();
    const next = (index + by + options.length) % options.length;
    choose(options[next]!.value);
    groupRef.current?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
  };

  const focusable = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <div
        ref={groupRef}
        id={id}
        role={clearable ? "group" : "radiogroup"}
        aria-label={label}
        className={cn(variant === "chips" ? "flex flex-wrap gap-2" : "grid gap-2", className)}
      >
        {options.map((o, i) => {
          const selected = o.value === value;
          const semantics = clearable
            ? { "aria-pressed": selected }
            : { role: "radio", "aria-checked": selected, tabIndex: i === focusable ? 0 : -1 };
          const common = {
            type: "button" as const,
            onClick: () => choose(clearable && selected ? "" : o.value),
            onKeyDown: (e: KeyboardEvent) => onKeyDown(e, i),
            ...semantics,
          };
          if (variant === "chips")
            return (
              <button key={o.value} {...common} className={chipClass(selected)}>
                {o.icon}
                {o.label}
              </button>
            );
          if (variant === "tiles")
            return (
              <button
                key={o.value}
                {...common}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-2 rounded-xl border p-2 pb-2.5 text-[13px] transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  selected ? "border-accent bg-accent/[0.1] font-medium text-fg" : "border-line-strong bg-ink-850 text-fg-muted hover:border-white/25 hover:text-fg",
                )}
              >
                {o.icon}
                {o.label}
              </button>
            );
          return (
            <button
              key={o.value}
              {...common}
              className={cn(
                "relative flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors",
                stacked && "sm:flex-col sm:p-4",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                selected ? "border-accent/60 bg-accent/[0.08]" : "border-line-strong bg-ink-850 hover:border-white/25",
              )}
            >
              {o.icon ? (
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-[18px]",
                    selected ? "bg-accent/15 text-accent" : "bg-white/[0.05] text-fg-muted",
                  )}
                >
                  {o.icon}
                </span>
              ) : null}
              <span className={cn("min-w-0 flex-1", stacked ? "self-center sm:self-start" : "self-center")}>
                <span className="block text-sm font-medium text-fg">{o.label}</span>
                {o.description ? <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{o.description}</span> : null}
              </span>
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors",
                  stacked && "sm:absolute sm:right-4 sm:top-4 sm:mt-0",
                  selected ? "border-accent bg-accent text-ink-950" : "border-white/20",
                )}
              >
                {selected ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Escolha múltipla em botões. Envia um campo oculto `name` por opção marcada. */
export function MultiChoice({
  id,
  name,
  label,
  options,
  defaultValue = [],
  className,
}: {
  id?: string;
  name: string;
  label: string;
  options: readonly Choice[];
  defaultValue?: readonly string[];
  className?: string;
}) {
  const [values, setValues] = useState<readonly string[]>(defaultValue);
  return (
    <div id={id} role="group" aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {options.map((o) => {
        const selected = values.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={selected}
            onClick={() => setValues((v) => (selected ? v.filter((x) => x !== o.value) : [...v, o.value]))}
            className={chipClass(selected)}
          >
            {selected ? <Check className="size-3.5 text-accent" aria-hidden /> : o.icon}
            {o.label}
            {o.count === undefined ? null : <span className="num text-xs font-normal text-fg-subtle">{o.count.toLocaleString("pt-BR")}</span>}
          </button>
        );
      })}
      {values.map((v) => (
        <input key={v} type="hidden" name={name} value={v} />
      ))}
    </div>
  );
}

/** Liga/desliga. Envia `on` quando ligado, como um checkbox. Com `checked`, o estado fica com quem usa. */
export function Switch({
  name,
  label,
  help,
  defaultChecked = false,
  checked,
  onChange,
  className,
}: {
  name?: string;
  label: ReactNode;
  help?: ReactNode;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  className?: string;
}) {
  const [inner, setOn] = useState(defaultChecked);
  const on = checked ?? inner;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        setOn(!on);
        onChange?.(!on);
      }}
      className={cn(
        "flex min-h-10 w-full items-center gap-3 rounded-[10px] text-left",
        "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors", on ? "bg-accent" : "bg-ink-500")}
      >
        <span
          className={cn(
            "absolute left-[3px] top-[3px] size-4 rounded-full bg-white shadow transition-transform",
            on && "translate-x-4",
          )}
        />
      </span>
      <span className="min-w-0">
        <span className="block text-sm text-fg">{label}</span>
        {help ? <span className="block text-[13px] leading-snug text-fg-subtle">{help}</span> : null}
      </span>
      {on && name ? <input type="hidden" name={name} value="on" /> : null}
    </button>
  );
}
