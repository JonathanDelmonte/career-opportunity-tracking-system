import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Upload } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { listResumesForUser } from "@/modules/resumes/service";
import { resolveActiveProfileId } from "@/modules/profiles/access";
import { RESUME_LOCALES } from "@/lib/languages";
import { TEMPLATE_INFO } from "@/modules/resumes/config";
import { formatRelative } from "@/lib/dates";
import { PageHeader, Panel, EmptyState } from "@/components/ui/layout";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { NewResumeForm, ResumeRowActions } from "@/components/resumes/resume-list-forms";
import { ProfileAvatar } from "@/components/profiles/profile-avatar";

export const metadata: Metadata = { title: "Currículos" };

const KIND = { MASTER: { label: "Mestre", tone: "accent" }, VARIANT: { label: "Variante", tone: "neutral" }, TAILORED: { label: "Personalizado", tone: "blue" } } as const;

export default async function ResumesPage() {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listResumesForUser(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);

  return (
    <>
      <PageHeader
        eyebrow="Perfis"
        title="Currículos"
        description="Cada perfil tem um currículo mestre editável e quantas variantes quiser (idiomas, áreas). O mestre nunca é alterado automaticamente."
        actions={
          <ButtonLink href="/curriculos/importar" size="sm">
            <Upload aria-hidden /> Importar PDF ou DOCX
          </ButtonLink>
        }
      />
      {profiles.length === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<FileText />}
            title="Crie um perfil primeiro"
            description="Os currículos são montados a partir dos dados do perfil."
            action={
              <ButtonLink href="/perfis/novo" variant="primary" size="sm">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="flex min-w-0 flex-col gap-6">
            {profiles.map((p) => (
              <section key={p.id} aria-labelledby={`rp-${p.id}`}>
                <div className="mb-3 flex items-center gap-2.5">
                  <ProfileAvatar name={p.personal?.fullName ?? p.label} accent={p.accentColor} size="sm" />
                  <h2 id={`rp-${p.id}`} className="text-sm font-semibold text-fg">
                    {p.label}
                  </h2>
                  <span className="text-xs text-fg-subtle num">{p.resumes.length}</span>
                </div>
                <ul className="surface divide-y divide-line">
                  {p.resumes.map((r) => (
                    <li key={r.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <Link href={`/curriculos/${r.id}`} className="text-sm font-medium text-fg hover:text-accent">
                          {r.title}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge>
                          <Badge>{RESUME_LOCALES.find((l) => l.value === r.language)?.label ?? r.language}</Badge>
                          <Badge>{TEMPLATE_INFO[r.template].label}</Badge>
                          {r.targetArea ? <Badge tone="blue">{r.targetArea}</Badge> : null}
                          <span className="text-[11px] text-fg-subtle">
                            {r._count.versions} {r._count.versions === 1 ? "versão" : "versões"} · editado {formatRelative(r.updatedAt)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <ButtonLink href={`/curriculos/${r.id}`} size="sm" variant="secondary">
                          Abrir
                        </ButtonLink>
                        <ResumeRowActions resumeId={r.id} canDelete={r.kind !== "MASTER"} />
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div>
            <Panel title="Novo currículo" description="Variantes compartilham os dados do perfil e mudam apenas a apresentação." className="xl:sticky xl:top-6">
              <NewResumeForm
                profiles={profiles.map((p) => ({ id: p.id, label: p.label, masterId: p.resumes.find((r) => r.kind === "MASTER")?.id ?? null }))}
                defaultProfileId={activeId}
              />
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}
