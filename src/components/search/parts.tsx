import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ChevronRight, ExternalLink, X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/** Pedaços das telas de busca, os mesmos em vagas e em eventos. */

/** Frases prontas, que mostram o que dá para dizer de uma vez. */
export function Examples({ items }: { items: { phrase: string; href: string }[] }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-fg-subtle">
      Experimente:
      {items.map(({ phrase, href }) => (
        <Link key={phrase} href={href} className="rounded-full border border-line-strong px-3 py-1 text-fg-muted hover:border-white/25 hover:text-fg">
          {phrase}
        </Link>
      ))}
    </p>
  );
}

/** O que a frase dizia e a busca não sabe procurar. */
export function LeftOut({ parts }: { parts: string[] }) {
  return parts.length ? <p className="text-[13px] text-fg-subtle">Ficou de fora da busca: {parts.map((x) => `“${x}”`).join(", ")}.</p> : null;
}

export interface ActiveFilter {
  label: string;
  /** A mesma busca sem este filtro. */
  href: string;
}

/** Filtros em vigor, cada um com o jeito de tirá-lo. */
export function ActiveFilters({ filters, clearHref }: { filters: ActiveFilter[]; clearHref: string }) {
  if (!filters.length) return null;
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label="Filtros em vigor">
      {filters.map((f, i) => (
        <li key={`${i}-${f.label}`}>
          <Link
            href={f.href}
            aria-label={`Tirar o filtro ${f.label}`}
            className="group inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-ink-850 pl-3 pr-2 text-[13px] text-fg-muted hover:border-white/25 hover:text-fg"
          >
            {f.label}
            <X className="size-3.5 text-fg-subtle group-hover:text-fg" aria-hidden />
          </Link>
        </li>
      ))}
      {filters.length > 1 ? (
        <li>
          <Link href={clearHref} className="inline-flex h-8 items-center px-2 text-[13px] text-fg-subtle hover:text-fg">
            Limpar
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

export interface NearbyRow {
  label: string;
  detail: string | null;
  /** "12 vagas" */
  count: string;
  href: string;
}

/** Buscas parecidas que acham mais. */
export function NearbyList({ rows }: { rows: NearbyRow[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h2 className="border-t border-line bg-white/[0.02] px-4 py-2 text-xs font-medium text-fg-muted sm:px-5">Perto desta busca</h2>
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <li key={r.label}>
            <Link href={r.href} className="group flex min-h-11 items-center gap-3 px-4 py-2.5 text-sm hover:bg-white/[0.02] sm:px-5">
              <span className="min-w-0 flex-1 text-fg">
                {r.label}
                {r.detail ? <span className="text-[13px] text-fg-subtle"> · {r.detail}</span> : null}
              </span>
              <span className="num shrink-0 text-[13px] text-fg-muted">{r.count}</span>
              <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

interface OutsideLink {
  label: string;
  href: string;
}

function OutsideList({ items, name }: { items: OutsideLink[]; name: string }) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label={name}>
      {items.map((s) => (
        <li key={s.label}>
          <a href={s.href} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("secondary", "sm")}>
            {s.label} <ExternalLink className="text-fg-subtle" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
}

/** A mesma busca em sites que o Farol não consulta: a pessoa abre cada um. `indexed` passa pelo Google. */
export function OutboundLinks({ items, indexed = [], children }: { items: OutsideLink[]; indexed?: OutsideLink[]; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 px-5 py-4">
      <h3 className="text-sm font-medium text-fg">A mesma busca em outros sites</h3>
      <OutsideList items={items} name="Direto no site" />
      {indexed.length ? (
        <>
          <p className="mt-1.5 text-[13px] text-fg-muted">Pelo Google, só nas páginas destes sites:</p>
          <OutsideList items={indexed} name="Pelo Google" />
        </>
      ) : null}
      <p className="text-[13px] leading-relaxed text-fg-subtle">{children}</p>
    </div>
  );
}
