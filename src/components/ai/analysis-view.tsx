import { Check, CircleAlert, Minus, TriangleAlert } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import type { AnalysisView } from "@/modules/ai/analysis/service";
import { RECOMMENDATION_HELP, RECOMMENDATION_LABELS, SENIORITY_LABELS, STATUS_LABELS, type Recommendation, type ReqStatus } from "@/modules/ai/analysis/scoring";
import { formatUsd, isAiProvider, modelLabel } from "@/modules/ai/catalog";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Notice } from "@/components/ui/layout";
import { Meter } from "@/components/ui/meter";
import { ProgressRing } from "@/components/ui/progress-ring";

const RECOMMENDATION_TONES: Record<Recommendation, BadgeTone> = { STRONG: "success", GOOD: "accent", PARTIAL: "warning", WEAK: "danger", NOT_RECOMMENDED: "danger" };
const STATUS_TONES: Record<ReqStatus, BadgeTone> = { met: "success", partial: "blue", learning: "warning", missing: "danger" };
const KIND_LABELS: Record<string, string> = {
  skill: "competência",
  experience: "experiência",
  education: "formação",
  language: "idioma",
  certification: "certificação",
  other: "outro",
};
const REF_LABELS: Record<string, string> = {
  skill: "Competência",
  experience: "Experiência",
  project: "Projeto",
  education: "Formação",
  certification: "Certificação",
  language: "Idioma",
};
const PROVIDER_SHORT: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", groq: "Groq", openrouter: "OpenRouter" };

const modelName = (provider: string, model: string) => (isAiProvider(provider) ? modelLabel(provider, model) : model);

