import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { profileNames } from "@/modules/profiles/naming";
import { getResumeForUser, toResumeSource } from "@/modules/resumes/service";
import { Notice } from "@/components/ui/layout";
import { ResumeEditor } from "@/components/resumes/resume-editor";

export const metadata: Metadata = { title: "Editar currículo" };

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
      {sp.restaurado ? (
        <Notice tone="success" icon={<CheckCircle2 />} className="mb-6">
          O currículo voltou a essa versão. Os dados continuam os do perfil de hoje.
        </Notice>
      ) : null}
      <ResumeEditor
        resume={{
          id: resume.id,
          title: resume.title,
          isMain: resume.kind === "MASTER",
          language: resume.language,
          template: resume.template,
          targetArea: resume.targetArea,
          config: resume.config,
        }}
        source={toResumeSource(profile)}
        versions={versions.map(({ createdAt, ...v }) => ({ ...v, when: formatDateTime(createdAt) }))}
        person={{ id: profile.id, name: profileNames({ label: profile.label, fullName: profile.personal?.fullName }).name, accent: profile.accentColor }}
      />
    </>
  );
}
