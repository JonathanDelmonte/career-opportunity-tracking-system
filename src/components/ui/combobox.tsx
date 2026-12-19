"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn, normalizeText } from "@/lib/utils";
import { buttonClass } from "./button";
import { controlClass } from "./field";
import { PickerPanel } from "./picker-panel";

export interface PickOption {
  value: string;
  label: string;
  /** Complemento à direita (sigla, país da nacionalidade…). Também entra na busca. */
  hint?: string;
}

export interface OptionListProps {
  options: readonly PickOption[];
  /** Ícone de cada opção (ex.: bandeira). */
  icon?: (value: string) => ReactNode;
  /** Busca própria: devolve os valores correspondentes, do mais para o menos provável. */
  search?: (query: string) => string[];
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Valores mostrados no topo enquanto não há busca. */
  suggested?: readonly string[];
  suggestedLabel?: string;
  allLabel?: string;
  emptyText?: string;
}

type Row = { key: string; option: PickOption; heading?: string };

function defaultSearch(options: readonly PickOption[], query: string): string[] {
  const q = normalizeText(query);
  const rank = (o: PickOption) => {
    const label = normalizeText(o.label);
    if (label.startsWith(q)) return 0;
    if (label.includes(` ${q}`)) return 1;
    if (label.includes(q) || (o.hint && normalizeText(o.hint).startsWith(q))) return 2;
    return null;
  };
  return options
    .map((o, i) => ({ value: o.value, i, r: rank(o) }))
    .filter((x): x is { value: string; i: number; r: number } => x.r !== null)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.value);
}

/**
 * Lista de opções com busca. Nada é escolhido sozinho: digitar só filtra e as setas só destacam;
 * a escolha acontece com clique, toque ou Enter.
 */
