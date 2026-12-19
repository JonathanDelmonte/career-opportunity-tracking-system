import { Check, ChevronDown, CircleHelp, CircleX, TriangleAlert } from "lucide-react";
import { CATEGORY_LABELS, type EligibilityResult, type EligibilityStatus, type OpportunityCategory } from "@/modules/eligibility/minors";
import { Badge } from "@/components/ui/badge";
import { LegalLinks } from "./work-rights-panel";

const GROUPS: { status: EligibilityStatus; title: string; icon: typeof Check; tone: string }[] = [
  { status: "CONDITIONAL", title: "Pode, com condições", icon: TriangleAlert, tone: "text-warning" },
  { status: "UNKNOWN", title: "Confira a lei do país", icon: CircleHelp, tone: "text-fg-subtle" },
  { status: "INELIGIBLE", title: "Não pode", icon: CircleX, tone: "text-danger" },
];

function DetailList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="font-medium text-fg">{title}</p>
      <ul className="mt-1 list-disc pl-4">
        {items.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * O que a lei permite na idade da pessoa. O que está liberado vira uma lista curta; só o que tem
 * condição ou proibição ganha linha própria, com a explicação recolhida.
 */
export function EligibilityPanel({ results, priorities }: { results: EligibilityResult[]; priorities: OpportunityCategory[] }) {
  const rank = (c: OpportunityCategory) => (priorities.includes(c) ? priorities.indexOf(c) : priorities.length);
  const sorted = [...results].sort((a, b) => rank(a.category) - rank(b.category));
  const free = sorted.filter((r) => r.status === "ELIGIBLE");
  const notes = [...new Set(free.flatMap((r) => r.conditions))];

  return (
    <div className="flex flex-col gap-6">
      {free.length ? (
        <div>
          <p className="mb-2.5 text-[13px] font-medium text-fg-muted">Liberado</p>
          <ul className="flex flex-wrap gap-2">
            {free.map((r) => (
              <li key={r.category} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-success/[0.09] py-1 pl-2.5 pr-3.5 text-sm text-fg">
                <Check className="size-4 text-success" aria-hidden />
                {CATEGORY_LABELS[r.category]}
              </li>
            ))}
          </ul>
          {notes.length ? <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-fg-subtle">{notes.join(" ")}</p> : null}
        </div>
      ) : null}

      {GROUPS.map(({ status, title, icon: Icon, tone }) => {
        const list = sorted.filter((r) => r.status === status);
        if (!list.length) return null;
        return (
          <div key={status}>
            <p className="mb-2.5 text-[13px] font-medium text-fg-muted">{title}</p>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {list.map((r) => {
                const row = (
                  <>
                    <Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-fg">
                        {CATEGORY_LABELS[r.category]}
                        {priorities.includes(r.category) ? <Badge tone="accent">Recomendado</Badge> : null}
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{r.summary}</span>
                    </span>
                  </>
                );
                return (
                  <li key={r.category}>
                    {r.conditions.length + r.restrictions.length + r.legalBasis.length ? (
                      <details className="group">
                        <summary className="flex cursor-pointer items-start gap-3 rounded-xl px-4 py-3.5 hover:bg-white/[0.02]">
                          {row}
                          <ChevronDown className="mt-0.5 size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
                        </summary>
                        <div className="flex flex-col gap-3 pb-4 pl-11 pr-4 text-[13px] leading-relaxed text-fg-muted">
                          <DetailList title="Condições" items={r.conditions} />
                          <DetailList title="Proibido nesta idade" items={r.restrictions} />
                          <LegalLinks items={r.legalBasis} />
                        </div>
                      </details>
                    ) : (
                      <div className="flex items-start gap-3 px-4 py-3.5">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
