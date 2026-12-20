"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { cn } from "@/lib/utils";

/** Nova lista com o item `from` na posição `to`. */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

interface Row {
  top: number;
  height: number;
}

/** Posição em que o item arrastado cairia: troca ao passar da metade do vizinho. */
export function dropIndex(rows: readonly Row[], from: number, dy: number): number {
  const dragged = rows[from]!;
  const top = dragged.top + dy;
  const bottom = top + dragged.height;
  const middle = (r: Row) => r.top + r.height / 2;
  const above = rows.findIndex((r, i) => i < from && top < middle(r));
  if (above >= 0) return above;
  let to = from;
  for (let i = from + 1; i < rows.length; i++) if (bottom > middle(rows[i]!)) to = i;
  return to;
}

interface Drag {
  key: string;
  from: number;
  to: number;
  dy: number;
  /** Altura na página (e não na tela) em que o arraste começou. */
  startY: number;
  rows: Row[];
}

const pageY = (clientY: number) => clientY + window.scrollY;
const dragTo = (drag: Drag, clientY: number): Drag => {
  const dy = pageY(clientY) - drag.startY;
  return { ...drag, dy, to: dropIndex(drag.rows, drag.from, dy) };
};

/** Faixas em que a página rola sozinha: abaixo do cabeçalho e acima da barra de salvar. */
const EDGE = { top: 96, bottom: 120 };

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Lista que se reordena arrastando a alça (mouse ou dedo) ou, com ela em foco, pelas setas ↑ ↓.
 * Durante o arraste só mudam posições visuais; a ordem nova é entregue ao soltar.
 */
export function SortableList<T>({
  items,
  itemKey,
  itemLabel,
  onReorder,
  className,
  children,
}: {
  items: readonly T[];
  itemKey: (item: T) => string;
  /** Nome do item para leitores de tela. */
  itemLabel: (item: T) => string;
  onReorder: (items: T[]) => void;
  className?: string;
  children: (item: T, handle: ReactNode) => ReactNode;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // Onde o item foi solto em relação ao lugar final: ele desliza até lá em vez de pular.
  const settle = useRef<{ key: string; dy: number } | null>(null);
  const pointerY = useRef(0);
  const dragging = drag !== null;

  // Arrastar até a borda rola a página, enquanto houver lista para mostrar daquele lado.
  useEffect(() => {
    if (!dragging) return;
    let frame = requestAnimationFrame(function step() {
      const y = pointerY.current;
      const list = listRef.current!.getBoundingClientRect();
      const floor = window.innerHeight - EDGE.bottom;
      const by = y < EDGE.top && list.top < EDGE.top ? y - EDGE.top : y > floor && list.bottom > floor ? y - floor : 0;
      if (by) {
        window.scrollBy({ top: by / 6, behavior: "instant" });
        setDrag((d) => d && dragTo(d, y));
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  useLayoutEffect(() => {
    const landed = settle.current;
    settle.current = null;
    if (!landed || reducedMotion()) return;
    const row = [...(listRef.current?.children ?? [])].find((el) => (el as HTMLElement).dataset.key === landed.key);
    row?.animate([{ transform: `translateY(${landed.dy}px)` }, { transform: "none" }], { duration: 180, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [items]);

  const commit = (from: number, to: number) => {
    onReorder(move(items, from, to));
    setAnnouncement(`${itemLabel(items[from]!)}: posição ${to + 1} de ${items.length}`);
  };

  const start = (e: PointerEvent<HTMLButtonElement>, index: number) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rows = [...listRef.current!.children].map((el) => ({ top: (el as HTMLElement).offsetTop, height: (el as HTMLElement).offsetHeight }));
    pointerY.current = e.clientY;
    setDrag({ key: itemKey(items[index]!), from: index, to: index, dy: 0, startY: pageY(e.clientY), rows });
  };
  const track = (e: PointerEvent) => {
    if (!drag) return;
    pointerY.current = e.clientY;
    setDrag(dragTo(drag, e.clientY));
  };
  const drop = () => {
    if (!drag) return;
    const { from, to, dy, rows } = drag;
    const slot = to > from ? rows[to]!.top + rows[to]!.height - rows[from]!.height : rows[to]!.top;
    settle.current = { key: drag.key, dy: dy - (slot - rows[from]!.top) };
    setDrag(null);
    if (to !== from) commit(from, to);
  };
  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const to = index + by;
    if (to >= 0 && to < items.length) commit(index, to);
  };

  const gap = drag && drag.rows.length > 1 ? drag.rows[1]!.top - drag.rows[0]!.top - drag.rows[0]!.height : 0;
  const offset = (index: number) => {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    const step = drag.rows[drag.from]!.height + gap;
    if (index > drag.from && index <= drag.to) return -step;
    return index < drag.from && index >= drag.to ? step : 0;
  };

  return (
    <>
      <ul ref={listRef} className={cn("relative", className)}>
        {items.map((item, i) => {
          const key = itemKey(item);
          const lifted = drag?.key === key;
          return (
            <li
              key={key}
              data-key={key}
              style={drag ? { transform: `translateY(${offset(i)}px)` } : undefined}
              className={cn(drag && !lifted && "transition-transform duration-200", lifted && "relative z-10 rounded-xl shadow-2xl shadow-black/70")}
            >
              {children(
                item,
                <button
                  type="button"
                  aria-label={`Mover ${itemLabel(item)}`}
                  title="Arraste para mudar a ordem (ou use as setas ↑ ↓)"
                  onPointerDown={(e) => start(e, i)}
                  onPointerMove={track}
                  onPointerUp={drop}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => onKeyDown(e, i)}
                  className={cn(
                    "inline-flex size-10 shrink-0 touch-none items-center justify-center rounded-lg text-fg-subtle hover:text-fg sm:size-9",
                    lifted ? "cursor-grabbing text-fg" : "cursor-grab",
                  )}
                >
                  <GripVertical className="size-4" aria-hidden />
                </button>,
              )}
            </li>
          );
        })}
      </ul>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </>
  );
}
