import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Aparência comum de todos os campos, inclusive os seletores próprios (país, data, listas).
 * No celular o texto tem 16px: abaixo disso o iPhone dá zoom na página ao tocar no campo.
 */
export const controlClass =
  "w-full rounded-[10px] bg-ink-850 border border-line-strong text-base sm:text-sm text-fg placeholder:text-fg-subtle/80 " +
  "transition-[border-color,box-shadow,background-color] duration-150 hover:border-white/20 " +
  "focus:outline-none focus:border-accent/60 focus:ring-[3px] focus:ring-accent/15 " +
  "group-data-invalid/field:border-danger/60 group-data-invalid/field:focus:ring-danger/15 " +
  "aria-[invalid=true]:border-danger/60 aria-[invalid=true]:focus:ring-danger/15 disabled:opacity-60";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(controlClass, "h-10 px-3", className)} {...props} />;
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(controlClass, "px-3 py-2.5 leading-relaxed resize-y", className)} {...props} />;
}

/**
 * O React limpa o formulário depois de cada envio e ignora mudanças no `defaultValue` de um <select>: sem a
 * chave, o campo voltaria a mostrar o valor de quando a página abriu, e o próximo salvar gravaria esse valor.
 */
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select
      key={props.value === undefined ? String(props.defaultValue ?? "") : undefined}
      className={cn(controlClass, "h-10 pl-3 pr-8 appearance-none bg-no-repeat select-chevron", className)}
      {...props}
    >
      {children}
    </select>
  );
}

export const checkboxClass =
  "size-4 shrink-0 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 transition-colors checked:border-accent checked:bg-accent checkbox-tick group-hover:border-white/25";

export function Checkbox({ label, help, className, ...props }: ComponentProps<"input"> & { label: ReactNode; help?: ReactNode }) {
  return (
    <label className={cn("flex items-start gap-2.5 cursor-pointer select-none group", className)}>
      <input
        type="checkbox"
        className={cn("mt-0.5", checkboxClass)}
        {...props}
      />
      <span className="min-w-0">
        <span className="text-sm text-fg">{label}</span>
        {help ? <span className="block text-xs text-fg-subtle mt-0.5">{help}</span> : null}
      </span>
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  error,
  required,
  group,
  className,
  children,
}: {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string[] | string;
  required?: boolean;
  /** Conjunto de controles (opções, listas): o título nomeia o grupo em vez de um único campo. */
  group?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const errors = Array.isArray(error) ? error : error ? [error] : [];
  const Title = group ? "span" : "label";
  return (
    <div
      data-invalid={errors.length ? "true" : undefined}
      role={group ? "group" : undefined}
      aria-labelledby={group && htmlFor ? `${htmlFor}-label` : undefined}
      className={cn("group/field flex flex-col gap-1.5 min-w-0", className)}
    >
      {label ? (
        <Title id={htmlFor ? `${htmlFor}-label` : undefined} htmlFor={group ? undefined : htmlFor} className="text-[13px] font-medium text-fg-muted">
          {label}
          {required ? <span className="text-accent ml-0.5" aria-hidden>*</span> : null}
        </Title>
      ) : null}
      {children}
      {errors.length ? (
        <p id={htmlFor ? `${htmlFor}-msg` : undefined} className="text-[13px] text-danger" role="alert">
          {errors[0]}
        </p>
      ) : hint ? (
        <p id={htmlFor ? `${htmlFor}-msg` : undefined} className="text-[13px] leading-relaxed text-fg-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
