"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { controlClass } from "./field";

const sameText = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Etiquetas: digita e aperta Enter (ou vírgula). Envia tudo num campo oculto, unido por `separator`.
 * O que ainda está sendo digitado também vai, para nada se perder ao salvar direto.
 */
export function TagInput({
  id,
  name,
  defaultValue = [],
  separator = ", ",
  commas = true,
  placeholder,
  suggestions = [],
  invalid,
}: {
  id: string;
  name: string;
  defaultValue?: readonly string[];
  separator?: string;
  /** A vírgula também fecha a etiqueta. Desligue onde ela faz parte do texto ("Santa Luzia, MG"). */
  commas?: boolean;
  placeholder?: string;
  suggestions?: readonly string[];
  invalid?: boolean;
}) {
  const [tags, setTags] = useState<readonly string[]>(defaultValue);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const breaks = commas ? /[,;\n]/ : /[;\n]/;
  const merge = (current: readonly string[], text: string) => {
    const next = [...current];
    for (const part of text.split(breaks)) {
      const tag = part.replace(/\s+/g, " ").trim();
      if (tag && !next.some((t) => sameText(t, tag))) next.push(tag);
    }
    return next;
  };
  const commit = (text: string) => {
    setTags((current) => merge(current, text));
    setDraft("");
  };
  const remaining = suggestions.filter((s) => !tags.some((t) => sameText(t, s)));

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <input type="hidden" name={name} value={merge(tags, draft).join(separator)} />
      <div
        onClick={(e) => e.target === e.currentTarget && inputRef.current?.focus()}
        className={cn(
          controlClass,
          "flex min-h-10 cursor-text flex-wrap items-center gap-1.5 px-1.5 py-1.5",
          "focus-within:border-accent/60 focus-within:ring-[3px] focus-within:ring-accent/15",
        )}
      >
        {tags.map((tag) => (
          <span key={tag} className="inline-flex h-7 max-w-full items-center gap-0.5 rounded-lg bg-white/[0.08] pl-2.5 text-[13px] text-fg">
            <span className="truncate">{tag}</span>
            <button
              type="button"
              aria-label={`Remover ${tag}`}
              onClick={() => {
                setTags(tags.filter((t) => t !== tag));
                inputRef.current?.focus();
              }}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:text-fg"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          value={draft}
          placeholder={tags.length ? "Adicionar…" : placeholder}
          aria-invalid={invalid || undefined}
          aria-describedby={`${id}-msg`}
          onChange={(e) => (breaks.test(e.target.value) ? commit(e.target.value) : setDraft(e.target.value))}
          onBlur={() => draft && commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              // Enter adiciona a etiqueta; nunca envia o formulário a partir daqui.
              e.preventDefault();
              if (draft) commit(draft);
            } else if (e.key === "Backspace" && !draft && tags.length) setTags(tags.slice(0, -1));
          }}
          className="h-7 min-w-28 flex-1 bg-transparent px-1.5 text-base text-fg outline-none placeholder:text-fg-subtle/80 sm:text-sm"
        />
      </div>
      {remaining.length ? (
        <div className="flex flex-wrap gap-1.5" aria-label="Sugestões" role="group">
          {remaining.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => commit(s)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-white/15 px-3 text-[13px] text-fg-muted hover:border-accent/50 hover:text-fg"
            >
              <Plus className="size-3.5" aria-hidden />
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

let nextRow = 0;
const row = (text: string) => ({ id: ++nextRow, text });

/** Letra e respiro iguais no campo e na cópia que dá a altura dele. */
const rowText = "col-start-1 row-start-1 min-w-0 px-2 py-2 text-base leading-relaxed sm:py-1.5 sm:text-sm";

/** Lista de itens (realizações, destaques): Enter cria o próximo. Envia um item por linha. */
export function BulletInput({
  id,
  name,
  defaultValue = [],
  placeholder,
  addLabel = "Adicionar item",
}: {
  id: string;
  name: string;
  defaultValue?: readonly string[];
  placeholder?: string;
  addLabel?: string;
}) {
  const [rows, setRows] = useState(() => (defaultValue.length ? defaultValue : [""]).map(row));
  const [fresh, setFresh] = useState(0);

  const hint = (index: number) => (index === 0 ? (placeholder ?? "") : "Próximo item…");
  const insertAfter = (index: number, texts: string[], keep: string) => {
    const added = texts.map(row);
    setRows((r) => [...r.slice(0, index), { ...r[index]!, text: keep }, ...added, ...r.slice(index + 1)]);
    setFresh(added[added.length - 1]?.id ?? 0);
  };
  const remove = (index: number) => {
    const previous = rows[index - 1] ?? rows[index + 1];
    setRows(rows.length === 1 ? [row("")] : rows.filter((_, i) => i !== index));
    if (previous) document.getElementById(`${id}-${previous.id}`)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    const el = e.currentTarget;
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (el.value.trim()) insertAfter(index, [el.value.slice(el.selectionEnd).trimStart()], el.value.slice(0, el.selectionStart).trimEnd());
    } else if (e.key === "Backspace" && !el.value && rows.length > 1) {
      e.preventDefault();
      remove(index);
    }
  };

  return (
    <div className="flex min-w-0 flex-col">
      <input type="hidden" name={name} value={rows.map((r) => r.text.trim()).filter(Boolean).join("\n")} />
      <ul className={cn(controlClass, "flex flex-col py-1 focus-within:border-accent/60 focus-within:ring-[3px] focus-within:ring-accent/15")}>
        {rows.map((r, i) => (
          <li key={r.id} className="group/row flex items-start gap-1 pl-3 pr-1">
            <span className="mt-[18px] size-1.5 shrink-0 rounded-full bg-accent/70 sm:mt-[15px]" aria-hidden />
            <div className="grid min-w-0 flex-1">
              {/* Cópia invisível do texto: a linha cresce com ela, sem medir nada (num painel fechado, tudo mede zero). */}
              <span className={cn(rowText, "invisible whitespace-pre-wrap break-words")} aria-hidden>
                {`${r.text || hint(i)} `}
              </span>
              <textarea
                id={i === 0 ? id : `${id}-${r.id}`}
                rows={1}
                value={r.text}
                autoFocus={r.id === fresh}
                placeholder={hint(i)}
                aria-label={`Item ${i + 1}`}
                onChange={(e) => {
                  const [first = "", ...rest] = e.target.value.split(/\r?\n/);
                  if (rest.length) insertAfter(i, rest, first);
                  else setRows(rows.map((x) => (x.id === r.id ? { ...x, text: first } : x)));
                }}
                onKeyDown={(e) => onKeyDown(e, i)}
                className={cn(rowText, "w-full resize-none overflow-hidden bg-transparent text-fg outline-none placeholder:text-fg-subtle/80")}
              />
            </div>
            {rows.length > 1 || r.text ? (
              <button
                type="button"
                aria-label={`Remover item ${i + 1}`}
                onClick={() => remove(i)}
                className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.06] hover:text-fg sm:size-8"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          const last = rows[rows.length - 1]!;
          if (last.text.trim()) insertAfter(rows.length - 1, [""], last.text);
          else document.getElementById(rows.length === 1 ? id : `${id}-${last.id}`)?.focus();
        }}
        className="mt-1.5 inline-flex h-8 items-center gap-1.5 self-start rounded-lg px-2 text-[13px] text-fg-muted hover:bg-white/[0.05] hover:text-fg"
      >
        <Plus className="size-3.5" aria-hidden />
        {addLabel}
      </button>
    </div>
  );
}
