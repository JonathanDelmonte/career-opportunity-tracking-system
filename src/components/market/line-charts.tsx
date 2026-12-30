"use client";

import type { KeyboardEvent, MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { formatCount, formatNumber, formatPercent } from "@/modules/market/format";
import { periodLabel, periodYear } from "@/modules/market/periods";
import { Flag } from "@/components/ui/flag";
import { useChartPoint } from "@/components/ui/use-chart-point";
import { useWidth } from "@/components/ui/use-width";

/** Gráficos de linha do mercado: um só ou um por país, com a mesma escala. */

export type ChartUnit = "index" | "count" | "percent";
export interface LinePoint {
  period: string;
  value: number;
}
export interface LineSeries {
  key: string;
  label: string;
  /** Código do país, para a bandeira. */
  flag?: string;
  points: LinePoint[];
  /** Ao lado do valor mais recente ("+24% em um ano"). */
  detail?: string;
}

const FORMAT: Record<ChartUnit, (v: number) => string> = { index: (v) => formatNumber(v), count: formatCount, percent: (v) => formatPercent(v) };

/** Passo redondo que dá até quatro linhas de grade. */
function gridSteps(max: number): number[] {
  const rough = max / 3;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * base).find((s) => s >= rough)!;
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
}

const [RIGHT, TOP, BOTTOM] = [6, 8, 20];
/** Espaço dos valores do eixo: "100 mil" é mais largo que "200". */
const LEFTS: Record<ChartUnit, number> = { index: 34, count: 52, percent: 40 };
/** Largura de um ano no eixo, com o respiro. */
const YEAR_ROOM = 38;

function Line({ series, unit, max, height, active, onActive, baseline }: { series: LineSeries; unit: ChartUnit; max: number; height: number; active: string | null; onActive: (period: string) => void; baseline?: number }) {
  const { ref, width } = useWidth(320);
  const { points } = series;
  const LEFT = LEFTS[unit];
  const plot = { w: Math.max(1, width - LEFT - RIGHT), h: height - TOP - BOTTOM };
  const x = (i: number) => LEFT + (points.length > 1 ? (i / (points.length - 1)) * plot.w : plot.w / 2);
  const y = (v: number) => TOP + plot.h - (v / max) * plot.h;
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const at = active === null ? -1 : points.findIndex((p) => p.period === active);
  const marked = at >= 0 ? at : points.length - 1;

  // Um rótulo por ano, pulando os que não cabem. Se a série começa no meio do ano, o primeiro encosta no segundo e sai.
  const starts = points.flatMap((p, i) => (i === 0 || periodYear(p.period) !== periodYear(points[i - 1]!.period) ? [{ i, year: periodYear(p.period) }] : []));
  const partial = starts.length > 2 && starts[1]!.i < starts[2]!.i - starts[1]!.i && x(starts[1]!.i) - LEFT < YEAR_ROOM + 8;
  const years = partial ? starts.slice(1) : starts;
  const fit = Math.max(1, Math.ceil((years.length * YEAR_ROOM) / plot.w));
  const onPoint = (e: MouseEvent<SVGSVGElement>) => {
    const part = (e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / plot.w;
    onActive(points[Math.max(0, Math.min(points.length - 1, Math.round(part * (points.length - 1))))]!.period);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    onActive(points[Math.max(0, Math.min(points.length - 1, marked + by))]!.period);
  };

  return (
    <div ref={ref}>
      <svg
        width="100%"
        height={height}
        role="img"
        tabIndex={0}
        aria-label={`${series.label}: ${periodLabel(points[marked]!.period)}, ${FORMAT[unit](points[marked]!.value)}. Use as setas para percorrer.`}
        className="block touch-pan-y rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        onPointerMove={onPoint}
        onClick={onPoint}
        onKeyDown={onKeyDown}
      >
        {gridSteps(max).map((t) => (
          <g key={t}>
            <line x1={LEFT} x2={width - RIGHT} y1={y(t)} y2={y(t)} strokeWidth={1} className={t === baseline ? "stroke-white/25" : t === 0 ? "stroke-white/15" : "stroke-white/[0.06]"} />
            <text x={LEFT - 6} y={y(t) + 4} textAnchor="end" className="num fill-fg-subtle text-[11px]">
              {FORMAT[unit](t).replace(" milhões", " mi").replace(" milhão", " mi")}
            </text>
          </g>
        ))}
        {years.map(({ i, year }, n) =>
          n % fit === 0 && (i === points.length - 1 || x(i) < width - 14) ? (
            <text key={year} x={x(i)} y={height - 5} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} className="num fill-fg-subtle text-[11px]">
              {year}
            </text>
          ) : null,
        )}
        <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-series-1" />
        {at >= 0 ? <line x1={x(at)} x2={x(at)} y1={TOP} y2={TOP + plot.h} strokeWidth={1} className="stroke-white/30" /> : null}
        <circle cx={x(marked)} cy={y(points[marked]!.value)} r={4} strokeWidth={2} className="fill-series-1 stroke-ink-900" />
      </svg>
    </div>
  );
}

