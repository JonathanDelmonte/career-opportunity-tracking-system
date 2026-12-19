import { cn } from "@/lib/utils";

const RADIUS = 35;
const LENGTH = 2 * Math.PI * RADIUS;

/** Anel de progresso (0–100) com o número no meio. */
export function ProgressRing({ value, label, className }: { value: number; label: string; className?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <svg
      viewBox="0 0 80 80"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      className={cn("size-20 shrink-0", className)}
    >
      <circle cx="40" cy="40" r={RADIUS} strokeWidth="6" className="fill-none stroke-white/[0.08]" />
      {v > 0 ? (
        <circle
          cx="40"
          cy="40"
          r={RADIUS}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={`${(LENGTH * v) / 100} ${LENGTH}`}
          transform="rotate(-90 40 40)"
          className={cn("fill-none", v === 100 ? "stroke-success" : "stroke-accent")}
        />
      ) : null}
      <text x="40" y="41" textAnchor="middle" dominantBaseline="central" className="num fill-fg text-[19px] font-semibold tracking-tight" aria-hidden>
        {v}%
      </text>
    </svg>
  );
}
