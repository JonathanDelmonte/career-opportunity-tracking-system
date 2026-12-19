"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { AlertCircle, CircleCheck, Loader2, PencilLine } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { Button, buttonClass } from "./button";
import { useFocusError } from "./use-focus-error";

interface Check {
  state: FormState;
  /** Há mudanças não salvas. */
  dirty: boolean;
  /** Link clicado com mudanças pendentes, à espera de confirmação. */
  leavingTo: string | null;
}
const CLEAN = { dirty: false, leavingTo: null };

/** Conteúdo do formulário, para saber se algo mudou desde que foi carregado ou salvo. */
const contents = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)].map(([k, v]) => [k, String(v)]));

function SaveButton({ dirty, label }: { dirty: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(dirty ? "accent" : "secondary", "md", "shrink-0")}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {pending ? "Salvando…" : label}
    </button>
  );
}

/**
 * Formulário de página inteira com a barra de salvar sempre à vista. Enquanto houver mudança não
 * salva, a barra avisa, e sair por um link do site pede confirmação em vez de perder o que foi digitado.
 */
export function SaveForm({
  action,
  state,
  saveLabel = "Salvar",
  className,
  children,
}: {
  action: (formData: FormData) => void;
  state: FormState;
  saveLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const formRef = useFocusError(state);
  const saved = useRef<string | null>(null);

  // A última conferência vale para o `state` em que foi feita: se gravou depois dela, nada está pendente.
  // (Zerar com setState durante a renderização não serve: o React desfaz o ajuste se houver outra atualização na fila.)
  const [last, setLast] = useState<Check>({ state, dirty: false, leavingTo: null });
  const { dirty, leavingTo } = state?.ok && last.state !== state ? CLEAN : last;
  const update = (next: Partial<Check>) => setLast({ state, dirty, leavingTo, ...next });
  // Ao abrir e a cada gravação, o conteúdo atual passa a ser a referência.
  useEffect(() => {
    if (formRef.current && (!state || state.ok)) saved.current = contents(formRef.current);
  }, [formRef, state]);

  const check = () => {
    // Depois que o React aplicar a mudança: boa parte dos valores vai em campos ocultos.
    setTimeout(() => {
      if (!formRef.current || saved.current === null) return;
      const changed = contents(formRef.current) !== saved.current;
      setLast((l) => (l.state === state && l.dirty === changed ? l : { state, dirty: changed, leavingTo: l.state === state ? l.leavingTo : null }));
    });
  };

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.hasAttribute("download")) return;
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (link.origin !== location.origin || link.pathname === location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      const leavingTo = link.pathname + link.search + link.hash;
      setLast((l) => ({ ...l, leavingTo }));
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const failed = state && !state.ok && !leavingTo;
  return (
    <form ref={formRef} action={action} onInput={check} onClick={check} onKeyUp={check} onBlur={check} className={cn("flex flex-col gap-4", className)} noValidate>
      {children}
      <div className="sticky bottom-3 z-20 mt-1">
        <div
          className={cn(
            "flex min-h-14 flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border bg-ink-800/95 py-2.5 pl-4 pr-2.5 shadow-xl shadow-black/40 backdrop-blur transition-colors",
            leavingTo ? "border-warning/50" : failed ? "border-danger/40" : dirty ? "border-accent/40" : "border-line-strong",
          )}
        >
          {leavingTo ? (
            <div role="alertdialog" aria-label="Sair sem salvar?" className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2.5">
              <p className="min-w-0 flex-1 basis-52 text-sm text-fg">Sair sem salvar? O que você mudou vai se perder.</p>
              <div className="flex gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    update({ dirty: false, leavingTo: null });
                    router.push(leavingTo);
                  }}
                >
                  Sair sem salvar
                </Button>
                <Button variant="primary" autoFocus onClick={() => update({ leavingTo: null })}>
                  Continuar aqui
                </Button>
              </div>
            </div>
          ) : (
            <>
              <p role="status" aria-live="polite" className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", failed ? "text-danger" : dirty ? "text-fg" : "text-fg-subtle")}>
                {failed ? (
                  <AlertCircle className="size-4 shrink-0" aria-hidden />
                ) : dirty ? (
                  <PencilLine className="size-4 shrink-0 text-accent" aria-hidden />
                ) : (
                  <CircleCheck className={cn("size-4 shrink-0", state?.ok && "text-success")} aria-hidden />
                )}
                <span className="min-w-0">{failed ? state.message : dirty ? "Alterações não salvas" : state?.ok ? state.message : "Tudo salvo"}</span>
              </p>
              <SaveButton dirty={dirty} label={saveLabel} />
            </>
          )}
        </div>
      </div>
    </form>
  );
}

/** Bloco de campos: duas colunas quando o próprio cartão tem largura para isso. */
export function FormCard({ id, title, description, children }: { id?: string; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="surface p-5 sm:p-6">
      <div className="@container">
        <h3 className="text-base font-semibold tracking-tight text-fg">{title}</h3>
        {description ? <p className="mt-0.5 text-[13px] leading-snug text-fg-subtle">{description}</p> : null}
        <div className="mt-5 grid gap-x-4 gap-y-5 @md:grid-cols-2">{children}</div>
      </div>
    </section>
  );
}
