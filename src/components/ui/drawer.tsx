"use client";

import { createContext, use, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "./button";

const RequestClose = createContext<() => void>(() => {});

/** "Cancelar": fecha o painel onde está, perguntando antes se houver mudanças não salvas. */
export function DrawerCancel() {
  return (
    <Button variant="ghost" onClick={use(RequestClose)}>
      Cancelar
    </Button>
  );
}

/** Conteúdo atual dos formulários do painel, para saber se algo mudou desde a abertura. */
function snapshot(root: HTMLElement | null): string {
  const forms = [...(root?.querySelectorAll("form") ?? [])];
  return JSON.stringify(forms.map((f) => [...new FormData(f)].map(([k, v]) => [k, String(v)])));
}

/**
 * Painel lateral para adicionar e editar (tela cheia no celular), sobre o <dialog> nativo: foco
 * preso, Esc e página inerte vêm do navegador. Com mudanças não salvas, pergunta antes de fechar.
 * Monte só quando estiver aberto: `{aberto ? <Drawer …/> : null}`.
 */
export function Drawer({
  title,
  description,
  icon,
  guard = true,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  /** Perguntar antes de fechar com mudanças. Desligue onde fechar não perde nada digitado. */
  guard?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const initial = useRef("");
  const [confirming, setConfirming] = useState(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Fechar antes de sair da página devolve o foco ao botão que abriu o painel.
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    initial.current = snapshot(ref.current);
  }, []);

  const requestClose = () => {
    if (!guard || snapshot(ref.current) === initial.current) onClose();
    else setConfirming(true);
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        requestClose();
      }}
      // `close` chega atrasado: se o painel já foi reaberto (remontagem), não é para fechar.
      onClose={(e) => e.target === e.currentTarget && !e.currentTarget.open && onClose()}
      onMouseDown={(e) => e.target === e.currentTarget && requestClose()}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 text-fg backdrop:bg-black/65"
    >
      <div className="absolute inset-y-0 right-0 flex w-full max-w-[620px] animate-drawer flex-col border-line-strong bg-ink-900 shadow-2xl shadow-black/60 sm:border-l">
        <header className="flex shrink-0 items-start gap-3 border-b border-line px-5 py-4 sm:px-6">
          {icon ? (
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent [&_svg]:size-5" aria-hidden>
              {icon}
            </span>
          ) : null}
          <div className="min-w-0 flex-1 self-center">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-fg">
              {title}
            </h2>
            {description ? <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</p> : null}
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Fechar"
            className="-mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-fg-muted hover:bg-white/[0.06] hover:text-fg"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>
        <RequestClose value={requestClose}>{children}</RequestClose>
        {confirming ? (
          <div role="alertdialog" aria-label="Descartar alterações?" className="absolute inset-0 z-10 flex animate-fade-in items-end bg-black/55">
            <div className="flex w-full animate-rise flex-col gap-4 border-t border-line-strong bg-ink-800 px-5 py-5 sm:flex-row sm:items-center sm:px-6">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-fg">Descartar o que você mudou?</p>
                <p className="mt-0.5 text-[13px] text-fg-subtle">As alterações ainda não foram salvas.</p>
              </div>
              <div className="flex gap-2">
                <Button variant="danger" onClick={onClose} className="max-sm:flex-1">
                  Descartar
                </Button>
                <Button variant="primary" autoFocus onClick={() => setConfirming(false)} className="max-sm:flex-1">
                  Continuar editando
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </dialog>
  );
}
