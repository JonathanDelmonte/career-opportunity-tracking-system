import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/** Parte recolhida de um formulário. O resumo diz o que há dentro, para ninguém precisar abrir para descobrir. */
export function Disclosure({
  icon,
  title,
  summary,
  open = false,
  className,
  children,
}: {
  icon?: ReactNode;
  title: string;
  summary: ReactNode;
  open?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details open={open || undefined} className={cn("group rounded-xl border border-line-strong", className)}>
      <summary className="flex cursor-pointer items-center gap-3 rounded-xl px-4 py-3 hover:bg-white/[0.03]">
        {icon ? (
          <span className="text-fg-muted [&_svg]:size-4" aria-hidden>
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-fg">{title}</span>
          <span className="block text-[13px] leading-snug text-fg-subtle">{summary}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-line px-4 py-5">{children}</div>
    </details>
  );
}