function Readout({ series, unit, active }: { series: LineSeries; unit: ChartUnit; active: string | null }) {
  const point = series.points.find((p) => p.period === active) ?? series.points.at(-1)!;
  return (
    <p className="text-[13px] leading-snug">
      <span className="flex items-center gap-2 font-medium text-fg">
        {series.flag ? <Flag code={series.flag} size="xs" /> : null}
        {series.label}
      </span>
      <span className="num mt-0.5 block">
        <span className="font-semibold text-fg">{FORMAT[unit](point.value)}</span>{" "}
        <span className="text-xs text-fg-subtle">{active === null && series.detail ? series.detail : periodLabel(point.period)}</span>
      </span>
    </p>
  );
}

/** Um gráfico por série, na mesma escala. Apontar um lugar mostra o mesmo período em todos. */
export function LineMultiples({ series, unit, baseline, caption, className }: { series: LineSeries[]; unit: ChartUnit; baseline?: number; caption: string; /** Colunas, no lugar das três de costume. */ className?: string }) {
  const { active, setActive, area } = useChartPoint<string>();
  const max = Math.max(...series.flatMap((s) => s.points.map((p) => p.value))) * 1.06;
  return (
    <figure className="flex flex-col gap-4">
      <figcaption className="sr-only">{caption}</figcaption>
      <div {...area} className={cn("grid gap-x-6 gap-y-6", series.length > 1 && (className ?? "grid-cols-2 xl:grid-cols-3"))}>
        {series.map((s) => (
          <div key={s.key} className="flex min-w-0 flex-col gap-2">
            <Readout series={s} unit={unit} active={active} />
            <Line series={s} unit={unit} max={max} height={series.length > 1 ? 128 : 200} active={active} onActive={setActive} baseline={baseline} />
          </div>
        ))}
      </div>
      <SeriesTable series={series} unit={unit} />
    </figure>
  );
}

function SeriesTable({ series, unit }: { series: LineSeries[]; unit: ChartUnit }) {
  const periods = [...new Set(series.flatMap((s) => s.points.map((p) => p.period)))].sort().reverse();
  const values = series.map((s) => new Map(s.points.map((p) => [p.period, p.value])));
  return (
    <details className="text-[13px]">
      <summary className="inline-flex cursor-pointer rounded-md text-xs text-fg-subtle hover:text-fg">Ver em tabela</summary>
      <div className="scrollbar-thin mt-2 max-h-72 overflow-auto rounded-lg border border-line">
        <table className="w-full text-[13px]">
          <thead className="sticky top-0 bg-ink-900 text-xs text-fg-subtle">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Período</th>
              {series.map((s) => (
                <th key={s.key} className="px-3 py-2 text-right font-medium">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            {periods.map((p) => (
              <tr key={p}>
                <td className="whitespace-nowrap px-3 py-1.5 text-fg-muted">{periodLabel(p)}</td>
                {values.map((v, i) => (
                  <td key={series[i]!.key} className="num px-3 py-1.5 text-right text-fg">
                    {v.has(p) ? FORMAT[unit](v.get(p)!) : "–"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
