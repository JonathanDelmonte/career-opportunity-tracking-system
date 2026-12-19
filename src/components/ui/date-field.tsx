"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { Cake, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  MONTHS_LONG,
  WEEKDAYS,
  ageFromIso,
  daysInMonth,
  describeDate,
  expandYear,
  fromIso,
  isoToText,
  leadingBlanks,
  maskDate,
  shiftMonth,
  textToIso,
  toIso,
  type DatePrecision,
} from "@/lib/date-input";
import { todayParts } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { controlClass } from "./field";
import { PickerPanel } from "./picker-panel";

/** `birth`: abre na escolha do ano, não aceita datas futuras e mostra a idade. */
type Purpose = "birth" | "any";
type View = "year" | "month" | "day";

const COLUMNS: Record<View, number> = { year: 5, month: 3, day: 7 };

function Calendar({
  precision,
  purpose,
  value,
  autoFocus,
  onPick,
}: {
  precision: DatePrecision;
  purpose: Purpose;
  value: string | null;
  autoFocus: boolean;
  onPick: (iso: string) => void;
}) {
  const today = todayParts();
  const birth = purpose === "birth";
  const firstYear = birth ? today.year - 104 : 1960;
  const lastYear = birth ? today.year : today.year + 14;
  const last: View = precision === "day" ? "day" : "month";

  const chosen = value ? fromIso(value, precision) : null;
  const [year, setYear] = useState<number | null>(chosen?.year ?? (birth ? null : today.year));
  const [month, setMonth] = useState<number | null>(chosen?.month ?? (birth ? null : today.month));
  const [view, setView] = useState<View>(chosen || !birth ? last : "year");
  const gridRef = useRef<HTMLDivElement>(null);
  const shownView = useRef(view);

  const isFuture = (y: number, m = 1, d = 1) =>
    birth && (y > today.year || (y === today.year && (m > today.month || (m === today.month && d > today.day))));

  // Cada etapa começa com o item atual em destaque e, depois da abertura, com o foco do teclado nele.
  useEffect(() => {
    const current = gridRef.current?.querySelector<HTMLElement>("[data-current]");
    if (view === "year") current?.scrollIntoView({ block: "center" });
    if (autoFocus || shownView.current !== view) current?.focus({ preventScroll: true });
    shownView.current = view;
  }, [view, autoFocus]);

  const pickYear = (y: number) => {
    setYear(y);
    setView("month");
  };
  const pickMonth = (m: number) => {
    setMonth(m);
    if (precision === "month") onPick(toIso({ year: year!, month: m, day: 0 }, "month"));
    else setView("day");
  };
  const step = (by: number) => {
    if (view === "month") setYear((y) => Math.min(lastYear, Math.max(firstYear, (y ?? today.year) + by)));
    else if (view === "day") {
      const next = shiftMonth(year!, month!, by);
      if (next.year < firstYear || next.year > lastYear || isFuture(next.year, next.month)) return;
      setYear(next.year);
      setMonth(next.month);
    }
  };

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      step(e.key === "PageUp" ? -1 : 1);
      return;
    }
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLUMNS[view], ArrowDown: COLUMNS[view] }[e.key];
    if (!by) return;
    e.preventDefault();
    const cells = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-cell]")];
    const target = cells[cells.indexOf(document.activeElement as HTMLButtonElement) + by];
    if (target && !target.disabled) target.focus();
  };

  const cell = (key: number, label: ReactNode, opts: { name?: string; selected: boolean; current: boolean; today?: boolean; disabled?: boolean; onClick: () => void }) => (
    <button
      key={key}
      type="button"
      data-cell
      data-current={opts.current || undefined}
      tabIndex={opts.current ? 0 : -1}
      disabled={opts.disabled}
      aria-label={opts.name}
      aria-pressed={opts.selected}
      onClick={opts.onClick}
      className={cn(
        "num inline-flex h-11 items-center justify-center rounded-lg text-[15px] transition-colors sm:h-9 sm:text-[13px]",
        "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent disabled:opacity-30",
        opts.selected ? "bg-accent font-semibold text-ink-950" : "text-fg hover:bg-white/[0.08]",
        !opts.selected && opts.today && "ring-1 ring-inset ring-white/25",
      )}
    >
      {label}
    </button>
  );

  const crumb = (target: View, text: string, enabled: boolean) => (
    <button
      type="button"
      disabled={!enabled}
      aria-current={view === target ? "step" : undefined}
      onClick={() => setView(target)}
      className={cn(
        "h-9 rounded-lg px-2.5 text-sm transition-colors disabled:opacity-45 sm:h-8 sm:text-[13px]",
        view === target ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.05] hover:text-fg",
      )}
    >
      {text}
    </button>
  );

  const days = view === "day" && year && month ? daysInMonth(year, month) : 0;
  const atYear = (y: number | null) => chosen !== null && chosen.year === y;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-line p-2 max-sm:px-4">
        {crumb("year", year ? String(year) : "Ano", true)}
        <span className="text-fg-subtle/60" aria-hidden>
          /
        </span>
        {crumb("month", month ? MONTHS_LONG[month - 1]! : "Mês", year !== null)}
        {precision === "day" ? (
          <>
            <span className="text-fg-subtle/60" aria-hidden>
              /
            </span>
            {crumb("day", "Dia", year !== null && month !== null)}
          </>
        ) : null}
        {view !== "year" ? (
          <div className="ml-auto flex">
            {([-1, 1] as const).map((by) => (
              <button
                key={by}
                type="button"
                onClick={() => step(by)}
                aria-label={`${by < 0 ? "Anterior" : "Próximo"}: ${view === "month" ? "ano" : "mês"}`}
                className="inline-flex size-9 items-center justify-center rounded-lg text-fg-muted hover:bg-white/[0.06] hover:text-fg sm:size-8"
              >
                {by < 0 ? <ChevronLeft className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div ref={gridRef} onKeyDown={onGridKey} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 max-sm:max-h-[56vh] max-sm:px-4">
        {view === "year" ? (
          <div className="grid grid-cols-5 gap-1">
            {Array.from({ length: lastYear - firstYear + 1 }, (_, i) => {
              // Linhas de 5 anos começando em múltiplos de 5: cada década ocupa duas linhas.
              const y = firstYear + i;
              const focusYear = year ?? today.year - 21;
              return (
                <div key={y} className="contents">
                  {i === 0 ? Array.from({ length: y % 5 }, (_, k) => <span key={k} aria-hidden />) : null}
                  {cell(y, y, { selected: atYear(y), current: y === focusYear, today: y === today.year, onClick: () => pickYear(y) })}
                </div>
              );
            })}
          </div>
        ) : null}

        {view === "month" ? (
          <div className="grid grid-cols-3 gap-1">
            {MONTHS_LONG.map((name, i) =>
              cell(i + 1, name, {
                name: `${name} de ${year}`,
                selected: atYear(year) && chosen!.month === i + 1,
                current: i + 1 === (month ?? 1),
                today: year === today.year && i + 1 === today.month,
                disabled: isFuture(year!, i + 1),
                onClick: () => pickMonth(i + 1),
              }),
            )}
          </div>
        ) : null}

        {view === "day" ? (
          <div className="grid grid-cols-7 gap-0.5">
            {WEEKDAYS.map((w) => (
              <span key={w} title={w} className="pb-1 pt-0.5 text-center text-xs text-fg-subtle">
                {w[0]!.toUpperCase()}
              </span>
            ))}
            {Array.from({ length: leadingBlanks(year!, month!) }, (_, i) => (
              <span key={`b${i}`} aria-hidden />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const d = i + 1;
              const selected = atYear(year) && chosen!.month === month && chosen!.day === d;
              const inChosenMonth = atYear(year) && chosen!.month === month;
              const isToday = year === today.year && month === today.month && d === today.day;
              const inTodayMonth = year === today.year && month === today.month;
              return cell(d, d, {
                name: describeDate(toIso({ year: year!, month: month!, day: d }, "day"), "day"),
                selected,
                current: inChosenMonth ? selected : inTodayMonth ? isToday : d === 1,
                today: isToday,
                disabled: isFuture(year!, month!, d),
                onClick: () => onPick(toIso({ year: year!, month: month!, day: d }, "day")),
              });
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Mantém o Tab dentro do calendário aberto (ele fica fora da ordem natural da página). */
function trapTab(e: KeyboardEvent, panel: HTMLElement | null) {
  const stops = [...(panel?.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"])') ?? [])];
  if (!stops.length) return;
  const at = stops.indexOf(document.activeElement as HTMLElement);
  const next = e.shiftKey ? at - 1 : at + 1;
  e.preventDefault();
  stops[(next + stops.length) % stops.length]!.focus();
}

/**
 * Campo de data: digitação direta com as barras automáticas ou escolha no calendário.
 * Envia ISO ("2006-03-02" ou "2024-03") num campo oculto; texto incompleto vai como foi digitado,
 * para o servidor recusar em vez de apagar o valor em silêncio.
 */
export function DateField({
  id,
  name,
  title,
  precision = "day",
  purpose = "any",
  defaultValue = "",
  invalid,
  disabled,
  onChange,
  className,
}: {
  id: string;
  name: string;
  /** Título do calendário no celular e para leitores de tela. */
  title: string;
  precision?: DatePrecision;
  purpose?: Purpose;
  defaultValue?: string;
  invalid?: boolean;
  disabled?: boolean;
  onChange?: (iso: string | null) => void;
  className?: string;
}) {
  const [text, setText] = useState(() => isoToText(defaultValue, precision));
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState<"pointer" | "keyboard" | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const complete = (t: string) => expandYear(t, precision, todayParts().year, purpose === "birth" ? 0 : 15);
  const iso = textToIso(text, precision) ?? textToIso(complete(text), precision);
  const age = purpose === "birth" ? ageFromIso(iso) : null;
  const future = purpose === "birth" && iso !== null && age === null;
  const problem = text !== "" && (iso === null || future);
  const length = precision === "day" ? 10 : 7;

  const update = (next: string) => {
    setText(next);
    onChange?.(textToIso(next, precision));
  };

  const onInput = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const atEnd = (e.target.selectionStart ?? raw.length) === raw.length;
    if (atEnd) update(maskDate(raw, precision));
    else {
      // Correção no meio do texto: sem máscara, para os outros números não mudarem de lugar.
      const clean = raw.replace(/[^\d/]/g, "");
      if (clean.length <= length) update(clean);
    }
  };

  const onBlur = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && (anchorRef.current?.contains(to) || panelRef.current?.contains(to))) return;
    const tidy = complete(maskDate(text, precision));
    if (tidy !== text) update(tidy);
    setTouched(true);
  };

  const close = () => {
    setOpen(null);
    // No toque, focar o campo abriria o teclado por cima do que a pessoa acabou de escolher.
    const back = window.matchMedia("(pointer: fine)").matches ? inputRef : buttonRef;
    back.current?.focus({ preventScroll: true });
  };

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)} onBlur={onBlur}>
      <input type="hidden" name={name} value={iso ?? text} disabled={disabled} />
      <div ref={anchorRef} className="relative">
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={precision === "day" ? "dd/mm/aaaa" : "mm/aaaa"}
          value={text}
          disabled={disabled}
          aria-invalid={invalid || (touched && problem) || undefined}
          aria-describedby={`${id}-msg ${id}-info`}
          onChange={onInput}
          // Com mouse o calendário abre junto; no toque, a preferência é o teclado numérico.
          onClick={() => window.matchMedia("(pointer: fine)").matches && setOpen((o) => o ?? "pointer")}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen("keyboard");
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(null);
            } else if (e.key === "Tab") setOpen(null);
          }}
          className={cn(controlClass, "num h-10 pl-3 pr-11")}
        />
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          aria-label={`Abrir calendário: ${title.toLowerCase()}`}
          aria-expanded={open !== null}
          onClick={() => (open ? setOpen(null) : setOpen("keyboard"))}
          className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-[10px] text-fg-muted hover:text-accent disabled:opacity-60"
        >
          <CalendarDays className="size-4" aria-hidden />
        </button>
      </div>

      {open ? (
        <PickerPanel anchor={anchorRef} panelRef={panelRef} onClose={() => setOpen(null)} title={title} minWidth={296} maxHeight={348}>
          <div
            className="flex min-h-0 flex-1 flex-col sm:max-w-none"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close();
              } else if (e.key === "Tab") trapTab(e, panelRef.current);
            }}
          >
            <Calendar
              key={iso ?? "vazio"}
              precision={precision}
              purpose={purpose}
              value={future ? null : iso}
              autoFocus={open === "keyboard"}
              onPick={(next) => {
                update(isoToText(next, precision));
                close();
              }}
            />
          </div>
        </PickerPanel>
      ) : null}

      <div id={`${id}-info`} className="text-[13px] empty:hidden">
        {touched && problem && !open && !invalid ? (
          <p className="text-danger" role="alert">
            {future ? "Essa data ainda não chegou." : `Confira a data: use ${precision === "day" ? "dia/mês/ano, como 02/03/2006" : "mês/ano, como 03/2024"}.`}
          </p>
        ) : iso && age !== null ? (
          <p className="flex items-center gap-1.5 text-fg-muted">
            <Cake className="size-3.5 text-accent" aria-hidden />
            <span>
              <span className="font-medium text-fg">
                {age} {age === 1 ? "ano" : "anos"}
              </span>{" "}
              · {describeDate(iso, precision)}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
