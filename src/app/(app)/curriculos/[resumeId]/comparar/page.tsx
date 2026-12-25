import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ShieldCheck, Sparkles } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { formatUsd, isAiProvider, modelLabel } from "@/modules/ai/catalog";
import type { TailoredReport } from "@/modules/ai/tasks/tailored";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { diffResumeModels, type ResumeDiff } from "@/modules/resumes/compare";
import { buildResumeModel, type ResumeBlock, type ResumeModel } from "@/modules/resumes/model";
import { getResumeForUser, toResumeSource } from "@/modules/resumes/service";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Notice, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Comparar currículos" };

const CHANGE_BADGE = {
  changed: { label: "texto ajustado", tone: "accent" },
  hidden: { label: "oculto na versão da vaga", tone: "warning" },
  added: { label: "incluído", tone: "blue" },
} as const;

function Outline({ model, diff, side }: { model: ResumeModel; diff: ResumeDiff; side: "base" | "tailored" }) {
  const mark = (id: string) => {
    const c = diff.entries[id];
    if (!c) return null;
    if (side === "base" && c !== "hidden") return null;
    if (side === "tailored" && c === "hidden") return null;
    return <Badge tone={CHANGE_BADGE[c].tone}>{CHANGE_BADGE[c].label}</Badge>;
  };
  return (
    <div className="flex flex-col gap-5 text-[13px] leading-relaxed">
      <div>
        <p className="text-base font-semibold text-fg">{model.name}</p>
        {model.headline ? (
          <p className="text-fg-muted">
            {model.headline} {side === "tailored" && diff.headlineChanged ? <Badge tone="accent">ajustado</Badge> : null}
          </p>
        ) : null}
      </div>
      {model.blocks.map((b: ResumeBlock) => {
        const onlyTailored = diff.sectionsOnlyInTailored.includes(b.key);
        return (
          <section key={b.key} className="flex flex-col gap-2">
            <h3 className="flex flex-wrap items-center gap-2 border-b border-line pb-1 text-xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">
              {b.title}
              {side === "tailored" && diff.reordered.includes(b.key) ? <Badge tone="accent">ordem ajustada</Badge> : null}
              {side === "tailored" && b.kind === "text" && diff.summaryChanged ? <Badge tone="accent">{onlyTailored ? "novo" : "reescrito"}</Badge> : null}
              {side === "tailored" && b.kind === "skills" && diff.skillsChanged ? (
                <Badge tone="accent">{onlyTailored ? "só nesta versão" : "ordem ou grupos ajustados"}</Badge>
              ) : null}
              {side === "tailored" && onlyTailored && b.kind !== "text" && b.kind !== "skills" && b.kind !== "entries" ? <Badge tone="blue">só nesta versão</Badge> : null}
              {side === "base" && diff.sectionsOnlyInBase.includes(b.key) && b.kind !== "entries" ? <Badge tone="warning">fora da versão da vaga</Badge> : null}
            </h3>
            {b.kind === "text" ? <p className="whitespace-pre-line text-fg-muted">{b.text}</p> : null}
            {b.kind === "skills"
              ? b.groups.map((g, i) => (
                  <p key={i} className="text-fg-muted">
                    {g.label ? <span className="text-fg">{g.label}: </span> : null}
                    {g.items.join(", ")}
                  </p>
                ))
              : null}
            {b.kind === "languages" ? <p className="text-fg-muted">{b.items.map((i) => `${i.name} (${i.level})`).join(", ")}</p> : null}
            {b.kind === "entries"
              ? b.entries.map((e) => (
                  <article key={e.id} className="flex flex-col gap-0.5">
                    <p className="flex flex-wrap items-center gap-2 text-fg">
                      <span className="font-medium">{e.subtitle ? `${e.title} — ${e.subtitle}` : e.title}</span>
                      {mark(e.id)}
                    </p>
                    {e.org || e.period ? <p className="text-xs text-fg-subtle">{[e.org, e.client, e.period].filter(Boolean).join(" · ")}</p> : null}
                    {e.text ? <p className="text-fg-muted">{e.text}</p> : null}
                    {e.bullets.length ? (
                      <ul className="list-disc pl-5 text-fg-muted">
                        {e.bullets.map((bl, i) => (
                          <li key={i}>{bl}</li>
                        ))}
                      </ul>
                    ) : null}
                  </article>
                ))
              : null}
          </section>
        );
      })}
    </div>
  );
}

