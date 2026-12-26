import Link from "@/components/ui/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonClass } from "./button";

/** Anterior e próxima, com a página atual no meio. Some quando só há uma. */
export function Pagination({ page, pages, total, hrefOf }: { page: number; pages: number; /** "120 vagas" */ total?: string; hrefOf: (page: number) => string }) {
  if (pages < 2) return null;
  return (
    <nav aria-label="Páginas" className="flex items-center justify-between gap-3 text-[13px] text-fg-subtle">
      {page > 1 ? (
        <Link href={hrefOf(page - 1)} className={buttonClass("ghost", "sm")}>
          <ChevronLeft aria-hidden /> Anteriores
        </Link>
      ) : (
        <span />
      )}
      <span className="num">
        Página {page} de {pages}
        {total ? ` · ${total}` : null}
      </span>
      {page < pages ? (
        <Link href={hrefOf(page + 1)} className={buttonClass("ghost", "sm")}>
          Próximas <ChevronRight aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
