import type { SalaryRange } from "@/modules/market/occupation-views";
import { formatFact, formatNumber } from "@/modules/market/format";
import { Place } from "./parts";

const PER: Record<string, string> = { "salary.year": "por ano", "salary.month": "por mês", "salary.hour": "por hora" };
const thousands = (v: number) => `US$ ${formatNumber(v / 1000)} mil`;

/** Passo redondo que dá de três a cinco marcas no eixo. */
function ticks(max: number): number[] {
  const step = [20_000, 25_000, 50_000, 100_000, 200_000].find((s) => max / s <= 5) ?? 500_000;
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
}

/**
 * Faixa de salário de cada país na mesma escala: anual, em dólares com o mesmo poder de compra. Linha de 10%
 * a 90%, barra com a metade do meio e ponto na mediana. O valor escrito é o da fonte, em moeda local.
 */
export function SalaryRanges({ ranges }: { ranges: SalaryRange[] }) {
  const top = Math.max(...ranges.flatMap((r) => Object.values(r.real)));
  const marks = ticks(top * 1.04);
  const max = Math.max(top * 1.04, marks.at(-1)!);
  const at = (v: number) => `${((v / max) * 100).toFixed(2)}%`;
  return (
    <figure className="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {ranges.map((r) => {
          const { p10, p25, p50, p75, p90 } = r.real;
          const median = r.facts.p50!;
          return (
            <li key={r.country} className="grid grid-cols-1 items-center gap-x-5 gap-y-1.5 text-[13px] sm:grid-cols-[13rem_minmax(0,1fr)]">
              <span className="flex items-baseline justify-between gap-3 sm:flex-col sm:items-start sm:gap-0.5">
                <Place code={r.country} name={r.name} />
                <span className="text-fg-muted sm:pl-7">
                  <span className="num font-medium text-fg">{formatFact(median, { per: false })}</span> {PER[median.indicator]}
                </span>
              </span>
              <svg
                role="img"
                aria-label={`${r.name}: mediana de ${formatFact(median)}${r.facts.p25 && r.facts.p75 ? `, metade entre ${formatFact(r.facts.p25, { per: false })} e ${formatFact(r.facts.p75, { per: false })}` : ""}`}
                width="100%"
                height="24"
                className="block"
              >
                {marks.map((m) => (
                  <line key={m} x1={at(m)} x2={at(m)} y1="0" y2="24" strokeWidth="1" className={m === 0 ? "stroke-white/15" : "stroke-white/[0.06]"} />
                ))}
                {p10 !== undefined && p90 !== undefined ? <line x1={at(p10)} x2={at(p90)} y1="12" y2="12" strokeWidth="2" strokeLinecap="round" className="stroke-series-1/45" /> : null}
                {p25 !== undefined && p75 !== undefined ? <rect x={at(p25)} width={at(p75 - p25)} y="8" height="8" rx="4" className="fill-series-1" /> : null}
                <circle cx={at(p50!)} cy="12" r="6" strokeWidth="2" className="fill-fg stroke-ink-900" />
              </svg>
            </li>
          );
        })}
      </ul>
      <div aria-hidden className="grid grid-cols-1 gap-x-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
        <svg width="100%" height="14" className="block overflow-visible sm:col-start-2">
          {marks.map((m, i) => (
            <text key={m} x={at(m)} y="11" textAnchor={i === 0 ? "start" : m / max > 0.94 ? "end" : "middle"} className="num fill-fg-subtle text-[11px]">
              {m === 0 ? "0" : thousands(m)}
            </text>
          ))}
        </svg>
      </div>
      <figcaption className="text-xs leading-relaxed text-fg-subtle">
        Ponto: mediana. Barra: a metade do meio. Linha: de quem ganha mais que 10% até quem ganha mais que 90%. O eixo é anual, em dólares com o mesmo poder de compra em cada país.
      </figcaption>
      <details className="text-[13px]">
        <summary className="inline-flex cursor-pointer rounded-md text-xs text-fg-subtle hover:text-fg">Ver em tabela</summary>
        <div className="scrollbar-thin mt-2 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[620px]">
            <thead className="text-xs text-fg-subtle">
              <tr>
                {["País", "10%", "25%", "Mediana", "75%", "90%", "Mediana na escala"].map((h, i) => (
                  <th key={h} className={`px-3 py-2 font-medium ${i ? "text-right" : "text-left"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line border-t border-line">
              {ranges.map((r) => (
                <tr key={r.country}>
                  <td className="px-3 py-1.5 text-fg">
                    {r.name}, {PER[r.facts.p50!.indicator]}
                  </td>
                  {(["p10", "p25", "p50", "p75", "p90"] as const).map((p) => (
                    <td key={p} className="num px-3 py-1.5 text-right text-fg">
                      {r.facts[p] ? formatFact(r.facts[p], { per: false }) : "–"}
                    </td>
                  ))}
                  <td className="num px-3 py-1.5 text-right text-fg-muted">US$ {formatNumber(r.real.p50!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