export function AnalysisResult({ analysis }: { analysis: AnalysisView }) {
  const a = analysis;
  const ex = a.extraction;
  const required = a.requirements.filter((r) => r.importance === "required");
  const preferred = a.requirements.filter((r) => r.importance === "preferred");
  const served = (ex.servedModels ?? []).filter((m) => m !== a.model);

  return (
    <div className="flex flex-col gap-6">
      {a.stale ? (
        <Notice tone="warning" icon={<TriangleAlert />} title="Análise desatualizada">
          O perfil, o anúncio ou a elegibilidade mudaram depois desta análise. Peça uma nova para a nota refletir os dados atuais.
        </Notice>
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <ProgressRing value={a.score} label={`Compatibilidade: ${a.score} de 100`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={RECOMMENDATION_TONES[a.recommendation]}>{RECOMMENDATION_LABELS[a.recommendation]}</Badge>
            {ex.lowData ? <Badge tone="warning">Poucos dados no anúncio</Badge> : null}
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">{RECOMMENDATION_HELP[a.recommendation]}</p>
          {ex.summary ? <p className="mt-2 text-sm leading-relaxed text-fg">{ex.summary}</p> : null}
          <p className="mt-1 text-xs text-fg-subtle">
            {ex.role ? `Cargo: ${ex.role}` : null}
            {ex.seniority && ex.seniority !== "unspecified" ? `${ex.role ? " · " : ""}Nível: ${(SENIORITY_LABELS as Record<string, string>)[ex.seniority] ?? ex.seniority}` : null}
            {ex.minYearsExperience > 0 ? ` · pede ${ex.minYearsExperience} ${ex.minYearsExperience === 1 ? "ano" : "anos"} de experiência` : null}
          </p>
        </div>
      </div>

      <section aria-labelledby={`criteria-${a.id}`} className="flex flex-col gap-3">
        <h3 id={`criteria-${a.id}`} className="text-[13px] font-semibold text-fg">
          Como a nota foi calculada
        </h3>
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
          {a.criteria.map((c) => (
            <li key={c.key} className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[13px] font-medium text-fg">{c.label}</span>
                <span className="num text-xs text-fg-subtle">
                  {c.credit === null ? "fora da conta (sem dados)" : `${c.points.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de ${c.effectiveWeight.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} pontos`}
                </span>
              </div>
              {c.credit !== null ? <Meter value={c.credit * 100} label={`${c.label}: ${Math.round(c.credit * 100)}%`} tone={c.credit >= 0.75 ? "success" : c.credit >= 0.4 ? "accent" : "warning"} /> : null}
              <p className="text-[13px] leading-relaxed text-fg-muted">{c.detail}</p>
              {c.items.length ? (
                <ul className="list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-fg-subtle">
                  {c.items.map((it, i) => (
                    <li key={i}>{it}</li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="text-xs text-fg-subtle">
          Pesos: obrigatórios 35, desejáveis 15, experiência 15, idiomas 15, formação 10, preferências 10. Critério sem dados no anúncio sai da conta e os demais são
          redistribuídos. A nota é calculada pelo Farol a partir da leitura da IA, conferida item a item com o perfil.
        </p>
      </section>

      {a.reasons.for.length || a.reasons.against.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <h3 className="text-[13px] font-semibold text-fg">A favor</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-[13px] leading-relaxed text-fg-muted">
              {a.reasons.for.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
              {!a.reasons.for.length ? <li className="text-fg-subtle">Nenhum ponto forte claro.</li> : null}
            </ul>
          </div>
          <div>
            <h3 className="text-[13px] font-semibold text-fg">Contra</h3>
            <ul className="mt-2 flex flex-col gap-1.5 text-[13px] leading-relaxed text-fg-muted">
              {a.reasons.against.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <Minus className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
              {!a.reasons.against.length ? <li className="text-fg-subtle">Nenhum ponto fraco claro.</li> : null}
            </ul>
          </div>
        </div>
      ) : null}

      {[
        { title: "Requisitos obrigatórios", list: required },
        { title: "Requisitos desejáveis", list: preferred },
      ].map((group) =>
        group.list.length ? (
          <section key={group.title} className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-fg">
              {group.title} <span className="font-normal text-fg-subtle">({group.list.length})</span>
            </h3>
            <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
              {group.list.map((r, i) => (
                <li key={i} className="flex flex-col gap-1.5 px-4 py-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <Badge tone={STATUS_TONES[r.status]}>{STATUS_LABELS[r.status]}</Badge>
                    <span className="min-w-0 flex-1 text-[13px] text-fg">{r.text}</span>
                    <span className="text-xs text-fg-subtle">{KIND_LABELS[r.kind] ?? r.kind}</span>
                  </div>
                  {r.evidence.length ? (
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-fg-subtle">
                      Evidências:
                      {r.evidence.map((e) => (
                        <span key={e.alias} className="rounded-md border border-line-strong px-1.5 py-px text-fg-muted">
                          {REF_LABELS[e.kind] ?? e.kind}: {e.label}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {r.note ? <p className="text-xs leading-relaxed text-fg-muted">{r.note}</p> : null}
                  {r.adjustments.map((adj, j) => (
                    <p key={j} className="flex gap-1.5 text-xs leading-relaxed text-fg-subtle">
                      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden /> {adj}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}

      {ex.attention.length ? (
        <Notice icon={<CircleAlert />} title="Pontos de atenção do anúncio">
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {ex.attention.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </Notice>
      ) : null}

      <p className="border-t border-line pt-3 text-xs text-fg-subtle">
        Analisada em {formatDateTime(a.createdAt)} por {PROVIDER_SHORT[a.provider] ?? a.provider} · {modelName(a.provider, a.model)}
        {served.length ? ` (respondeu: ${served.map((m) => modelName(a.provider, m)).join(", ")})` : ""}
        {typeof ex.costMicroUsd === "number" ? ` · ${ex.free ? "plano gratuito" : formatUsd(ex.costMicroUsd)}` : ""}. A IA lê o anúncio; nada do que ela diz entra no
        perfil, e o que não está no perfil nunca conta como atendido.
      </p>
    </div>
  );
}
