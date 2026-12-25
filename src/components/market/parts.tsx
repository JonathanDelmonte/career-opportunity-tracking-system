import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatChange } from "@/modules/market/format";
import { TRUST_LABELS, type Trust, type TrustLevel } from "@/modules/market/reliability";
import { citations, sourceRefs, trustGroups, type SourceRef } from "@/modules/market/sources";
import { EU, type Fact } from "@/modules/market/types";
import { Flag } from "@/components/ui/flag";

/** Peças comuns das telas de mercado. */

export const TH = "px-2 py-2 text-left align-bottom text-xs font-medium text-fg-subtle first:pl-5 last:pr-5 sm:px-3";
export const TD = "px-2 py-2.5 align-top text-[13px] text-fg first:pl-5 last:pr-5 sm:px-3";

const DOT: Record<TrustLevel, string> = { high: "bg-success", medium: "bg-warning", low: "bg-danger" };

const LEVEL: Record<TrustLevel, string> = { high: "alta", medium: "média", low: "baixa" };

export function TrustLabel({ trust, className }: { trust: Trust; className?: string }) {
  return (
    <span title={trust.reasons.join("; ")} className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", DOT[trust.level])} />
      {TRUST_LABELS[trust.level]}
    </span>
  );
}

/** "Confiança alta: BLS (EUA), IBGE · Confiança baixa: Farol". Com um nível só, sem os nomes. */
function TrustSummary({ refs }: { refs: readonly SourceRef[] }) {
  const groups = trustGroups(refs);
  return groups.map((g) => (
    <span key={`${g.worst}-${g.best}`} title={g.reasons.join("; ")} className="inline-flex items-baseline gap-1.5">
      <span aria-hidden className={cn("size-1.5 shrink-0 -translate-y-px rounded-full", DOT[g.worst])} />
      <span>
        Confiança {g.worst === g.best ? LEVEL[g.worst] : `de ${LEVEL[g.worst]} a ${LEVEL[g.best]}`}
        {groups.length > 1 ? `: ${g.providers.join(", ")}` : ""}
      </span>
    </span>
  ));
}

/** "Fontes: OIT (ILOSTAT), 2025; Eurostat, 2022.", com o caminho até o método de cada uma. */
export function Citations({ refs }: { refs: SourceRef[] }) {
  return (
    <>
      {refs.length > 1 ? "Fontes: " : "Fonte: "}
      {refs.map((r, i) => (
        <span key={r.dataset}>
          {i ? "; " : ""}
          <Link href={`/inteligencia/fontes#${r.dataset}`} className="text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg">
            {r.provider}
          </Link>
          , {[r.period, r.sample].filter(Boolean).join(", ")}
        </span>
      ))}
      .
    </>
  );
}

/** Fontes de um quadro: quem publicou, de quando é, sobre quantas respostas e quanto dá para confiar. */
export function SourceLine({ facts, now, note, className }: { facts: readonly Fact[]; now: Date; note?: ReactNode; className?: string }) {
  const all = sourceRefs(facts, now);
  if (!all.length) return null;
  return (
    <div className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs leading-relaxed text-fg-subtle", className)}>
      <p className="min-w-0">
        <Citations refs={citations(all)} /> {note}
      </p>
      <TrustSummary refs={all} />
    </div>
  );
}

/** Mudança com sinal e seta: a cor nunca aparece sozinha. */
export function Change({ value, digits = 0, unit = "%", className }: { value: number; digits?: number; unit?: "%" | "p.p."; className?: string }) {
  const rounded = Number(value.toFixed(digits));
  const Icon = rounded > 0 ? ArrowUpRight : rounded < 0 ? ArrowDownRight : ArrowRight;
  const text = formatChange(value, digits);
  return (
    <span className={cn("num inline-flex items-center gap-0.5 whitespace-nowrap", className)}>
      <Icon aria-hidden className={cn("size-3.5 shrink-0", rounded > 0 ? "text-success" : rounded < 0 ? "text-danger" : "text-fg-subtle")} />
      {unit === "%" ? text : `${text.slice(0, -1)} ${unit}`}
    </span>
  );
}

/** País com bandeira, que leva à página dele. */
export function Place({ code, name, className }: { code: string; name: string; className?: string }) {
  const content = (
    <>
      <Flag code={code} />
      <span className="min-w-0">{name}</span>
    </>
  );
  return code === EU ? (
    <span className={cn("inline-flex items-center gap-2 text-fg", className)}>{content}</span>
  ) : (
    <Link href={`/inteligencia/paises/${code.toLowerCase()}`} className={cn("inline-flex items-center gap-2 text-fg underline-offset-2 hover:underline", className)}>
      {content}
    </Link>
  );
}

/** Links em forma de abas ou filtros, para telas montadas no servidor. */
export function LinkTabs({ label, items, className }: { label: string; items: { href: string; label: string; active: boolean }[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn("scrollbar-thin flex gap-1 overflow-x-auto sm:gap-1.5", className)}>
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          scroll={false}
          aria-current={i.active ? "page" : undefined}
          className={cn(
            "inline-flex h-9 shrink-0 items-center rounded-lg px-3 text-sm whitespace-nowrap transition-colors",
            i.active ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
