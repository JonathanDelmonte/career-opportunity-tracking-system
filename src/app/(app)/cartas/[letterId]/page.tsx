import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { RESUME_LOCALES } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { formatUsd, isAiProvider, modelLabel } from "@/modules/ai/catalog";
import type { LetterReport } from "@/modules/ai/tasks/letter";
import { Panel } from "@/components/ui/layout";
import { LetterEditor } from "@/components/ai/letter-editor";

export const metadata: Metadata = { title: "Carta de apresentação" };

export default async function LetterPage({ params }: { params: Promise<{ letterId: string }> }) {
  const { letterId } = await params;
  const user = await requireUser();
  const letter = await prisma.coverLetter.findFirst({
    where: { id: letterId, profile: { userId: user.id } },
    include: { profile: { select: { label: true } }, match: { select: { id: true, opportunity: { select: { title: true, company: true } } } } },
  });
  if (!letter) notFound();
  const report = (letter.report ?? null) as LetterReport | null;
  const language = RESUME_LOCALES.find((l) => l.value === letter.language)?.label ?? letter.language;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link href="/cartas" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
          <ChevronLeft className="size-4" aria-hidden /> Cartas · {letter.profile.label}
        </Link>
        <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{letter.title}</h1>
        <p className="mt-1.5 text-sm text-fg-muted">
          {language} · criada em {formatDateTime(letter.createdAt)}
          {letter.match ? (
            <>
              {" · "}
              <Link href={`/oportunidades/${letter.match.id}`} className="text-accent hover:underline">
                ver a vaga
              </Link>
            </>
          ) : null}
        </p>
      </div>

      <Panel>
        <LetterEditor letter={{ id: letter.id, title: letter.title, body: letter.body }} />
      </Panel>

      {report ? (
        <Panel title="Como foi gerada" description="A carta é conferida frase a frase com o perfil antes de ser salva.">
          <div className="flex flex-col gap-3 text-[13px] leading-relaxed">
            {report.removed.length ? (
              <>
                <p className="text-fg">
                  O verificador removeu {report.removed.length} {report.removed.length === 1 ? "frase" : "frases"} sem base no perfil:
                </p>
                <ul className="flex flex-col gap-2">
                  {report.removed.map((r, i) => (
                    <li key={i} className="rounded-lg border border-line px-3 py-2">
                      <p className="text-fg-muted line-through decoration-danger/60">{r.text}</p>
                      <p className="text-xs text-fg-subtle">{r.reasons.join("; ")}</p>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-fg-muted">Nenhuma frase precisou ser removida: tudo tem base no perfil.</p>
            )}
            <p className="text-xs text-fg-subtle">
              {isAiProvider(report.provider) ? modelLabel(report.provider, report.model) : report.model} ·{" "}
              {report.free ? "plano gratuito" : formatUsd(report.costMicroUsd)}
              {letter.generatedBody && letter.generatedBody !== letter.body ? " · editada depois de gerada" : ""}
            </p>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