export default async function CompareResumePage({ params }: { params: Promise<{ resumeId: string }> }) {
  const { resumeId } = await params;
  const user = await requireUser();
  let resume;
  try {
    resume = await getResumeForUser(user.id, resumeId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  if (resume.kind === "MASTER") notFound();
  const base =
    (resume.baseResumeId
      ? await prisma.resume.findFirst({
          where: { id: resume.baseResumeId, profileId: resume.profileId },
        })
      : null) ??
    (await prisma.resume.findFirst({
      where: { profileId: resume.profileId, kind: "MASTER" },
      orderBy: { createdAt: "asc" },
    }));
  if (!base) notFound();

  const profile = await loadProfileAggregate(user.id, resume.profileId);
  const source = toResumeSource(profile);
  // Mesma língua nas duas colunas: a original é montada no idioma da personalizada.
  const before = buildResumeModel(source, base.config, resume.language);
  const after = buildResumeModel(source, resume.config, resume.language);
  const diff = diffResumeModels(before, after);
  const report = (resume.aiReport ?? null) as TailoredReport | null;
  const match = resume.matchId
    ? await prisma.opportunityMatch.findFirst({
        where: { id: resume.matchId, profileId: resume.profileId },
        select: {
          id: true,
          opportunity: { select: { title: true, company: true } },
        },
      })
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href={match ? `/oportunidades/${match.id}` : "/curriculos"}
          className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg"
        >
          <ChevronLeft className="size-4" aria-hidden /> {match ? `${match.opportunity.title}${match.opportunity.company ? ` · ${match.opportunity.company}` : ""}` : "Currículos"}
        </Link>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-fg">Comparar com o original</h1>
            <p className="mt-1.5 text-sm text-fg-muted">
              {resume.title} × {base.title}
            </p>
          </div>
          <Link href={`/curriculos/${resume.id}`} className={buttonClass("secondary", "md", "shrink-0")}>
            Abrir para editar e baixar
          </Link>
        </div>
      </div>

      <Notice tone="success" icon={<ShieldCheck />}>
        O currículo original não foi alterado: esta versão é separada e pode ser editada à vontade. As duas colunas usam os dados atuais do perfil; mudam só a ordem, o que aparece
        e os textos ajustados para a vaga.
      </Notice>

      {report ? (
        <Panel title="O que a IA fez" description="Ajustes pedidos para a vaga, conferidos contra o perfil antes de salvar.">
          <div className="flex flex-col gap-4 text-[13px] leading-relaxed">
            {report.changes.length ? (
              <ul className="flex flex-col gap-1 text-fg-muted">
                {report.changes.map((c, i) => (
                  <li key={i} className="flex gap-2">
                    <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden /> <span>{c}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {report.removed.length ? (
              <div>
                <p className="font-medium text-fg">
                  O verificador removeu {report.removed.length} {report.removed.length === 1 ? "trecho" : "trechos"} sem base no perfil
                </p>
                <ul className="mt-1 flex flex-col gap-2">
                  {report.removed.map((r, i) => (
                    <li key={i} className="rounded-lg border border-line px-3 py-2">
                      <p className="text-fg-muted line-through decoration-danger/60">{r.text}</p>
                      <p className="text-xs text-fg-subtle">
                        {r.where} · {r.reasons.join("; ")}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="text-fg-muted">O verificador não precisou remover nada: todas as frases têm base no perfil.</p>
            )}
            <p className="text-xs text-fg-subtle">
              Gerado em {formatDateTime(new Date(report.createdAt))} por {isAiProvider(report.provider) ? modelLabel(report.provider, report.model) : report.model} ·{" "}
              {report.free ? "plano gratuito" : formatUsd(report.costMicroUsd)}
            </p>
          </div>
        </Panel>
      ) : null}

      <p className="text-[13px] text-fg-muted">
        {diff.total ? `${diff.total} ${diff.total === 1 ? "diferença marcada" : "diferenças marcadas"} na coluna da direita.` : "Nenhuma diferença entre as duas versões."}
      </p>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel title="Original" description={base.title}>
          <Outline model={before} diff={diff} side="base" />
        </Panel>
        <Panel title="Personalizado para a vaga" description={resume.title} className="border-accent/30">
          <Outline model={after} diff={diff} side="tailored" />
        </Panel>
      </div>
    </div>
  );
}
