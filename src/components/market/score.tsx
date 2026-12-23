import { formatNumber } from "@/modules/market/format";
import { COMPONENTS, type Component, type Weights } from "@/modules/market/ranking";
import { cn } from "@/lib/utils";
import { Bar } from "@/components/ui/bar";
import { SourceLine } from "./parts";

/** Barra de uma parte da nota, com o resumo embaixo. */
export function ScoreBar({ part, className }: { part: Component; className?: string }) {
  const { label } = COMPONENTS[part.key];
  return (
    <span className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {part.score === null ? <span aria-hidden className="block h-2 rounded-full bg-white/[0.04]" /> : <Bar value={part.score} max={100} label={`${label}: ${formatNumber(part.score)} de 100`} />}
      <span className="truncate text-xs text-fg-subtle" title={part.headline}>
        {part.short}
      </span>
    </span>
  );
}

/** Cada parte da nota: quanto vale, por quê e de onde veio. */
export function ScoreParts({ parts, weights, now }: { parts: Component[]; weights: Weights; now: Date }) {
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      {parts.map((p) => (
        <section key={p.key} className={cn("flex min-w-0 flex-col gap-2 text-[13px] leading-relaxed", weights[p.key] === 0 && "opacity-60")}>
          <div className="flex flex-col gap-2">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-medium text-fg">{COMPONENTS[p.key].label}</span>
              <span className="text-xs text-fg-subtle">
                {p.score === null ? "sem nota" : <span className="num text-[13px] text-fg">{formatNumber(p.score)}</span>}
                {weights[p.key] === 0 ? " · não conta" : ` · peso ${weights[p.key]}`}
              </span>
            </p>
            {p.score === null ? null : <Bar value={p.score} max={100} label={`${formatNumber(p.score)} de 100`} />}
          </div>
          <p className="text-fg">{p.headline}</p>
          <ul className="flex flex-col gap-1 text-fg-muted">
            {p.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <SourceLine facts={p.facts} now={now} />
        </section>
      ))}
    </div>
  );
}
