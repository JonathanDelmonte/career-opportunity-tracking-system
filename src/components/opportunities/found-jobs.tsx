import Link from "@/components/ui/link";
import { pluralize } from "@/lib/utils";
import type { JobBreakdown, Slice } from "@/modules/opportunities/breakdown";
import { kindLabel, opportunitiesHref, placeFilterLabel, type JobKind, type OpportunityFilters } from "@/modules/opportunities/filters";
import { areaLabel } from "@/modules/sources/areas";
import { Bar } from "@/components/ui/bar";
import { Panel } from "@/components/ui/layout";

/** Linhas à vista em cada lista. As outras ficam atrás de "Mais 12 lugares". */
const SHOWN = 7;

interface Row {
  key: string;
  label: string;
  count: number;
  href: string;
}

/** Vagas encontradas por tipo, lugar e área. Cada linha abre as vagas dela na lista. */
export function FoundJobs({ jobs, operationId }: { jobs: JobBreakdown & { home: string }; operationId: string | null }) {
  const rows = <K extends string>(slices: Slice<K>[], label: (key: K) => string, filter: (key: K) => Partial<OpportunityFilters>): Row[] =>
    slices.map((s) => ({ key: s.key, label: label(s.key), count: s.count, href: opportunitiesHref({ tab: "all", operationId, ...filter(s.key) }) }));
  const lists = [
    { title: "Por tipo", rest: ["tipo", "tipos"], rows: rows(jobs.kinds, (k: JobKind) => kindLabel(k), (k) => ({ kinds: [k] })).sort((a, b) => b.count - a.count) },
    { title: "Por lugar", rest: ["lugar", "lugares"], rows: rows(jobs.places, (k) => placeFilterLabel(k, jobs.home), (k) => ({ place: k })) },
    { title: "Por área", rest: ["área", "áreas"], rows: rows(jobs.areas, areaLabel, (k) => ({ areas: [k] })) },
  ];
  return (
    <Panel title="Vagas encontradas" description="Sem as descartadas. A que está em mais de um país conta em cada um.">
      {jobs.total ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-7 md:grid-cols-2 xl:grid-cols-3">
          {lists.map((list) => {
            const max = Math.max(...list.rows.map((r) => r.count));
            const hidden = list.rows.slice(SHOWN);
            return (
              <section key={list.title}>
                <h3 className="text-[13px] font-medium text-fg">{list.title}</h3>
                <Rows rows={list.rows.slice(0, SHOWN)} max={max} />
                {hidden.length ? (
                  <details className="group">
                    <summary className="flex min-h-9 cursor-pointer items-center text-[13px] text-fg-subtle hover:text-fg group-open:hidden">
                      Mais {pluralize(hidden.length, list.rest[0]!, list.rest[1]!)}
                    </summary>
                    <Rows rows={hidden} max={max} />
                  </details>
                ) : null}
              </section>
            );
          })}
        </div>
      ) : (
        <p className="text-[13px] text-fg-subtle">Nenhuma vaga encontrada ainda.</p>
      )}
    </Panel>
  );
}

function Rows({ rows, max }: { rows: Row[]; max: number }) {
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.key}>
          <Link href={r.href} className="group/row flex flex-col gap-1.5 py-2">
            <span className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="min-w-0 text-fg-muted group-hover/row:text-fg">{r.label}</span>
              <span className="num text-fg">{r.count.toLocaleString("pt-BR")}</span>
            </span>
            <Bar value={r.count} max={max} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
