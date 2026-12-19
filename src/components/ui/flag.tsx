import { cn } from "@/lib/utils";

const SIZES = { xs: "size-4", sm: "size-5", md: "size-7", lg: "size-10" } as const;

/**
 * Bandeira circular servida pelo próprio site (public/flags). Emojis de bandeira não servem:
 * o Windows mostra só as letras do país.
 */
export function Flag({ code, size = "sm", className }: { code: string; size?: keyof typeof SIZES; className?: string }) {
  return (
    // SVG local de ~650 bytes: o otimizador do next/image não traz ganho e não aceita SVG por padrão.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/flags/${code.toLowerCase()}.svg`}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn("shrink-0 rounded-full bg-white/[0.06] ring-1 ring-white/10", SIZES[size], className)}
    />
  );
}

/** Bandeiras sobrepostas, com "+N" para o restante. */
export function FlagStack({ codes, max = 5, size = "md" }: { codes: readonly string[]; max?: number; size?: "sm" | "md" }) {
  const shown = codes.slice(0, max);
  const rest = codes.length - shown.length;
  return (
    <span className="flex items-center -space-x-1.5">
      {shown.map((c) => (
        <Flag key={c} code={c} size={size} className="ring-2 ring-ink-900" />
      ))}
      {rest > 0 ? (
        <span
          className={cn(
            "num relative inline-flex items-center justify-center rounded-full bg-ink-600 px-1.5 text-[11px] font-medium text-fg-muted ring-2 ring-ink-900",
            size === "md" ? "h-7 min-w-7" : "h-5 min-w-5",
          )}
        >
          +{rest}
        </span>
      ) : null}
    </span>
  );
}
