import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ExternalLink } from "lucide-react";
import { formatRelative } from "@/lib/dates";
import { RECOMMENDATION_LABELS, type Recommendation } from "@/modules/ai/analysis/scoring";
import type { EligibilityStatus } from "@/modules/eligibility/minors";
import { attributionFor, contractAndLevel, ELIGIBILITY_LABELS, ELIGIBILITY_TONES, formatSalary, placeLabel, publishedAgo, sourceName } from "@/modules/opportunities/present";
import type { CardPosting } from "@/modules/opportunities/service";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const SCORE_TONES: Record<string, BadgeTone> = { STRONG: "success", GOOD: "accent", PARTIAL: "warning", WEAK: "danger", NOT_RECOMMENDED: "danger" };
const TITLE = "block break-words text-[15px] font-semibold leading-snug text-fg hover:text-accent";

/** Uma vaga numa lista: a mesma apresentação nas Oportunidades e na pesquisa avulsa. */
export function PostingCard({
  posting: o,
  matchId,
  eligibility,
  score = null,
  unseen = false,
  foundAt,
  foundVia = [],
  now,
  children,
}: {
  posting: CardPosting;
  /** Resultado do perfil. Sem ele, o título abre o anúncio no site de origem. */
  matchId: string | null;
  eligibility: { status: EligibilityStatus; summary: string | null };
  /** Nota da análise de IA. */
  score?: { value: number; recommendation: string } | null;
  unseen?: boolean;
  foundAt: Date;
  /** Fontes que trouxeram esta vaga. */
  foundVia?: readonly string[];
  now: Date;
  /** Ações do cartão. */
  children: ReactNode;
}) {
  const { contract, level } = contractAndLevel(o);
  const meta = [contract, level, formatSalary(o)].filter(Boolean);
  const attribution = attributionFor(o);
  const others = foundVia.filter((v) => v !== o.source);
  return (
    <li className="surface flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        {unseen ? <span className="mt-2 size-2 shrink-0 rounded-full bg-accent" aria-label="Não vista" /> : null}
        <div className="min-w-0 flex-1">
          {matchId ? (
            <Link href={`/oportunidades/${matchId}`} className={TITLE}>
              {o.title}
            </Link>
          ) : (
            <a href={o.url} target="_blank" rel="noopener noreferrer" className={TITLE}>
              {o.title} <ExternalLink className="inline size-3.5 align-[-2px] text-fg-subtle" aria-label="(abre em outra aba)" />
            </a>
          )}
          <p className="mt-0.5 text-[13px] text-fg-muted">
            {o.company ?? "Empresa não informada"} · {placeLabel(o)}
          </p>
          {meta.length ? <p className="mt-0.5 text-xs text-fg-subtle">{meta.join(" · ")}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <Badge tone={ELIGIBILITY_TONES[eligibility.status]}>{ELIGIBILITY_LABELS[eligibility.status]}</Badge>
          {score ? (
            <Badge tone={SCORE_TONES[score.recommendation] ?? "neutral"}>
              <span className="num">{score.value}%</span> · {RECOMMENDATION_LABELS[score.recommendation as Recommendation] ?? "Analisada"}
            </Badge>
          ) : null}
        </div>
      </div>
      {eligibility.summary ? <p className="text-[13px] leading-snug text-fg-muted">{eligibility.summary}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-subtle">
          <span>{o.postedAt ? `Publicada ${publishedAgo(o.postedAt, now)}` : `Encontrada ${formatRelative(foundAt, now)}`}</span>
          <span aria-hidden>·</span>
          {attribution.href ? (
            <a href={attribution.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-fg">
              {attribution.text} <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : (
            <span>{attribution.text}</span>
          )}
          {others.length ? <span>· também em {others.map(sourceName).join(", ")}</span> : null}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">{children}</div>
      </div>
    </li>
  );
}
