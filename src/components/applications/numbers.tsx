import { ChartColumn } from "lucide-react";
import type { ApplicationStats } from "@/modules/applications/stats";
import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { sourceName } from "@/modules/opportunities/present";
import { EmptyState, Panel } from "@/components/ui/layout";
import { WeeklyChart, type WeekView } from "./charts";

const day = (d: Date, timeZone: string, month = true) => new Intl.DateTimeFormat("pt-BR", { day: "numeric", ...(month ? { month: "short" } : {}), timeZone }).format(d);

function weekViews(stats: ApplicationStats, timeZone: string): WeekView[] {
  return stats.weeks.map((w) => {
    const first = zonedParts(w.start, timeZone);
    const last = addDays(first, 6);
    const end = zonedTimeToUtc(last, 0, timeZone);
    return { label: day(w.start, timeZone), range: `${day(w.start, timeZone, last.month !== first.month)} a ${day(end, timeZone)}`, sent: w.sent, interviews: w.interviews };
  });
}

/** Barra com a base reta e a ponta arredondada; `part` destaca uma parcela do total. */
function Bar({ value, part, max, label }: { value: number; part?: number; max: number; label: string }) {
  const width = max ? (value / max) * 100 : 0;
  const highlighted = part === undefined ? width : max ? (part / max) * 100 : 0;
  return (
    <svg role="img" aria-label={label} width="100%" height="8" className="block">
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

const th = "px-1.5 py-2 text-xs font-medium text-fg-subtle first:pl-5 last:pr-5 sm:px-3";
const td = "px-1.5 py-2.5 first:pl-5 last:pr-5 sm:px-3";

/** Números e gráficos das candidaturas do perfil (ou de uma operação). Só contagens reais. */
export function Numbers({ stats, timeZone }: { stats: ApplicationStats; timeZone: string }) {
  const mostFound = Math.max(...stats.sources.map((s) => s.found), 1);
  const mostScored = Math.max(...stats.scores.map((s) => s.found), 1);
  return (
    <div className="flex flex-col gap-6">
      <Panel title="Candidaturas por semana" description="Envios e entrevistas nas últimas 12 semanas.">
        {stats.weeks.some((w) => w.sent || w.interviews) ? (
          <WeeklyChart weeks={weekViews(stats, timeZone)} />
        ) : (
          <EmptyState icon={<ChartColumn />} title="Nenhum envio nas últimas 12 semanas" description="O gráfico começa no primeiro envio registrado." className="py-8" />
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title="Fontes com mais resultado" description="De onde vieram as vagas e o que cada fonte rendeu." bodyClassName="p-0">
          {stats.sources.length ? (
            <div className="scrollbar-thin overflow-x-auto">
              <table className="w-full text-left text-[13px] sm:min-w-[440px]">
                <thead>
                  <tr>
                    <th className={th}>Fonte</th>
                    <th className={`${th} w-1/3 max-sm:hidden`}>Vagas</th>
                    <th className={`${th} text-right`}>Enviadas</th>
                    <th className={`${th} text-right`}>Respostas</th>
                    <th className={`${th} text-right`}>Entrevistas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {stats.sources.map((s) => (
                    <tr key={s.source}>
                      <td className={`${td} text-fg`}>
                        {sourceName(s.source)}
                        <span className="num mt-0.5 block text-xs text-fg-subtle sm:hidden">
                          {s.found.toLocaleString("pt-BR")} {s.found === 1 ? "vaga" : "vagas"}
                        </span>
                      </td>
                      <td className={`${td} max-sm:hidden`}>
                        <span className="grid grid-cols-[2.75rem_1fr] items-center gap-2">
                          <span className="num text-right text-fg">{s.found.toLocaleString("pt-BR")}</span>
                          <Bar value={s.found} max={mostFound} label={`${s.found} vagas`} />
                        </span>
                      </td>
                      <td className={`${td} num text-right text-fg`}>{s.sent}</td>
                      <td className={`${td} num text-right text-fg`}>{s.responded}</td>
                      <td className={`${td} num text-right text-fg`}>{s.interviews}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-4 text-[13px] text-fg-subtle">Nenhuma vaga encontrada ainda.</p>
          )}
        </Panel>

        <Panel
          title="Compatibilidade"
          description={stats.averageScore === null ? "Notas da análise com IA." : `Nota média das vagas em que você se candidatou: ${stats.averageScore}%.`}
        >
          {stats.analyzed ? (
            <div className="flex flex-col gap-3">
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-2.5 rounded-[3px] bg-series-1" /> Você se candidatou
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="size-2.5 rounded-[3px] bg-white/15" /> Outras analisadas
                </span>
              </p>
              <ul className="flex flex-col gap-3">
                {stats.scores.map((s) => (
                  <li key={s.key} className="flex flex-col gap-1.5">
                    <p className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="text-fg">{s.label}</span>
                      <span className="num text-xs text-fg-subtle">
                        <span className="text-fg">{s.applied}</span> de {s.found}
                      </span>
                    </p>
                    <Bar value={s.found} part={s.applied} max={mostScored} label={`Nota ${s.label}: ${s.applied} candidaturas em ${s.found} vagas analisadas`} />
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[13px] text-fg-subtle">Nenhuma vaga analisada ainda. A nota aparece depois da análise com IA na página da vaga.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
