import { ChevronDown, ExternalLink } from "lucide-react";
import type { WorkRight, WorkRightStatus, WorkRightsSummary } from "@/modules/eligibility/work-rights";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/dates";
import { WORK_AUTH_BASIS_LABELS } from "@/modules/profiles/labels";
import { nationalityName } from "@/lib/country-search";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Flag, FlagStack } from "@/components/ui/flag";

const STATUS: Record<WorkRightStatus, { label: string; tone: BadgeTone }> = {
  FULL: { label: "Sem visto", tone: "success" },
  CONDITIONAL: { label: "Com condições", tone: "warning" },
  EXPIRED: { label: "Vencida", tone: "neutral" },
};

interface Group {
  key: string;
  title: string;
  /** Uma linha: de onde vem o direito. */
  reason: string;
  badge: { label: string; tone: BadgeTone };
  countries: string[];
  right: WorkRight;
}

/** Visto ou residência informado no perfil: o selo e a explicação dizem qual é, em vez de "Sem visto". */
function declared({ status, authorization, validUntil }: WorkRight): Pick<Group, "badge" | "reason"> | null {
  if (!authorization) return null;
  const kind = WORK_AUTH_BASIS_LABELS[authorization.basis as keyof typeof WORK_AUTH_BASIS_LABELS] ?? "Autorização de trabalho";
  const until = validUntil ? `${status === "EXPIRED" ? "venceu em" : "até"} ${formatDate(validUntil)}` : null;
  return {
    badge: status === "FULL" ? { label: authorization.basis.endsWith("RESIDENCE") ? "Com residência" : "Com visto", tone: "success" } : STATUS[status],
    reason: [kind, until, authorization.restrictions].filter(Boolean).join(", "),
  };
}

const REGION: Partial<Record<WorkRight["basis"], string>> = {
  EU_FREE_MOVEMENT: "União Europeia",
  MERCOSUR_RESIDENCE: "Mercosul e países associados",
};

const listNames = (codes: string[]) => new Intl.ListFormat("pt-BR").format(codes.map((c) => countryName(c)));

/** Junta os países que têm o mesmo direito pela mesma razão. Vistos ficam um a um: cada um tem a sua regra. */
function groupRights({ rights }: WorkRightsSummary): Group[] {
  const groups = new Map<string, WorkRight[]>();
  for (const r of rights) {
    const key = r.basis === "DECLARED_AUTHORIZATION" ? `${r.basis}:${r.countryCode}` : r.basis;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, list]) => {
    const right = list[0]!;
    const countries = list.map((r) => r.countryCode);
    const via = right.viaNationality ? `Pela nacionalidade ${nationalityName(right.viaNationality).toLowerCase()}` : "";
    return {
      key,
      countries,
      right,
      badge: STATUS[right.status],
      title: REGION[right.basis] ?? listNames(countries),
      reason:
        right.basis === "CITIZENSHIP" ? "Como qualquer cidadão do país" : right.basis === "MERCOSUR_RESIDENCE" ? `${via}, pedindo residência antes` : via,
      ...declared(right),
    };
  });
}

/** No celular, o selo fica embaixo do texto em vez de espremê-lo. */
const BADGE_CELL = "flex shrink-0 max-sm:order-last max-sm:basis-full max-sm:pl-[66px]";

const countLabel = (n: number) => (n > 1 ? `${n} países` : null);

/** Versão curta, para a visão geral. */
export function WorkRightsList({ summary }: { summary: WorkRightsSummary }) {
  return (
    <ul className="flex flex-col gap-3.5">
      {groupRights(summary).map((g) => (
        <li key={g.key} className="flex items-center gap-3">
          <span className="flex w-[54px] shrink-0">
            <FlagStack codes={g.countries.slice(0, 3)} size="sm" />
          </span>
          <span className="min-w-0 flex-1 text-sm text-fg">
            {g.title}
            {REGION[g.right.basis] ? <span className="num whitespace-nowrap text-fg-subtle"> · {countLabel(g.countries.length)}</span> : null}
          </span>
          <Badge tone={g.badge.tone}>{g.badge.label}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Onde a pessoa pode trabalhar e por quê. O detalhe legal fica recolhido. */
export function WorkRightsPanel({ summary }: { summary: WorkRightsSummary }) {
  return (
    <div className="surface divide-y divide-line">
      {groupRights(summary).map((g) => {
        const row = (
          <>
            <span className="flex w-[54px] shrink-0">
              <FlagStack codes={g.countries.slice(0, 3)} size="sm" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-fg">
                {g.title}
                {REGION[g.right.basis] ? <span className="num whitespace-nowrap font-normal text-fg-subtle"> · {countLabel(g.countries.length)}</span> : null}
              </span>
              <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{g.reason}</span>
            </span>
            <span className={BADGE_CELL}>
              <Badge tone={g.badge.tone}>{g.badge.label}</Badge>
            </span>
          </>
        );
        const details = REGION[g.right.basis] || g.right.formalities.length || g.right.legalBasis.length;
        if (!details)
          return (
            <div key={g.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 sm:px-5 sm:pr-12">
              {row}
            </div>
          );
        return (
          <details key={g.key} className="group">
            <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl p-4 hover:bg-white/[0.02] sm:px-5">
              {row}
              <ChevronDown className="size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="flex flex-col gap-4 px-4 pb-5 text-[13px] leading-relaxed text-fg-muted sm:px-5">
              {REGION[g.right.basis] ? (
                <ul className="flex flex-wrap gap-x-4 gap-y-2">
                  {g.countries.map((c) => (
                    <li key={c} className="inline-flex items-center gap-2 text-fg">
                      <Flag code={c} size="xs" />
                      {countryName(c)}
                    </li>
                  ))}
                </ul>
              ) : null}
              {g.right.formalities.length ? (
                <div>
                  <p className="font-medium text-fg">O que fazer ao se mudar</p>
                  <ul className="mt-1 list-disc pl-4">
                    {g.right.formalities.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <LegalLinks items={g.right.legalBasis} />
            </div>
          </details>
        );
      })}
      {summary.notCovered.map((n) => (
        <div key={n.countryCode} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-4 sm:px-5 sm:pr-12">
          <span className="flex w-[54px] shrink-0">
            <Flag code={n.countryCode} size="sm" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-fg">{countryName(n.countryCode)}</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-fg-subtle">{n.note}</span>
          </span>
          <span className={BADGE_CELL}>
            <Badge>Precisa de visto</Badge>
          </span>
        </div>
      ))}
    </div>
  );
}

export function LegalLinks({ items }: { items: WorkRight["legalBasis"] }) {
  if (!items.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="text-fg-subtle">Base legal:</span>
      {items.map((l) =>
        l.url ? (
          <a key={l.id} href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline">
            {l.label}
            <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : (
          <span key={l.id}>{l.label}</span>
        ),
      )}
    </p>
  );
}
