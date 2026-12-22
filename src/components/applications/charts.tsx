"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** Largura real do elemento: o gráfico é desenhado em pixels, para o texto não esticar com ele. */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** Valores redondos para o eixo, sempre inteiros (contagens). */
function ticksFor(max: number): number[] {
  if (max <= 4) return Array.from({ length: Math.max(1, max) + 1 }, (_, i) => i);
  const rough = max / 4;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * base).find((s) => s >= rough)!);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Coluna com os cantos de cima arredondados e a base reta. */
function column(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export interface WeekView {
  /** "3 de nov." */
  label: string;
  /** "3 a 9 de nov." */
  range: string;
  sent: number;
  interviews: number;
}

const SERIES = [
  { key: "sent", label: "Enviadas", fill: "fill-series-1", swatch: "bg-series-1" },
  { key: "interviews", label: "Entrevistas", fill: "fill-series-2", swatch: "bg-series-2" },
] as const;

const HEIGHT = 208;
const [LEFT, RIGHT, TOP, BOTTOM] = [28, 4, 12, 24];

export function WeeklyChart({ weeks }: { weeks: WeekView[] }) {
  const { ref, width } = useWidth(720);
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(...weeks.map((w) => Math.max(w.sent, w.interviews)));
  const ticks = ticksFor(max);
  const top = ticks[ticks.length - 1]!;
  const plot = { w: Math.max(0, width - LEFT - RIGHT), h: HEIGHT - TOP - BOTTOM };
  const band = plot.w / weeks.length;
  const bar = Math.max(3, Math.min(20, (band - 10) / 2));
  const y = (v: number) => TOP + plot.h - (v / top) * plot.h;
  // Nem todo rótulo cabe em telas estreitas; o da semana atual sempre aparece.
  const every = band >= 58 ? 1 : band >= 30 ? 2 : 4;
  const shown = active === null ? null : weeks[active]!;

  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2.5 rounded-[3px]", s.swatch)} /> {s.label}
          </span>
        ))}
      </figcaption>
      <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
        <svg width="100%" height={HEIGHT} role="img" aria-label="Candidaturas enviadas e entrevistas por semana. Os números estão na tabela abaixo.">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} className={t === 0 ? "stroke-white/20" : "stroke-white/[0.06]"} strokeWidth={1} />
              <text x={LEFT - 8} y={y(t) + 4} textAnchor="end" className="num fill-fg-subtle text-[11px]">
                {t}
              </text>
            </g>
          ))}
          {weeks.map((w, i) => {
            const center = LEFT + band * (i + 0.5);
            return (
              <g key={w.label}>
                {active === i ? <rect x={LEFT + band * i} y={TOP} width={band} height={plot.h} className="fill-white/[0.04]" /> : null}
                {w.sent ? <path d={column(center - bar - 1, y(w.sent), bar, TOP + plot.h - y(w.sent))} className="fill-series-1" /> : null}
                {w.interviews ? <path d={column(center + 1, y(w.interviews), bar, TOP + plot.h - y(w.interviews))} className="fill-series-2" /> : null}
                {(weeks.length - 1 - i) % every === 0 ? (
                  // Perto da borda direita, o rótulo termina nela para não ser cortado.
                  <text x={Math.min(center, width - 28)} y={HEIGHT - 6} textAnchor="middle" className="fill-fg-subtle text-[11px]">
                    {w.label}
                  </text>
                ) : null}
                <rect
                  x={LEFT + band * i}
                  y={0}
                  width={band}
                  height={HEIGHT}
                  tabIndex={0}
                  role="img"
                  aria-label={`Semana de ${w.range}: ${w.sent} enviadas, ${w.interviews} entrevistas`}
                  className="fill-transparent outline-none focus-visible:stroke-accent"
                  onPointerEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
              </g>
            );
          })}
        </svg>
        {shown ? (
          <div
            role="presentation"
            style={{ left: Math.max(76, Math.min(width - 76, LEFT + band * (active! + 0.5))) }}
            className="pointer-events-none absolute top-0 z-10 w-36 -translate-x-1/2 rounded-lg border border-line-strong bg-ink-700 px-3 py-2 text-xs shadow-xl shadow-black/50"
          >
            <p className="text-fg-subtle">{shown.range}</p>
            {SERIES.map((s) => (
              <p key={s.key} className="mt-1 flex items-center gap-2">
                <span aria-hidden className={cn("h-0.5 w-3 rounded-full", s.swatch)} />
                <span className="num font-semibold text-fg">{shown[s.key]}</span>
                <span className="text-fg-muted">{s.label.toLowerCase()}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>
      <details className="text-[13px]">
        <summary className="inline-flex cursor-pointer rounded-md text-xs text-fg-subtle hover:text-fg">Ver em tabela</summary>
        <div className="scrollbar-thin mt-2 max-h-64 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-[13px]">
            <thead className="text-xs text-fg-subtle">
              <tr>
                <th className="px-3 py-2 font-medium">Semana</th>
                <th className="px-3 py-2 text-right font-medium">Enviadas</th>
                <th className="px-3 py-2 text-right font-medium">Entrevistas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {[...weeks].reverse().map((w) => (
                <tr key={w.label}>
                  <td className="px-3 py-1.5 text-fg-muted">{w.range}</td>
                  <td className="num px-3 py-1.5 text-right text-fg">{w.sent}</td>
                  <td className="num px-3 py-1.5 text-right text-fg">{w.interviews}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
