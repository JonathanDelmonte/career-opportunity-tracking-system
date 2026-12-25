import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { CheckCircle2, FileText, Upload } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { exportUrl } from "@/modules/resumes/export-url";
import { buildResumeModel } from "@/modules/resumes/model";
import { listResumesForUser, toResumeSource } from "@/modules/resumes/service";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { profileNames } from "@/modules/profiles/naming";
import { RESUME_LOCALES } from "@/lib/languages";
import { formatRelative } from "@/lib/dates";
import { pluralize } from "@/lib/utils";
import { PageHeader, EmptyState, Notice } from "@/components/ui/layout";
import { Badge } from "@/components/ui/badge";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";
import { EmptyProfile } from "@/components/resumes/empty-profile";
import { NewResume } from "@/components/resumes/new-resume";
import { ResumeMenu } from "@/components/resumes/resume-menu";
import { ResumeThumb } from "@/components/resumes/resume-thumb";
import { TailoredList } from "@/components/resumes/tailored-list";

export const metadata: Metadata = { title: "Currículos" };

export default async function ResumesPage({ searchParams }: { searchParams: Promise<{ excluido?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [list, activeId] = await Promise.all([listResumesForUser(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const groups = await Promise.all(
    // A pessoa escolhida no menu vem primeiro.
    list
      .sort((a, b) => Number(b.id === activeId) - Number(a.id === activeId))
      .map(async (p) => {
        const source = toResumeSource(await loadProfileAggregate(user.id, p.id));
        return {
          ...p,
          name: profileNames({ label: p.label, fullName: p.personal?.fullName }).name,
          resumes: p.resumes.map((r) => ({ ...r, model: buildResumeModel(source, r.config, r.language) })),
        };
      }),
  );
  // Sem conteúdo em nenhum perfil, os dois caminhos estão no aviso da lista: aqui em cima só repetiriam.
  const blank = groups.every((g) => g.resumes.every((r) => r.model.blocks.length === 0));
  const people = groups.map((g) => ({
    id: g.id,
    name: g.name,
    accent: g.accentColor,
    language: g.primaryLanguage,
    mainResumeId: g.resumes.find((r) => r.kind === "MASTER")?.id ?? null,
  }));

  return (
    <>
      <PageHeader
        title="Currículos"
        description="Montados com os dados do perfil. Mudou algo lá, todos os currículos acompanham."
        actions={
          blank ? null : (
            <>
              <ButtonLink href="/curriculos/importar">
                <Upload aria-hidden /> Importar
              </ButtonLink>
              <NewResume people={people} personId={people[0]!.id} />
            </>
          )
        }
      />
      {sp.excluido ? (
        <Notice tone="success" icon={<CheckCircle2 />} className="mb-6">
          Currículo excluído.
        </Notice>
      ) : null}
      {groups.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<FileText />}
            title="Primeiro, crie um perfil"
            description="O currículo é montado com os dados dele. Ao criar o perfil, o primeiro currículo já nasce pronto para editar."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          {groups.map((g) => (
            <section key={g.id} aria-labelledby={`cv-${g.id}`}>
              <div className={groups.length > 1 ? "mb-4 flex items-center gap-3" : "sr-only"}>
                <ProfileAvatar name={g.name} accent={g.accentColor} />
                <h2 id={`cv-${g.id}`} className="min-w-0 break-words text-base font-semibold tracking-tight text-fg">
                  {g.name}
                </h2>
                <span className="num shrink-0 text-[13px] text-fg-subtle">{pluralize(g.resumes.length + g.tailored.length, "currículo", "currículos")}</span>
              </div>
              {g.resumes.every((r) => r.model.blocks.length === 0) ? <EmptyProfile profileId={g.id} className="mb-4" /> : null}
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,290px),1fr))] gap-4">
                {g.resumes.map((r) => {
                  const main = r.kind === "MASTER";
                  return (
                    <li key={r.id} className="surface group relative flex flex-col overflow-hidden transition-colors hover:border-white/[0.18] hover:bg-ink-850">
                      <ResumeThumb model={r.model} template={r.template} />
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex items-start gap-2">
                          <h3 className="min-w-0 flex-1 break-words text-[15px] font-medium leading-snug text-fg">
                            <Link
                              href={`/curriculos/${r.id}`}
                              className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
                            >
                              {r.title}
                            </Link>
                          </h3>
                          {main ? (
                            <Badge tone="accent" className="mt-0.5">
                              Principal
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 break-words text-[13px] leading-snug text-fg-subtle">
                          {[RESUME_LOCALES.find((l) => l.value === r.language)?.label, r.targetArea].filter(Boolean).join(" · ")}
                        </p>
                        <div className="mt-auto flex items-center gap-1 pt-4">
                          <p className="num min-w-0 flex-1 text-[13px] text-fg-subtle">Editado {formatRelative(r.updatedAt)}</p>
                          <DownloadLink href={exportUrl(r.id, "pdf")} aria-label={`Baixar PDF de ${r.title}`} className={buttonClass("secondary", "md", "relative px-3 max-sm:h-10")}>
                            PDF
                          </DownloadLink>
                          <ResumeMenu resumeId={r.id} title={r.title} isMain={main} word className="relative" />
                        </div>
                      </div>
                    </li>
                  );
                })}
                <li>
                  <NewResume people={people} personId={g.id} tile />
                </li>
              </ul>
              <TailoredList resumes={g.tailored} />
            </section>
          ))}
        </div>
      )}
    </>
  );
}
