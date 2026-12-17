import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

const control =
  "w-full rounded-lg bg-ink-850 border border-line-strong text-sm text-fg placeholder:text-fg-subtle " +
  "transition-[border-color,box-shadow] duration-150 hover:border-white/20 " +
  "focus:outline-none focus:border-accent/60 focus:ring-2 focus:ring-accent/15 " +
  "aria-[invalid=true]:border-danger/60 aria-[invalid=true]:focus:ring-danger/15 disabled:opacity-60";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, "h-9 px-3", className)} {...props} />;
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(control, "px-3 py-2 leading-relaxed resize-y", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(control, "h-9 pl-3 pr-8 appearance-none bg-no-repeat select-chevron", className)} {...props}>
      {children}
    </select>
  );
}

export function Checkbox({ label, help, className, ...props }: ComponentProps<"input"> & { label: ReactNode; help?: ReactNode }) {
  return (
    <label className={cn("flex items-start gap-2.5 cursor-pointer select-none group", className)}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 cursor-pointer appearance-none rounded border border-line-strong bg-ink-850 transition-colors checked:border-accent checked:bg-accent checkbox-tick group-hover:border-white/25"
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
  className,
  children,
}: {
  label?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string[] | string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const errors = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className={cn("flex flex-col gap-1.5 min-w-0", className)}>
      {label ? (
        <label htmlFor={htmlFor} className="text-[13px] font-medium text-fg-muted">
          {label}
          {required ? <span className="text-accent ml-0.5" aria-hidden>*</span> : null}
        </label>
      ) : null}
      {children}
      {errors.length ? (
        <p className="text-xs text-danger" role="alert">
          {errors[0]}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-subtle leading-relaxed">{hint}</p>
      ) : null}
    </div>
  );
}
