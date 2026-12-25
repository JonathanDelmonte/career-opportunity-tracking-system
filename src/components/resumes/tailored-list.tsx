import type { listResumesForUser } from "@/modules/resumes/service";
import { exportUrl } from "@/modules/resumes/export-url";
import { RESUME_LOCALES } from "@/lib/languages";
import { formatRelative } from "@/lib/dates";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { Panel } from "@/components/ui/layout";
import Link from "@/components/ui/link";
import { ResumeMenu } from "./resume-menu";

type Tailored = Awaited<ReturnType<typeof listResumesForUser>>[number]["tailored"][number];

/** Quantos aparecem antes de "Mostrar os outros". */
const FIRST = 8;

/**
 * Currículos que a IA gerou para vagas. São um por candidatura, então vão numa lista enxuta: a miniatura de cada um
 * deixaria a página enorme sem ajudar a achar nenhum, porque o que os distingue é o nome da vaga.
 */
export function TailoredList({ resumes }: { resumes: Tailored[] }) {
  if (!resumes.length) return null;
  const rest = resumes.slice(FIRST);
  return (
    <Panel title="Feitos para vagas" description="Personalizados pela IA, um por vaga. O mais recente vem primeiro." className="mt-4 overflow-hidden" bodyClassName="p-0">
      <Rows resumes={resumes.slice(0, FIRST)} />
      {rest.length ? (
        <details className="group border-t border-line">
          <summary className="cursor-pointer px-5 py-3 text-[13px] text-fg-muted hover:bg-white/[0.02] hover:text-fg group-open:hidden">{rest.length === 1 ? "Mostrar mais 1" : `Mostrar os outros ${rest.length}`}</summary>
          <Rows resumes={rest} />
        </details>
      ) : null}
    </Panel>
  );
}

function Rows({ resumes }: { resumes: Tailored[] }) {
  return (
    <ul className="divide-y divide-line">
      {resumes.map((r) => (
        <li key={r.id} className="relative flex items-center gap-1 px-5 py-2.5 hover:bg-white/[0.02]">
          <div className="min-w-0 flex-1 pr-2">
            <Link href={`/curriculos/${r.id}`} className="break-words text-sm text-fg after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent">
              {r.title}
            </Link>
            <p className="text-xs leading-relaxed text-fg-subtle">
              {RESUME_LOCALES.find((l) => l.value === r.language)?.label ?? r.language} · Editado {formatRelative(r.updatedAt)}
              {r.matchId ? (
                <>
                  {" · "}
                  <Link href={`/oportunidades/${r.matchId}`} aria-label={`Ver a vaga de ${r.title}`} className="relative text-fg-muted underline-offset-2 hover:text-fg hover:underline">
                    Ver a vaga
                  </Link>
                </>
              ) : null}
            </p>
          </div>
          <DownloadLink href={exportUrl(r.id, "pdf")} aria-label={`Baixar PDF de ${r.title}`} className={buttonClass("ghost", "md", "relative shrink-0 px-3")}>
            PDF
          </DownloadLink>
          <ResumeMenu resumeId={r.id} title={r.title} isMain={false} word className="relative shrink-0" />
        </li>
      ))}
    </ul>
  );
}
