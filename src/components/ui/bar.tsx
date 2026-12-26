import { cn } from "@/lib/utils";

/** Barra com a base reta e a ponta arredondada; `part` destaca uma parcela do total. Sem `label`, o valor já está escrito ao lado. */
export function Bar({ value, part, max, label, className }: { value: number; part?: number; max: number; label?: string; className?: string }) {
  const width = max ? Math.min(100, (value / max) * 100) : 0;
  const highlighted = part === undefined ? width : max ? (part / max) * 100 : 0;
  return (
    <svg {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} width="100%" height="8" className={cn("block", className)}>
      {width > 0 ? (
        <>
          <rect width={`${width}%`} height="8" rx="4" className={part === undefined ? "fill-series-1" : "fill-white/15"} />
          <rect width="4" height="8" className={part === undefined || part > 0 ? "fill-series-1" : "fill-white/15"} />
        </>
      ) : null}
      {part ? (
        <>
          <rect width={`${highlighted}%`} height="8" rx={part === value ? 4 : 0} className="fill-series-1" />
          {part < value ? <rect x={`${highlighted}%`} width="2" height="8" className="fill-ink-900" /> : null}
        </>
      ) : null}
    </svg>
  );
}
