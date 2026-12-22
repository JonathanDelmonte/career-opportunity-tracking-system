"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { AlertCircle, CircleCheck, Loader2, PencilLine } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { ActionBar } from "./action-bar";
import { buttonClass } from "./button";
import { LeaveConfirm, useLeaveGuard } from "./leave-guard";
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
  id,
  action,
  state,
  dirty: known,
  saveLabel = "Salvar",
  idle,
  className,
  children,
}: {
  id?: string;
  action: (formData: FormData) => void;
  state: FormState;
  /** Há mudanças não salvas, para quem já sabe disso. Sem este aviso, o próprio formulário compara os campos. */
  dirty?: boolean;
  saveLabel?: string;
  /** Texto da barra enquanto nada foi preenchido, num cadastro novo: ali, "Tudo salvo" não seria verdade. */
  idle?: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const formRef = useFocusError(state);
  const saved = useRef<string | null>(null);

  // A última conferência vale para o `state` em que foi feita: se gravou depois dela, nada está pendente.
  // (Zerar com setState durante a renderização não serve: o React desfaz o ajuste se houver outra atualização na fila.)
  const [last, setLast] = useState<Check>({ state, dirty: false, leavingTo: null });
  const { dirty: changed, leavingTo } = state?.ok && last.state !== state ? CLEAN : last;
  const dirty = known ?? changed;
  const update = (next: Partial<Check>) => setLast({ state, dirty, leavingTo, ...next });
  // Ao abrir e a cada gravação, o conteúdo atual passa a ser a referência.
  useEffect(() => {
    if (formRef.current && (!state || state.ok)) saved.current = contents(formRef.current);
  }, [formRef, state]);

  const check = () => {
    if (known !== undefined) return;
    // Depois que o React aplicar a mudança: boa parte dos valores vai em campos ocultos.
    setTimeout(() => {
      if (!formRef.current || saved.current === null) return;
      const changed = contents(formRef.current) !== saved.current;
      setLast((l) => (l.state === state && l.dirty === changed ? l : { state, dirty: changed, leavingTo: l.state === state ? l.leavingTo : null }));
    });
  };

  useLeaveGuard(dirty, (leavingTo) => setLast((l) => ({ ...l, leavingTo })));

  const failed = state && !state.ok && !leavingTo;
  return (
    <form id={id} ref={formRef} action={action} onInput={check} onClick={check} onKeyUp={check} onBlur={check} className={cn("flex flex-col gap-4", className)} noValidate>
      {children}
      <ActionBar tone={leavingTo ? "warning" : failed ? "danger" : dirty ? "accent" : "idle"} className="mt-1">
        {leavingTo ? (
          <LeaveConfirm
            title="Sair sem salvar?"
            detail="O que você mudou vai se perder."
            leaveLabel="Sair sem salvar"
            onLeave={() => {
              update({ dirty: false, leavingTo: null });
              router.push(leavingTo);
            }}
            onStay={() => update({ leavingTo: null })}
          />
        ) : (
          <>
            <p role="status" aria-live="polite" className={cn("flex min-w-0 flex-1 items-center gap-2 text-sm", failed ? "text-danger" : dirty ? "text-fg" : "text-fg-subtle")}>
              {failed ? (
                <AlertCircle className="size-4 shrink-0" aria-hidden />
              ) : dirty ? (
                <PencilLine className="size-4 shrink-0 text-accent" aria-hidden />
              ) : idle && !state ? null : (
                <CircleCheck className={cn("size-4 shrink-0", state?.ok && "text-success")} aria-hidden />
              )}
              <span className="min-w-0">{failed ? state.message : dirty ? (idle ? "Ainda não salvo" : "Alterações não salvas") : state?.ok ? state.message : (idle ?? "Tudo salvo")}</span>
            </p>
            <SaveButton dirty={dirty} label={saveLabel} />
          </>
        )}
      </ActionBar>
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
        <div className="mt-5 grid grid-cols-1 gap-x-4 gap-y-5 @md:grid-cols-2">{children}</div>
      </div>
    </section>
  );
}
