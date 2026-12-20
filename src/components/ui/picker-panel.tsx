"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const PHONE = "(max-width: 639px)";

function watchPhone(onChange: () => void) {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Tela de celular (mesmo limite do `sm:` do Tailwind). */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    watchPhone,
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

const MARGIN = 12;
const GAP = 6;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, Math.max(min, max)));

/**
 * Painel flutuante dos seletores (país, data, listas).
 *
 * - No computador: ancorado ao campo. `cover` abre por cima dele, como se o próprio campo crescesse;
 *   `below` abre logo abaixo (ou acima, se não couber) e mantém o campo visível para digitar.
 * - No celular: tela cheia (com busca) ou gaveta inferior.
 *
 * É desenhado fora do formulário (portal) para não ser cortado por áreas com rolagem. Dentro de um
 * <dialog> aberto, o portal fica no próprio diálogo: o resto da página está inerte.
 */
export function PickerPanel({
  anchor,
  onClose,
  title,
  children,
  placement = "below",
  align = "start",
  phone = "sheet",
  minWidth = 0,
  maxHeight = 400,
  panelRef,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  title: string;
  children: ReactNode;
  placement?: "cover" | "below";
  /** Lado do campo em que o painel encosta. */
  align?: "start" | "end";
  phone?: "full" | "sheet";
  minWidth?: number;
  maxHeight?: number;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  const isPhone = useIsPhone();
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const root = rootRef.current;
    if (!panel || !root) return;

    const place = () => {
      const viewport = window.visualViewport;
      if (isPhone) {
        // Acompanha o teclado: ele encobre a parte de baixo da página sem mudar a altura dela.
        root.style.top = `${viewport?.offsetTop ?? 0}px`;
        root.style.height = `${viewport?.height ?? window.innerHeight}px`;
        panel.removeAttribute("style");
        return;
      }
      const field = anchor.current?.getBoundingClientRect();
      if (!field) return;
      root.removeAttribute("style");
      const width = Math.min(Math.max(field.width, minWidth), window.innerWidth - 2 * MARGIN);
      panel.style.width = `${width}px`;
      panel.style.left = `${clamp(align === "end" ? field.right - width : field.left, MARGIN, window.innerWidth - width - MARGIN)}px`;

      const room = window.innerHeight - 2 * MARGIN;
      panel.style.maxHeight = `${Math.min(maxHeight, room)}px`;
      const height = panel.offsetHeight;
      const top =
        placement === "cover"
          ? field.top
          : field.bottom + GAP + height <= window.innerHeight - MARGIN
            ? field.bottom + GAP
            : field.top - GAP - height;
      panel.style.top = `${clamp(top, MARGIN, window.innerHeight - MARGIN - height)}px`;
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [align, anchor, isPhone, maxHeight, minWidth, panelRef, placement]);

  // Toque ou clique fora fecha (no celular, quem fecha é o fundo escurecido ou o X).
  useEffect(() => {
    if (isPhone) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || anchor.current?.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [anchor, isPhone, onClose, panelRef]);

  useEffect(() => {
    if (!isPhone) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isPhone]);

  return createPortal(
    <div ref={rootRef} className={cn("z-[60]", isPhone ? "fixed inset-x-0 top-0 h-dvh" : "contents")}>
      {isPhone ? <div className="absolute inset-0 animate-fade-in bg-black/60" onClick={onClose} /> : null}
      <div
        ref={panelRef}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          "flex flex-col overflow-hidden bg-ink-800 text-fg outline-none",
          !isPhone && "fixed z-[60] animate-pop rounded-xl border border-line-strong shadow-2xl shadow-black/60",
          isPhone && phone === "full" && "absolute inset-0 animate-fade-in",
          isPhone && phone === "sheet" && "absolute inset-x-0 bottom-0 max-h-[92%] animate-rise rounded-t-2xl border-t border-line-strong pb-4",
        )}
      >
        {isPhone ? (
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-1 pt-3">
            <p className="text-base font-semibold text-fg">{title}</p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="-mr-2 inline-flex size-10 items-center justify-center rounded-lg text-fg-muted active:bg-white/[0.06]"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
        ) : null}
        {children}
      </div>
    </div>,
    anchor.current?.closest("dialog") ?? document.body,
  );
}
