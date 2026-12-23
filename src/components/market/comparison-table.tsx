import { cn } from "@/lib/utils";
import { TRUST_LABELS } from "@/modules/market/reliability";
import type { SourceRef } from "@/modules/market/sources";
import type { ReadyCell, ReadyTable, TableColumn } from "@/modules/market/tables";
import { Flag } from "@/components/ui/flag";
import { Citations, Place } from "./parts";

const LONG_TEXT = 100;
const LABEL = "sticky left-0 z-10 bg-ink-900 pl-5 pr-3 text-left align-top sm:w-64 sm:min-w-64";

function CellText({ cell }: { cell: ReadyCell | null }) {
  if (!cell) return <span className="text-fg-subtle">sem dado</span>;
  return (
    <>
      <span className="num block text-fg">{cell.text}</span>
      {cell.detail ? <span className="mt-0.5 block text-xs leading-snug text-fg-subtle">{cell.detail}</span> : null}
      {cell.link ? (
        <a href={cell.link.href} target="_blank" rel="noopener noreferrer" className="mt-0.5 block text-xs leading-snug text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg">
          {cell.link.label}
        </a>
      ) : null}
    </>
  );
}

function Name({ column, links }: { column: TableColumn; links: boolean }) {
  if (!column.code) return column.name;
  if (links) return <Place code={column.code} name={column.name} />;
  return (
    <span className="inline-flex items-center gap-2 text-fg">
      <Flag code={column.code} /> {column.name}
    </span>
  );
}

/** Quadro de números, em geral com um país por coluna. `links`: os nomes levam à página de cada país. */
export function ComparisonTable({ table, caption, links = true }: { table: Pick<ReadyTable, "columns" | "sections">; caption: string; links?: boolean }) {
  const { columns, sections } = table;
  // Dois países cabem na largura de um celular; com mais, a tabela rola para o lado.
  const few = columns.length <= 2;
  const label = cn(LABEL, few ? "w-28 min-w-28" : "w-36 min-w-36");
  const rows = sections.flatMap((s) => s.rows);
  // Coluna de texto corrido, como as regras de um visto, precisa de mais largura que a de números.
  const widths = columns.map((_, i) => (rows.some((r) => (r.cells[i]?.text.length ?? 0) > LONG_TEXT) ? "min-w-72" : few ? "min-w-28 sm:min-w-36" : "min-w-36"));
  const column = "px-3 text-left last:pr-5";
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <caption className="sr-only">{caption}</caption>
        {sections.map((s, n) => (
          <tbody key={s.key}>
            <tr>
              <th scope="colgroup" className={cn(label, "py-3 align-bottom text-sm font-semibold text-fg", n > 0 && "border-t border-line pt-6")}>
                {s.title}
              </th>
              {columns.map((c, i) => (
                <th key={c.name} scope="col" className={cn(column, widths[i], "py-3 align-bottom font-medium", n > 0 && "border-t border-line pt-6")}>
                  <Name column={c} links={links} />
                </th>
              ))}
            </tr>
            {s.rows.map((r) => (
              <tr key={r.key}>
                <th scope="row" className={cn(label, "border-t border-line py-2.5 font-normal")}>
                  <span className="block text-fg">{r.code ? <Name column={{ code: r.code, name: r.label }} links={links} /> : r.label}</span>
                  {r.about ? <span className="mt-0.5 block text-xs leading-snug text-fg-subtle max-sm:hidden">{r.about}</span> : null}
                  {r.trust ? (
                    <span className="mt-1 block text-xs leading-snug text-fg-subtle" title={r.trust.reasons.join("; ")}>
                      {r.providers.join(", ")} · {TRUST_LABELS[r.trust.level].toLowerCase()}
                    </span>
                  ) : null}
                </th>
                {r.cells.map((c, i) => (
                  <td key={columns[i]!.name} className={cn(column, widths[i], "border-t border-line py-2.5 align-top")}>
                    <CellText cell={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Todas as fontes de um quadro grande. A confiança já está em cada linha dele. */
export function TableSources({ sources, className }: { sources: SourceRef[]; className?: string }) {
  if (!sources.length) return null;
  return (
    <p className={cn("text-xs leading-relaxed text-fg-subtle", className)}>
      <Citations refs={sources} />
    </p>
  );
}
