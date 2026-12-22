"use client";

import { createContext, use, useEffect, useState, useTransition, type ReactNode } from "react";
import { RotateCcw, X } from "lucide-react";
import { dismissEventAction } from "@/modules/events/actions";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";

interface ListActions {
  gone: ReadonlySet<string>;
  dismiss: (id: string, title: string) => void;
}
const ListContext = createContext<ListActions | null>(null);
export const useEventList = () => use(ListContext);

/** Quanto tempo o "Desfazer" fica à vista. */
const UNDO_MS = 12_000;

/**
 * Lista de eventos em que dá para tirar uma linha e desfazer. Quem guarda o que saiu é a lista, não a
 * linha: assim o "Desfazer" continua ali mesmo que a página se atualize sozinha.
 */
export function EventListScope({ profileId, children }: { profileId: string; children: ReactNode }) {
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [bar, setBar] = useState<{ id: string | null; text: string } | null>(null);
  const [, start] = useTransition();

  useEffect(() => {
    if (!bar) return;
    const timer = setTimeout(() => setBar(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [bar]);

  const send = (id: string, undo: boolean) => {
    const fd = new FormData();
    fd.set("_profileId", profileId);
    fd.set("_eventId", id);
    if (undo) fd.set("undo", "1");
    // Volta para a lista só com a página atualizada; ao tirar, a linha some na hora.
    if (undo) fd.set("_refresh", "1");
    return dismissEventAction(undefined, fd);
  };
  const show = (id: string, visible: boolean) =>
    setGone((g) => {
      const next = new Set(g);
      if (visible) next.delete(id);
      else next.add(id);
      return next;
    });

  const dismiss = (id: string, title: string) => {
    show(id, false);
    setBar({ id, text: `“${title}” não aparece mais nas suas listas.` });
    start(async () => {
      const result = await send(id, false);
      if (result?.ok) return;
      show(id, true);
      setBar({ id: null, text: result?.message ?? "Não deu para tirar o evento da lista." });
    });
  };
  const undo = (id: string) => {
    show(id, true);
    setBar(null);
    start(async () => {
      const result = await send(id, true);
      if (!result?.ok) setBar({ id: null, text: result?.message ?? "Não deu para trazer o evento de volta." });
    });
  };

  return (
    <ListContext value={{ gone, dismiss }}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {bar ? (
          <div className="pointer-events-auto flex max-w-xl animate-rise items-center gap-2 rounded-xl border border-line-strong bg-ink-700 py-2 pl-4 pr-2 text-[13px] text-fg shadow-2xl shadow-black/60">
            <span className="line-clamp-2 min-w-0">{bar.text}</span>
            {bar.id ? (
              <button type="button" onClick={() => undo(bar.id!)} className={buttonClass("ghost", "sm", "shrink-0 text-accent hover:text-accent")}>
                <RotateCcw aria-hidden /> Desfazer
              </button>
            ) : null}
            <button type="button" aria-label="Fechar aviso" onClick={() => setBar(null)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.06] hover:text-fg">
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </ListContext>
  );
}

/** Linha da lista: some na hora quando a pessoa a descarta. */
export function EventListItem({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  if (useEventList()?.gone.has(id)) return null;
  return <li className={cn("flex gap-3 px-4 py-4 sm:gap-4 sm:px-5", className)}>{children}</li>;
}
