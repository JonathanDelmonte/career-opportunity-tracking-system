import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-6", className)}>
      <div className="min-w-0">
        {eyebrow ? <div className="mb-2 text-xs font-medium uppercase tracking-[0.08em] text-fg-subtle">{eyebrow}</div> : null}
        <h1 className="text-[22px] font-semibold tracking-tight text-fg leading-tight">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-sm text-fg-muted leading-relaxed">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  id,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cn("surface", className)}>
      {title || actions ? (
        // Com descrição, no celular as ações descem para baixo do texto (não espremem a descrição).
        <div
          className={cn(
            "flex items-start justify-between gap-4 border-b border-line px-5 py-4",
            description && actions ? "flex-col gap-3 sm:flex-row sm:gap-4" : null,
          )}
        >
          <div className="min-w-0">
            {title ? <h2 className="text-sm font-semibold text-fg">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[13px] text-fg-subtle leading-relaxed">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {/* bodyClassName substitui o espaçamento padrão (cn não resolve conflitos entre classes do Tailwind). */}
      <div className={bodyClassName ?? "p-5"}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center text-center px-6 py-12", className)}>
      {icon ? (
        <div className="mb-4 flex size-10 items-center justify-center rounded-xl border border-line-strong bg-ink-800 text-fg-muted [&_svg]:size-5">
          {icon}
        </div>
      ) : null}
      <p className="text-sm font-medium text-fg">{title}</p>
      {description ? <p className="mt-1 max-w-md text-[13px] text-fg-subtle leading-relaxed">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/** Linha de definição (rótulo → valor) para painéis de leitura. */
export function DefinitionList({ items, className }: { items: { label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line", className)}>
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,7.5rem)_1fr] gap-3 py-2.5 sm:grid-cols-[minmax(0,10rem)_1fr] sm:gap-4 first:pt-0 last:pb-0">
          <dt className="text-[13px] text-fg-subtle">{it.label}</dt>
          <dd className="text-[13px] text-fg min-w-0 break-words">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Notice({
  tone = "neutral",
  title,
  children,
  icon,
  className,
}: {
  tone?: "neutral" | "accent" | "warning" | "danger" | "success";
  title?: ReactNode;
  children?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: "border-line-strong bg-white/[0.02] text-fg-muted",
    accent: "border-accent/20 bg-accent/[0.05] text-fg-muted",
    warning: "border-warning/25 bg-warning/[0.06] text-fg-muted",
    danger: "border-danger/25 bg-danger/[0.06] text-fg-muted",
    success: "border-success/25 bg-success/[0.06] text-fg-muted",
  } as const;
  const iconTones = { neutral: "text-fg-subtle", accent: "text-accent", warning: "text-warning", danger: "text-danger", success: "text-success" };
  return (
    <div className={cn("flex gap-3 rounded-xl border px-4 py-3 text-[13px] leading-relaxed", tones[tone], className)}>
      {icon ? <div className={cn("mt-0.5 shrink-0 [&_svg]:size-4", iconTones[tone])}>{icon}</div> : null}
      <div className="min-w-0">
        {title ? <p className="font-medium text-fg">{title}</p> : null}
        {children ? <div className={title ? "mt-0.5" : undefined}>{children}</div> : null}
      </div>
    </div>
  );
}
