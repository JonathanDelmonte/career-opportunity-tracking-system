import Link from "@/components/ui/link";
import { ExternalLink } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { aiAccess } from "@/modules/ai/consent";
import { latestTasks } from "@/modules/ai/queue";
import { trustRange, type ReportChart, type ReportData } from "@/modules/market/reports/model";
import type { ReportView } from "@/modules/market/reports/service";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { TaskStatusLine, isActive, pendingTask } from "@/components/ai/task-status";
import { Bar } from "@/components/ui/bar";
import { Disclosure } from "@/components/ui/disclosure";
import { Flag } from "@/components/ui/flag";
import { Panel } from "@/components/ui/layout";
import { RequestReading } from "./report-forms";

/** Partes da página de um relatório salvo. */

export function Highlights({ items }: { items: ReportData["highlights"] }) {
  return (
    <ul className="flex flex-col gap-2.5 text-sm leading-relaxed text-fg">
      {items.map((h) => (
        <li key={h.text} className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3">
          <span aria-hidden className="mt-2 size-1.5 rounded-full bg-accent" />
          {h.text}
        </li>
      ))}
    </ul>
  );
}

export function ReportBars({ chart }: { chart: ReportChart }) {
  const max = Math.max(...chart.bars.map((b) => b.value));
  return (
    <ul className="flex flex-col gap-3">
      {chart.bars.map((b) => (
        <li key={b.label} className="flex flex-col gap-1.5">
          <p className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="inline-flex items-center gap-2 text-fg">
              {b.code ? <Flag code={b.code} /> : null} {b.label}
            </span>
            <span className="num text-fg">{b.text}</span>
          </p>
          <Bar value={b.value} max={max} label={`${b.label}: ${b.text}`} />
        </li>
      ))}
    </ul>
  );
}

const out = "text-fg-muted underline decoration-line-strong underline-offset-2 hover:text-fg";

export function ReportSources({ sources }: { sources: ReportData["sources"] }) {
  return (
    <ul className="divide-y divide-line">
      {sources.map((s) => (
        <li key={s.dataset} className="grid grid-cols-1 gap-x-6 gap-y-1 px-5 py-3 text-[13px] leading-relaxed sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-fg hover:text-accent">
              {s.provider} <ExternalLink className="size-3.5 text-fg-subtle" aria-hidden />
            </a>
            <p className="text-xs text-fg-subtle">{s.label}</p>
          </div>
          <div className="text-xs text-fg-subtle">
            <p className="text-fg-muted">
              {[s.period, s.sample].filter(Boolean).join(", ")} · {trustRange(s).toLowerCase()}
            </p>
            <p>
              {s.attribution}. Licença:{" "}
              <a href={s.licenseUrl} target="_blank" rel="noopener noreferrer" className={out}>
                {s.license}
              </a>
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Texto opcional por IA, com o que a conferência tirou à vista. */
export async function ReadingPanel({ userId, report }: { userId: string; report: ReportView }) {
  const [access, tasks] = await Promise.all([aiAccess(userId, report.profile.id), latestTasks(userId, report.profile.id, "MARKET_REPORT", 20)]);
  const task = pendingTask(tasks.find((t) => (t.params as { reportId?: string } | null)?.reportId === report.id), report.readAt);
  const { reading } = report;
  return (
    <Panel
      title="Leitura por IA"
      description="Achados que cruzam os quadros. A IA recebe só os números do relatório, sem nada do seu perfil, e o Farol confere cada número, país e tecnologia que ela cita."
      actions={access.ok ? <RequestReading reportId={report.id} again={Boolean(reading)} disabled={isActive(task)} /> : undefined}
    >
      <TaskRefresher active={isActive(task)} />
      <div className="flex flex-col gap-5">
        {!access.ok && !reading ? (
          <p className="text-[13px] text-fg-muted">
            {access.message}{" "}
            {access.reason === "no_provider" ? (
              <Link href="/configuracoes/provedores-ia" className="text-accent hover:underline">
                Configurar
              </Link>
            ) : access.reason === "no_consent" ? (
              <Link href="/configuracoes/privacidade#ia" className="text-accent hover:underline">
                Autorizar
              </Link>
            ) : null}
          </p>
        ) : null}
        {task ? <TaskStatusLine task={task} path={`/inteligencia/relatorios/${report.id}`} /> : null}
        {reading ? (
          <>
            <p className="max-w-3xl text-sm leading-relaxed text-fg">{reading.summary}</p>
            {reading.points.length ? (
              <ul className="grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-2">
                {reading.points.map((p) => (
                  <li key={p.title}>
                    <h3 className="text-[13px] font-medium text-fg">{p.title}</h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-fg-muted">{p.text}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            {reading.cautions.length ? (
              <div>
                <h3 className="text-[13px] font-medium text-fg">Cuidados com os dados</h3>
                <ul className="mt-1 list-disc pl-4 text-[13px] leading-relaxed text-fg-muted marker:text-fg-subtle">
                  {reading.cautions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {reading.removed.length ? (
              <Disclosure title="O que a conferência tirou" summary={reading.removed.length === 1 ? "1 trecho saiu do texto" : `${reading.removed.length} trechos saíram do texto`}>
                <ul className="flex flex-col gap-3 text-[13px] leading-relaxed">
                  {reading.removed.map((r) => (
                    <li key={r.text}>
                      <p className="text-fg-muted">{r.text}</p>
                      <p className="text-xs text-warning">{r.reason}</p>
                    </li>
                  ))}
                </ul>
              </Disclosure>
            ) : null}
            <p className="text-xs text-fg-subtle">
              Escrito por {reading.model} em {report.readAt ? formatDateTime(report.readAt) : ""}. A interpretação é da IA; os números são os dos quadros.
            </p>
          </>
        ) : access.ok && !task ? (
          <p className="text-[13px] text-fg-subtle">Opcional. O relatório já está completo sem ela.</p>
        ) : null}
      </div>
    </Panel>
  );
}
