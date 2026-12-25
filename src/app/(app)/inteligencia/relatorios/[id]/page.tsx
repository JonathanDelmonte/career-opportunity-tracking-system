import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Table2 } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { sourceOf } from "@/modules/market/reports/model";
import { findReport } from "@/modules/market/reports/service";
import { ComparisonTable } from "@/components/market/comparison-table";
import { DeleteReport, RedoReport } from "@/components/market/report-forms";
import { Highlights, ReadingPanel, ReportBars, ReportSources } from "@/components/market/report-view";
import { buttonClass } from "@/components/ui/button";
import { DownloadLink } from "@/components/ui/download-link";
import { Panel } from "@/components/ui/layout";

// A leitura por IA pode rodar depois da resposta desta página.
export const maxDuration = 300;

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const user = await requireUser();
  return { title: (await findReport(user.id, (await params).id))?.title ?? "Relatório não encontrado" };
}

export default async function ReportPage({ params }: Props) {
  const user = await requireUser();
  const report = await findReport(user.id, (await params).id);
  if (!report) notFound();
  const { data } = report;
  const file = (format: "pdf" | "csv") => `/api/v1/market-reports/${report.id}/export?format=${format}`;
  return (
    <>
      <header className="flex flex-col gap-4 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <Link href="/inteligencia/relatorios" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Relatórios
          </Link>
          <h1 className="max-w-3xl text-[22px] font-semibold leading-tight tracking-tight text-fg">{report.title}</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-fg-muted">
            Números de {formatDateTime(report.createdAt)}, no perfil {report.profile.label}. Este relatório não muda quando as fontes mudam.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <DownloadLink href={file("pdf")} className={buttonClass("accent")}>
            Baixar PDF
          </DownloadLink>
          <DownloadLink href={file("csv")} icon={<Table2 aria-hidden />} className={buttonClass("secondary")}>
            Baixar planilha
          </DownloadLink>
        </div>
      </header>

      <div className="flex flex-col gap-6">
        <div className={data.chart ? "grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]" : undefined}>
          <Panel title="Em resumo">
            <Highlights items={data.highlights} />
          </Panel>
          {data.chart ? (
            <Panel title={data.chart.title} description={data.chart.description}>
              <ReportBars chart={data.chart} />
            </Panel>
          ) : null}
        </div>
        <ReadingPanel userId={user.id} report={report} />
        {data.blocks.map((b) => (
          <Panel key={b.key} title={b.title} description={b.description} bodyClassName="p-0">
            <ComparisonTable table={b.table} caption={b.title} />
            {sourceOf(b) || b.personal ? (
              <p className="border-t border-line px-5 py-3 text-xs text-fg-subtle">
                {[sourceOf(b), b.personal ? "O idioma e o direito de trabalho são do seu perfil. Este quadro também vai no PDF e na planilha." : ""].filter(Boolean).join(" ")}
              </p>
            ) : null}
          </Panel>
        ))}
        <Panel title="Fontes" description="De onde veio cada número, com o período, a amostra e a licença." bodyClassName="p-0">
          <ReportSources sources={data.sources} />
        </Panel>
        <div className="flex flex-wrap items-start gap-2">
          {report.input ? <RedoReport reportId={report.id} /> : null}
          <DeleteReport reportId={report.id} />
        </div>
      </div>
    </>
  );
}
