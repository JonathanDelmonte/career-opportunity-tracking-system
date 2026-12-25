"use client";

import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import type { FormState } from "@/lib/forms";
import { cn } from "@/lib/utils";
import { buttonClass, type ButtonSize, type ButtonVariant } from "./button";

export function SubmitButton({
  children,
  pendingLabel,
  variant = "primary",
  size = "md",
  className,
  disabled,
  ...props
}: ComponentProps<"button"> & { pendingLabel?: string; variant?: ButtonVariant; size?: ButtonSize }) {
  const { pending, data } = useFormStatus();
  // Com mais de um botão no formulário, só o que foi clicado mostra o andamento.
  const busy = pending && (!props.name || data?.get(props.name) === String(props.value));
  return (
    <button
      type="submit"
      {...props}
      disabled={pending || disabled}
      aria-disabled={pending || disabled}
      className={buttonClass(variant, size, className)}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {busy && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** Mensagem de retorno de um formulário, anunciada a leitores de tela. `partial`: deu certo só em parte. */
export function FormMessage({ state, partial, className }: { state: FormState; partial?: boolean; className?: string }) {
  if (!state?.message) return <div role="status" aria-live="polite" className="sr-only" />;
  return (
    <div
      role="status"
      aria-live="polite"
      key={state.nonce}
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px] animate-fade-in",
        !state.ok ? "border-danger/25 bg-danger/[0.06] text-danger" : partial ? "border-warning/25 bg-warning/[0.06] text-warning" : "border-success/25 bg-success/[0.06] text-success",
        className,
      )}
    >
      {state.ok && !partial ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{state.message}</span>
    </div>
  );
}

/**
 * Botão de envio em dois passos para ações destrutivas: o primeiro clique arma, o segundo confirma.
 * Desarma sozinho após alguns segundos.
 */
export function ConfirmSubmit({
  children,
  confirmLabel = "Confirmar",
  variant = "ghost",
  size = "sm",
  className,
  icon,
}: {
  children: ReactNode;
  confirmLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  icon?: ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  const { pending } = useFormStatus();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  if (!armed) {
    return (
      // `key` distinto: o React precisa criar um novo elemento para o botão de confirmação.
      // Reaproveitar o mesmo <button> trocando type="button" → "submit" durante o clique fazia o
      // navegador enviar o formulário já no primeiro clique (confirmação pulada).
      <button
        key="arm"
        type="button"
        className={buttonClass(variant, size, className)}
        onClick={(e) => {
          e.preventDefault();
          setArmed(true);
          timer.current = setTimeout(() => setArmed(false), 5000);
        }}
      >
        {icon}
        {children}
      </button>
    );
  }
  return (
    <button key="confirm" type="submit" disabled={pending} className={buttonClass("danger", size, className)} autoFocus>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : icon}
      {confirmLabel}
    </button>
  );
}

/** Lê um valor devolvido pelo servidor (em caso de erro) ou o valor original. */
export function pickValue(state: FormState, name: string, fallback: unknown): string {
  const v = state && !state.ok && state.values && name in state.values ? state.values[name] : fallback;
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.join("\n");
  return String(v);
}

export function pickBool(state: FormState, name: string, fallback: boolean): boolean {
  if (state && !state.ok && state.values && name in state.values) return Boolean(state.values[name]);
  return fallback;
}

export function pickList(state: FormState, name: string, fallback: string[]): string[] {
  if (state && !state.ok && state.values && name in state.values) {
    const v = state.values[name];
    return Array.isArray(v) ? v.map(String) : [];
  }
  return fallback;
}

/** Erros de um campo. Nas listas, o erro vem com a posição da linha ("highlights.3"). */
export function errorsFor(state: FormState, name: string): string[] | undefined {
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  return errors?.[name] ?? Object.entries(errors ?? {}).find(([key]) => key.startsWith(`${name}.`))?.[1];
}
