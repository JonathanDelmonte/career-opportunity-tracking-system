import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, FileDown, RotateCcw } from "lucide-react";
import { requireUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import { exportUrl } from "@/modules/resumes/export-url";
import { getVersion } from "@/modules/resumes/service";
import { restoreVersionAction } from "@/modules/resumes/actions";
import { formatDateTime } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { SubmitButton } from "@/components/ui/form-controls";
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
  return (
    <div className="mx-auto max-w-[880px]">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-full">
          <Link href={`/curriculos/${resume.id}`} className="-ml-1 mb-2 inline-flex min-h-8 max-w-full items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4 shrink-0" aria-hidden /> <span className="truncate">{resume.title}</span>
          </Link>
          <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{version.label ?? `Versão ${version.number}`}</h1>
          <p className="num mt-1.5 text-sm text-fg-muted">
            {version.label ? `Versão ${version.number} · ` : ""}
            {formatDateTime(version.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          <form action={restoreVersionAction} className="max-sm:order-last max-sm:w-full">
            <input type="hidden" name="resumeId" value={resume.id} />
            <input type="hidden" name="versionId" value={version.id} />
            <input type="hidden" name="openEditor" value="1" />
            <SubmitButton variant="secondary" pendingLabel="Voltando…" className="max-sm:h-10 max-sm:w-full">
              <RotateCcw aria-hidden /> Voltar a esta versão
            </SubmitButton>
          </form>
          <DownloadLink href={exportUrl(resume.id, "docx", version.id)} icon={<FileDown aria-hidden />} aria-label="Baixar em Word" className={buttonClass("secondary", "md", "max-sm:h-10")}>
            Word
          </DownloadLink>
          <DownloadLink href={exportUrl(resume.id, "pdf", version.id)} className={buttonClass("accent", "md", "max-sm:-order-1 max-sm:h-10 max-sm:flex-1")}>
            Baixar PDF
          </DownloadLink>
        </div>
      </div>
      <div className="rounded-2xl border border-line bg-ink-800 p-3 sm:p-6">
        <ScaledPaper>
          <ResumeDocument model={content.model} template={content.template} />
        </ScaledPaper>
      </div>
      <p className="mt-3 text-center text-[13px] text-fg-subtle">Esta versão não muda, mesmo que o perfil mude depois.</p>
    </div>
  );
}
