import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Download, FileDown, RotateCcw } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import { getVersion } from "@/modules/resumes/service";
import { restoreVersionAction } from "@/modules/resumes/actions";
import { formatDateTime } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ResumeDocument } from "@/components/resumes/resume-document";
import { ScaledPaper } from "@/components/resumes/scaled-paper";

export const metadata: Metadata = { title: "Versão do currículo" };

export default async function VersionPage({ params }: { params: Promise<{ resumeId: string; versionId: string }> }) {
  const { resumeId, versionId } = await params;
  const user = await requireUser();
  let data;
  try {
    data = await getVersion(user.id, resumeId, versionId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const { resume, version, content } = data;
  const base = `/api/v1/resumes/${resume.id}/export`;
  return (
    <>
      <Link href={`/curriculos/${resume.id}`} className="mb-3 inline-flex items-center gap-1 text-[13px] text-fg-subtle hover:text-fg">
        <ChevronLeft className="size-4" aria-hidden /> {resume.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-fg">
            Versão {version.number}
            {version.label ? <span className="text-fg-muted"> · {version.label}</span> : null}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Badge>{formatDateTime(version.createdAt)}</Badge>
            <Badge tone="neutral">Retrato imutável</Badge>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form action={restoreVersionAction}>
            <input type="hidden" name="resumeId" value={resume.id} />
            <input type="hidden" name="versionId" value={version.id} />
            <button type="submit" className={buttonClass("ghost", "sm")}>
              <RotateCcw aria-hidden /> Restaurar configuração
            </button>
          </form>
          <a href={`${base}?format=docx&version=${version.id}`} className={buttonClass("secondary", "sm")}>
            <FileDown aria-hidden /> DOCX
          </a>
          <a href={`${base}?format=pdf&version=${version.id}`} className={buttonClass("primary", "sm")}>
            <Download aria-hidden /> PDF
          </a>
        </div>
      </div>
      <div className="rounded-xl border border-line bg-ink-800 p-4 sm:p-8">
        <ScaledPaper>
          <ResumeDocument model={content.model} template={content.template} />
        </ScaledPaper>
      </div>
    </>
  );
}