export function OptionList({
  options,
  icon,
  search,
  searchable = true,
  searchPlaceholder = "Buscar…",
  suggested,
  suggestedLabel = "Mais comuns",
  allLabel = "Todas as opções",
  emptyText = "Nada encontrado. Confira a escrita ou tente outro nome.",
  selected,
  initialQuery = "",
  autoFocusSearch,
  label,
  listId,
  onPick,
  onClose,
}: OptionListProps & {
  selected: readonly string[];
  initialQuery?: string;
  autoFocusSearch: boolean;
  label: string;
  /** Para o campo que abriu a lista poder apontar para ela (aria-controls). */
  listId?: string;
  onPick: (value: string) => void;
  /** `tab`: a pessoa saiu com Tab; o foco deve seguir para o próximo campo. */
  onClose: (reason: "escape" | "tab") => void;
}) {
  const uid = useId();
  const listboxId = listId ?? `${uid}-list`;
  const [query, setQuery] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const rows = useMemo<Row[]>(() => {
    const byValue = new Map(options.map((o) => [o.value, o]));
    const pick = (values: readonly string[]) => values.map((v) => byValue.get(v)).filter((o): o is PickOption => Boolean(o));
    if (query.trim()) {
      const found = search ? search(query) : defaultSearch(options, query);
      return pick(found).map((option) => ({ key: `r-${option.value}`, option }));
    }
    const top = pick(suggested ?? []);
    return [
      ...top.map((option, i) => ({ key: `s-${option.value}`, option, heading: i === 0 ? suggestedLabel : undefined })),
      ...options.map((option, i) => ({ key: `a-${option.value}`, option, heading: i === 0 && top.length ? allLabel : undefined })),
    ];
  }, [allLabel, options, query, search, suggested, suggestedLabel]);

  const [active, setActive] = useState<number>(() =>
    initialQuery.trim() ? 0 : rows.findIndex((r) => selected.includes(r.option.value)),
  );
  const rowId = (i: number) => `${uid}-o${i}`;
  const scrollTo = (i: number, block: ScrollLogicalPosition = "nearest") =>
    document.getElementById(rowId(i))?.scrollIntoView({ block });

  useEffect(() => {
    if (searchable && autoFocusSearch) {
      const input = inputRef.current;
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(input.value.length, input.value.length);
    } else if (!searchable) listRef.current?.focus({ preventScroll: true });
    if (active > 0) scrollTo(active, "center");
    // Só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = (to: number) => {
    if (!rows.length) return;
    const next = (to + rows.length) % rows.length;
    setActive(next);
    scrollTo(next);
  };

  const typed = useRef({ text: "", at: 0 });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(active + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(active < 0 ? rows.length - 1 : active - 1);
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      // Enter nunca envia o formulário a partir daqui.
      e.preventDefault();
      const row = rows[active];
      if (row) onPick(row.option.value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose("escape");
    } else if (e.key === "Tab") {
      onClose("tab");
    } else if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Lista curta sem busca: digitar destaca a opção que começa com aquelas letras.
      const now = e.timeStamp;
      typed.current = { text: now - typed.current.at > 700 ? e.key : typed.current.text + e.key, at: now };
      const q = normalizeText(typed.current.text);
      const hit = rows.findIndex((r) => normalizeText(r.option.label).startsWith(q));
      if (hit >= 0) move(hit);
    }
  };

  return (
    <>
      {searchable ? (
        <div className="relative shrink-0 border-b border-line px-1.5 py-1 max-sm:mx-4 max-sm:mb-2 max-sm:rounded-xl max-sm:border max-sm:border-line-strong max-sm:bg-ink-850">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={rows[active] ? rowId(active) : undefined}
            aria-autocomplete="list"
            aria-label={searchPlaceholder}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
            value={query}
            placeholder={searchPlaceholder}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(e.target.value.trim() ? 0 : -1);
              listRef.current?.scrollTo({ top: 0 });
            }}
            onKeyDown={onKeyDown}
            className="h-10 w-full bg-transparent pl-9 pr-10 text-base text-fg outline-none placeholder:text-fg-subtle sm:text-sm"
          />
          {query ? (
            <button
              type="button"
              aria-label="Limpar busca"
              onClick={() => {
                setQuery("");
                setActive(-1);
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
            >
              <X className="size-4" aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={label}
        tabIndex={searchable ? -1 : 0}
        aria-activedescendant={!searchable && rows[active] ? rowId(active) : undefined}
        onKeyDown={searchable ? undefined : onKeyDown}
        className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 outline-none max-sm:px-3"
      >
        {rows.map((row, i) => {
          const isSelected = selected.includes(row.option.value);
          return (
            <li key={row.key} role="presentation">
              {row.heading ? (
                <p className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-fg-subtle first:pt-1" role="presentation">
                  {row.heading}
                </p>
              ) : null}
              <div
                id={rowId(i)}
                role="option"
                aria-selected={isSelected}
                // Mantém o foco na busca ao clicar (no celular, evita o teclado fechar e mover a lista).
                onMouseDown={(e) => e.preventDefault()}
                onPointerMove={() => active !== i && setActive(i)}
                onClick={() => onPick(row.option.value)}
                className={cn(
                  "flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm max-sm:min-h-12 max-sm:text-[15px]",
                  i === active && "bg-white/[0.07]",
                  isSelected ? "font-medium text-fg" : "text-fg",
                )}
              >
                {icon ? icon(row.option.value) : null}
                <span className="min-w-0 flex-1 truncate">{row.option.label}</span>
                {row.option.hint ? <span className="shrink-0 truncate text-[13px] font-normal text-fg-subtle">{row.option.hint}</span> : null}
                <Check className={cn("size-4 shrink-0 text-accent", !isSelected && "invisible")} aria-hidden />
              </div>
            </li>
          );
        })}
        {rows.length === 0 ? (
          <li role="presentation" className="px-3 py-8 text-center text-sm text-fg-subtle">
            {emptyText}
          </li>
        ) : null}
      </ul>
    </>
  );
}

/** Seletor de uma opção, com busca quando a lista é longa. Envia o valor num campo oculto `name`. */
export function Combobox({
  id,
  name,
  title,
  defaultValue = "",
  onChange,
  placeholder = "Selecione…",
  clearable = false,
  invalid,
  className,
  searchable,
  ...list
}: OptionListProps & {
  id: string;
  name?: string;
  /** Nome do campo: título do painel no celular e nome da lista para leitores de tela. */
  title: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  clearable?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState<{ query: string } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const withSearch = searchable ?? list.options.length > 10;
  const current = list.options.find((o) => o.value === value);

  const choose = (next: string) => {
    setValue(next);
    onChange?.(next);
  };
  const close = () => {
    setOpen(null);
    triggerRef.current?.focus({ preventScroll: true });
  };

  return (
    <div className={cn("relative min-w-0", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open !== null}
        aria-controls={open ? `${id}-list` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={`${id}-msg`}
        onClick={() => setOpen({ query: "" })}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen({ query: "" });
          } else if (withSearch && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Começar a digitar com o campo em foco já abre a busca com a letra digitada.
            e.preventDefault();
            setOpen({ query: e.key });
          } else if (clearable && value && (e.key === "Backspace" || e.key === "Delete")) {
            e.preventDefault();
            choose("");
          }
        }}
        className={cn(controlClass, "flex h-10 cursor-pointer items-center gap-2.5 pl-3 text-left", clearable && value ? "pr-16" : "pr-9")}
      >
        {current && list.icon ? list.icon(current.value) : null}
        <span className={cn("min-w-0 flex-1 truncate", !current && "text-fg-subtle/80")}>{current?.label ?? placeholder}</span>
      </button>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
      {clearable && value ? (
        <button
          type="button"
          onClick={() => choose("")}
          aria-label={`Limpar ${title.toLowerCase()}`}
          className="absolute right-8 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
      {open ? (
        <PickerPanel anchor={triggerRef} panelRef={panelRef} onClose={() => setOpen(null)} title={title} placement="cover" phone={withSearch ? "full" : "sheet"} minWidth={240}>
          <OptionList
            {...list}
            searchable={withSearch}
            selected={value ? [value] : []}
            initialQuery={open.query}
            autoFocusSearch={open.query !== "" || window.matchMedia("(pointer: fine)").matches}
            label={title}
            listId={`${id}-list`}
            onPick={(v) => {
              choose(v);
              close();
            }}
            onClose={close}
          />
        </PickerPanel>
      ) : null}
    </div>
  );
}

/**
 * Campo de busca que adiciona itens a uma seleção múltipla. Quem usa mostra os escolhidos.
 * `keepOpen`: a lista continua aberta para marcar vários de uma vez.
 */
export function SearchPicker({
  id,
  title,
  placeholder,
  selected,
  onPick,
  keepOpen = false,
  disabled,
  ...list
}: OptionListProps & {
  id: string;
  title: string;
  placeholder: string;
  selected: readonly string[];
  onPick: (value: string) => void;
  keepOpen?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<{ query: string } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(null);
    triggerRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open !== null}
        aria-describedby={`${id}-msg`}
        onClick={() => setOpen({ query: "" })}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen({ query: "" });
          } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            setOpen({ query: e.key });
          }
        }}
        className={cn(controlClass, "flex h-11 cursor-text items-center gap-2.5 px-3.5 text-left")}
      >
        <Search className="size-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-fg-subtle">{placeholder}</span>
      </button>
      {open ? (
        <PickerPanel anchor={triggerRef} panelRef={panelRef} onClose={() => setOpen(null)} title={title} placement="cover" phone="full" minWidth={260}>
          <OptionList
            {...list}
            searchPlaceholder={placeholder}
            selected={selected}
            initialQuery={open.query}
            autoFocusSearch={open.query !== "" || window.matchMedia("(pointer: fine)").matches}
            label={title}
            onPick={(v) => {
              onPick(v);
              if (!keepOpen) close();
            }}
            onClose={close}
          />
          {keepOpen ? (
            <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-3 py-2 max-sm:px-4 max-sm:pb-4">
              <span className="num text-[13px] text-fg-subtle">
                {selected.length === 0 ? "Nenhum escolhido" : selected.length === 1 ? "1 escolhido" : `${selected.length} escolhidos`}
              </span>
              <button type="button" onClick={close} className={buttonClass("primary", "sm")}>
                Concluir
              </button>
            </div>
          ) : null}
        </PickerPanel>
      ) : null}
    </>
  );
}
