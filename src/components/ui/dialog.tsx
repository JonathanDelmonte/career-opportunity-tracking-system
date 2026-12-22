"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Pergunta curta no meio da tela (gaveta no celular), sobre o <dialog> nativo: foco preso, Esc e página
 * inerte vêm do navegador. Monte só quando estiver aberta: `{aberta ? <Dialog …/> : null}`.
 */
export function Dialog({ title, description, onClose, children }: { title: string; description?: ReactNode; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onClose={(e) => e.target === e.currentTarget && !e.currentTarget.open && onClose()}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none items-end justify-center overflow-hidden bg-transparent p-0 text-fg backdrop:bg-black/65 sm:items-center sm:p-6"
    >
      <div className="scrollbar-thin flex max-h-[92dvh] w-full animate-rise flex-col gap-5 overflow-y-auto rounded-t-2xl border border-line-strong bg-ink-850 p-5 shadow-2xl shadow-black/60 sm:max-w-[440px] sm:rounded-2xl sm:p-6">
        <div>
          <h2 id={titleId} className="text-base font-semibold tracking-tight text-fg">
            {title}
          </h2>
          {description ? <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">{description}</p> : null}
        </div>
        {children}
      </div>
    </dialog>
  );
}
