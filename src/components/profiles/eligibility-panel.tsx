import { ChevronDown, Scale, ExternalLink, UserCheck } from "lucide-react";
import type { EligibilityResult, EligibilityStatus, OpportunityCategory } from "@/modules/eligibility/minors";
import { CATEGORY_LABELS } from "@/modules/eligibility/minors";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STATUS: Record<EligibilityStatus, { label: string; tone: BadgeTone }> = {
  ELIGIBLE: { label: "Elegível", tone: "success" },
  CONDITIONAL: { label: "Com condições", tone: "warning" },
  INELIGIBLE: { label: "Não permitido", tone: "danger" },
  UNKNOWN: { label: "Verificar", tone: "neutral" },
};

export function EligibilityList({ results, priorities }: { results: EligibilityResult[]; priorities: OpportunityCategory[] }) {
  const order = (c: OpportunityCategory) => {
    const i = priorities.indexOf(c);
    return i === -1 ? 100 : i;
  };
  const sorted = [...results].sort((a, b) => order(a.category) - order(b.category));
  return (
    <ul className="divide-y divide-line">
      {sorted.map((r) => {
        const s = STATUS[r.status];
        const hasDetails = r.conditions.length + r.restrictions.length + r.legalBasis.length > 0;
        return (
          <li key={r.category}>
            <details className="group">
              <summary
                className={cn(
                  "flex items-center gap-3 py-2.5",
                  hasDetails ? "cursor-pointer" : "cursor-default",
                )}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-fg">{CATEGORY_LABELS[r.category]}</span>
                    {priorities.includes(r.category) ? <Badge tone="accent">Prioridade</Badge> : null}
                    {r.needsGuardian ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-fg-subtle">
                        <UserCheck className="size-3" aria-hidden /> responsável
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-xs text-fg-subtle leading-relaxed">{r.summary}</span>
                </span>
                <Badge tone={s.tone}>{s.label}</Badge>
                {hasDetails ? <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden /> : <span className="w-4" />}
              </summary>
              {hasDetails ? (
                <div className="mb-3 ml-0 rounded-lg border border-line bg-ink-850/60 p-3 text-xs leading-relaxed text-fg-muted">
                  {r.conditions.length ? (
                    <>
                      <p className="mb-1 font-medium text-fg">Condições</p>
                      <ul className="mb-2 list-disc pl-4">
                        {r.conditions.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {r.restrictions.length ? (
                    <>
                      <p className="mb-1 font-medium text-fg">Restrições</p>
                      <ul className="mb-2 list-disc pl-4">
                        {r.restrictions.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {r.legalBasis.length ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Scale className="size-3.5 text-fg-subtle" aria-hidden />
                      {r.legalBasis.map((l) =>
                        l.url ? (
                          <a key={l.id} href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-accent hover:underline">
                            {l.label}
                            <ExternalLink className="size-3" aria-hidden />
                          </a>
                        ) : (
                          <span key={l.id}>{l.label}</span>
                        ),
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </details>
          </li>
        );
      })}
    </ul>
  );
}
