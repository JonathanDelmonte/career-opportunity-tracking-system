import type { Metadata } from "next";
import Link from "next/link";
import { formatDateTime } from "@/lib/dates";
import { notFound } from "next/navigation";
import { ChevronLeft, CheckCircle2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { getResumeForUser, toResumeSource } from "@/modules/resumes/service";
import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/layout";
import { ResumeEditor } from "@/components/resumes/resume-editor";

export const metadata: Metadata = { title: "Editor de currículo" };

export default async function ResumeEditorPage({
  params,
  searchParams,
}: {
  params: Promise<{ resumeId: string }>;
  searchParams: Promise<{ restaurado?: string }>;
}) {
  const { resumeId } = await params;
  const sp = await searchParams;
  const user = await requireUser();
  let resume;
  try {
    resume = await getResumeForUser(user.id, resumeId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [profile, versions] = await Promise.all([
    loadProfileAggregate(user.id, resume.profileId),
    prisma.resumeVersion.findMany({
      where: { resumeId: resume.id },
      orderBy: { number: "desc" },
      select: { id: true, number: true, label: true, origin: true, createdAt: true },
    }),
  ]);

  return (
    <>
      <div className="mb-6">
        <Link href="/curriculos" className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-subtle hover:text-fg">
          <ChevronLeft className="size-4" aria-hidden /> Currículos
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-semibold tracking-tight text-fg">{resume.title}</h1>
          <Badge tone={resume.kind === "MASTER" ? "accent" : "neutral"}>{resume.kind === "MASTER" ? "Mestre" : "Variante"}</Badge>
          <Link href={`/perfis/${resume.profileId}`} className="text-[13px] text-fg-subtle hover:text-fg">
            {resume.profile.label}
          </Link>
        </div>
      </div>
      {sp.restaurado ? (
        <Notice tone="success" icon={<CheckCircle2 />} className="mb-6">
          Configuração da versão restaurada. O conteúdo continua vindo dos dados atuais do perfil.
        </Notice>
      ) : null}
      <ResumeEditor
        resume={{
          id: resume.id,
          title: resume.title,
          kind: resume.kind,
          language: resume.language,
          template: resume.template,
          targetArea: resume.targetArea,
          config: resume.config,
        }}
        source={toResumeSource(profile)}
        versions={versions.map((v) => ({ ...v, createdAtLabel: formatDateTime(v.createdAt) }))}
        profileId={resume.profileId}
      />
    </>
  );
}
