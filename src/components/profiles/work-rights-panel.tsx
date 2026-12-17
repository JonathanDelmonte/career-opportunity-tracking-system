import { ExternalLink, Ban } from "lucide-react";
import type { WorkRight, WorkRightsSummary } from "@/modules/eligibility/work-rights";
import { countryName } from "@/lib/countries";
import { Badge } from "@/components/ui/badge";

const BASIS_TITLE: Record<WorkRight["basis"], string> = {
  CITIZENSHIP: "Cidadania",
  EU_FREE_MOVEMENT: "União Europeia — livre circulação",
  EEA_AGREEMENT: "Espaço Econômico Europeu",
  SWISS_AGREEMENT: "Suíça — acordo de livre circulação",
  MERCOSUR_RESIDENCE: "Mercosul — acordo de residência",
  DECLARED_AUTHORIZATION: "Autorizações declaradas",
};

export function WorkRightsPanel({ summary }: { summary: WorkRightsSummary }) {
  const groups = new Map<WorkRight["basis"], WorkRight[]>();
  for (const r of summary.rights) groups.set(r.basis, [...(groups.get(r.basis) ?? []), r]);

  if (!summary.rights.length) {
    return <p className="text-[13px] text-fg-subtle">Cadastre nacionalidades para calcular onde este perfil pode trabalhar.</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      {[...groups.entries()].map(([basis, rights]) => {
        const first = rights[0]!;
        const many = rights.length > 3;
        return (
          <div key={basis}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-fg">{BASIS_TITLE[basis]}</p>
              <Badge tone={first.status === "FULL" ? "success" : first.status === "CONDITIONAL" ? "warning" : "neutral"}>
                {first.status === "FULL" ? "Direito pleno" : first.status === "CONDITIONAL" ? "Condicional" : "Expirada"}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">
              {many ? `${rights.length} países` : rights.map((r) => countryName(r.countryCode)).join(", ")}
              {first.viaNationality && basis !== "CITIZENSHIP" ? ` · via cidadania ${countryName(first.viaNationality)}` : ""}
            </p>
            {many ? (
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-fg-subtle hover:text-fg-muted">Ver países</summary>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">{rights.map((r) => countryName(r.countryCode)).join(", ")}</p>
              </details>
            ) : null}
            {basis === "DECLARED_AUTHORIZATION"
              ? rights.map((r) => (
                  <p key={r.countryCode} className="mt-1 text-xs text-fg-subtle">
                    {countryName(r.countryCode)}: {r.explanation}
                  </p>
                ))
              : null}
            {first.formalities.length ? (
              <ul className="mt-1.5 list-disc pl-4 text-xs leading-relaxed text-fg-subtle">
                {first.formalities.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            ) : null}
            {first.legalBasis.length ? (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                {first.legalBasis.map((l) =>
                  l.url ? (
                    <a key={l.id} href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-[11px] text-accent hover:underline">
                      {l.label}
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  ) : null,
                )}
              </div>
            ) : null}
          </div>
        );
      })}
      {summary.notCovered.map((n) => (
        <div key={n.countryCode} className="flex gap-2 rounded-lg border border-line bg-ink-850/60 p-3">
          <Ban className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" aria-hidden />
          <p className="text-xs leading-relaxed text-fg-muted">
            <span className="font-medium text-fg">{countryName(n.countryCode)}:</span> {n.note}
          </p>
        </div>
      ))}
      {summary.euCitizen ? (
        <p className="text-[11px] leading-relaxed text-fg-subtle">
          Cidadania europeia garante o direito de trabalhar, não o domínio do idioma local — a exigência de idioma de cada vaga é avaliada à
          parte.
        </p>
      ) : null}
    </div>
  );
}
