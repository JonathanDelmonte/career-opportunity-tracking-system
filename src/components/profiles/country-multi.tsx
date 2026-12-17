"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { countryOptions, REGION_PRESETS, countryName } from "@/lib/countries";
import { Select } from "@/components/ui/field";

/** Seleção de vários países, com atalhos de região (ex.: União Europeia inteira de uma vez). */
export function CountryMultiSelect({
  name,
  defaultValue = [],
  presets = ["EU", "EU_FREE_MOVEMENT", "MERCOSUR"],
  max = 60,
}: {
  name: string;
  defaultValue?: string[];
  presets?: string[];
  max?: number;
}) {
  const [selected, setSelected] = useState<string[]>(defaultValue);
  const options = useMemo(() => countryOptions(), []);
  const add = (codes: readonly string[]) => setSelected((s) => [...new Set([...s, ...codes])].slice(0, max));
  const remove = (code: string) => setSelected((s) => s.filter((c) => c !== code));

  return (
    <div className="flex flex-col gap-2">
      {selected.map((c) => (
        <input key={c} type="hidden" name={name} value={c} />
      ))}
      <div className="flex flex-wrap gap-2">
        <Select
          aria-label="Adicionar país"
          value=""
          onChange={(e) => {
            if (e.target.value) add([e.target.value]);
          }}
          className="max-w-xs"
        >
          <option value="">Adicionar país…</option>
          {options
            .filter((o) => !selected.includes(o.value))
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
        </Select>
        {presets.map((p) => {
          const preset = REGION_PRESETS[p];
          if (!preset) return null;
          return (
            <button
              key={p}
              type="button"
              onClick={() => add(preset.countries)}
              className="h-9 rounded-lg border border-line-strong px-3 text-xs text-fg-muted hover:border-white/25 hover:text-fg"
            >
              + {preset.label}
            </button>
          );
        })}
        {selected.length ? (
          <button type="button" onClick={() => setSelected([])} className="h-9 px-2 text-xs text-fg-subtle hover:text-fg">
            Limpar
          </button>
        ) : null}
      </div>
      {selected.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label="Países selecionados">
          {selected.map((c) => (
            <li key={c}>
              <span className="inline-flex h-7 items-center gap-1 rounded-md border border-line-strong bg-ink-850 pl-2 pr-1 text-xs text-fg-muted">
                {countryName(c)}
                <button type="button" onClick={() => remove(c)} aria-label={`Remover ${countryName(c)}`} className="inline-flex size-5 items-center justify-center rounded hover:bg-white/[0.06] hover:text-fg">
                  <X className="size-3" aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-fg-subtle">Nenhum país selecionado.</p>
      )}
    </div>
  );
}
