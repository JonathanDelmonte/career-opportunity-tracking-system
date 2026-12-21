import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, History, KeyRound } from "lucide-react";
import { countryName } from "@/lib/countries";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { boardLabels, getOwnedOperation, listRuns } from "@/modules/operations/service";
import {
  contractLabel,
  formatSalary,
  RUN_STATUS_LABELS,
  RUN_STATUS_TONES,
  seniorityLabel,
  SOURCE_STATUS_LABELS,
  SOURCE_STATUS_TONES,
  workModeLabel,
} from "@/modules/opportunities/present";
import { NotFoundError } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { OPERATION_INTERVAL_MINUTES } from "@/modules/search/runner";
import { boardUrl, parseBoardKey } from "@/modules/sources/boards";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { DefinitionList, EmptyState, Notice, Panel } from "@/components/ui/layout";
import { OperationMenu } from "@/components/operations/operation-menu";
import { RunNow } from "@/components/operations/run-now";

export const metadata: Metadata = { title: "Operação" };
// "Buscar agora" roda dentro desta página: até 2 minutos para consultar as fontes.
export const maxDuration = 120;

function intervalLabel(minutes: number | null): string {
  if (!minutes) return "";
  return minutes >= 60 ? `a cada ${minutes / 60} h` : `a cada ${minutes} min`;
}

export default async function OperationPage({ params, searchParams }: { params: Promise<{ operationId: string }>; searchParams: Promise<{ criada?: string }> }) {
  const [{ operationId }, { criada }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  let op;
  try {
    op = await getOwnedOperation(user.id, operationId);
  } catch (err) {
    if (err instanceof NotFoundError) notFound();
    throw err;
  }
  const [runs, labels, credentials] = await Promise.all([listRuns(op.id), boardLabels(op.boards), credentialStatus(user.id)]);
  // A situação de cada fonte vem da última execução concluída, como o painel promete (e não do
  // estado interno, que só muda quando a fonte é de fato consultada).
  const lastFinished = runs.find((r) => r.status !== "RUNNING");
  const lastResult = new Map((lastFinished?.sources ?? []).map((s) => [s.source, s]));
  const now = new Date();
  const automatic = op.status === "ACTIVE" && op.autoRun;

  const criteria = [
    { label: "Palavras-chave", value: op.keywords.length ? op.keywords.join(", ") : "Nenhuma (todas as vagas dos quadros)" },
    ...(op.excludedKeywords.length ? [{ label: "Ignorar no título", value: op.excludedKeywords.join(", ") }] : []),
    { label: "Busca na descrição", value: op.searchDescription ? "Sim" : "Não, só título e etiquetas" },
    { label: "Países", value: op.countries.length ? op.countries.map((c) => countryName(c)).join(", ") : "Qualquer país" },
    ...(op.cities.length ? [{ label: "Cidades", value: op.cities.join(", ") }] : []),
    { label: "Modalidade", value: op.workModes.length ? op.workModes.map((m) => workModeLabel(m)).join(", ") : "Todas" },
    ...(op.contractTypes.length ? [{ label: "Contrato", value: op.contractTypes.map((c) => contractLabel(c)).join(", ") }] : []),
    ...(op.seniorities.length ? [{ label: "Nível", value: op.seniorities.map((s) => seniorityLabel(s)).join(", ") }] : []),
    ...(op.languages.length ? [{ label: "Idioma do anúncio", value: op.languages.map((l) => languageName(l)).join(", ") }] : []),
    ...(op.salaryMin
      ? [{ label: "Salário mínimo", value: formatSalary({ salaryMin: op.salaryMin, salaryMax: null, salaryCurrency: op.salaryCurrency, salaryPeriod: op.salaryPeriod }) }]
      : []),
    { label: "Publicadas há", value: op.maxAgeDays ? `até ${op.maxAgeDays} dias` : "qualquer data" },
    {
      label: "Execução",
      value: op.status === "PAUSED" ? "Pausada" : op.autoRun ? `Automática, a cada ${OPERATION_INTERVAL_MINUTES} minutos` : "Só quando você pedir",
    },
    { label: "Avisos", value: op.notify ? "Sim, nas execuções automáticas" : "Não" },
  ];

  const sourceRows = [
    ...op.sources.map((key) => {
      const info = SOURCE_INFO[key as keyof typeof SOURCE_INFO];
      const needsKey = info?.apiKey === "required" && !credentials[key];
      return { key, label: info?.label ?? key, detail: `${info?.kind === "query" ? "Busca por palavra-chave" : "Feed público"} · ${intervalLabel(info?.intervalMinutes ?? null)}`, needsKey };
    }),
    ...op.boards.map((key) => {
      const ref = parseBoardKey(key);
      const source = ref ? SOURCE_INFO[ref.source] : null;
      return { key, label: labels[key] ?? key, detail: `Quadro oficial (${source?.label ?? "empresa"}) · ${boardUrl(key)}`, needsKey: false };
    }),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href="/operacoes" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Operações · {op.profile.label}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{op.name}</h1>
            {op.status === "PAUSED" ? <Badge>Pausada</Badge> : op.autoRun ? <Badge tone="accent">A cada 30 min</Badge> : <Badge>Só manual</Badge>}
          </div>
          <p className="mt-1.5 text-sm text-fg-muted">
            {op.lastRunAt ? `Última execução ${formatRelative(op.lastRunAt, now)}` : "Ainda não executada"}
            {automatic && op.nextRunAt ? ` · próxima ${op.nextRunAt <= now ? "na próxima rodada do agendador" : formatRelative(op.nextRunAt, now)}` : ""}
          </p>
        </div>
        <div className="flex items-start gap-2">
          <RunNow operationId={op.id} />
          <OperationMenu operationId={op.id} name={op.name} status={op.status} />
        </div>
      </div>

      {criada ? (
        <Notice tone="success" title="Operação criada">
          {automatic
            ? "Ela entra na próxima rodada do agendador (a cada 30 minutos). Para ver resultados já, use “Buscar agora”."
            : "Ela roda quando você usar “Buscar agora”."}
        </Notice>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel title="Critérios" actions={<Link href={`/operacoes/${op.id}/editar`} className={buttonClass("ghost", "sm")}>Editar</Link>}>
          <DefinitionList items={criteria} />
        </Panel>

        <Panel title="Fontes" description="Situação de cada fonte na última execução desta operação." bodyClassName="p-0">
          <ul className="divide-y divide-line">
            {sourceRows.map((s) => {
              const st = lastResult.get(s.key);
              return (
                <li key={s.key} className="flex items-start gap-3 px-5 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] text-fg">{s.label}</span>
                    <span className="block truncate text-xs text-fg-subtle">{s.detail}</span>
                    {s.needsKey ? (
                      <Link href="/configuracoes/integracoes" className="mt-1 inline-flex items-center gap-1 text-xs text-warning hover:underline">
                        <KeyRound className="size-3" aria-hidden /> Cadastre a chave para esta fonte funcionar
                      </Link>
                    ) : null}
                  </span>
                  {st ? <Badge tone={SOURCE_STATUS_TONES[st.status]}>{SOURCE_STATUS_LABELS[st.status]}</Badge> : <Badge>Aguardando</Badge>}
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      <Panel
        title="Histórico de execuções"
        description="As 30 execuções mais recentes. Uma execução parcial significa que alguma fonte ficou de fora (sem chave, limite atingido, tempo esgotado ou erro): abra a execução para ver o motivo de cada uma."
        actions={
          <Link href={`/oportunidades?operacao=${op.id}&aba=all`} className={buttonClass("secondary", "sm")}>
            Ver vagas encontradas
          </Link>
        }
        bodyClassName={runs.length ? "flex flex-col gap-2 p-4" : "p-0"}
      >
        {runs.length === 0 ? (
          <EmptyState icon={<History />} title="Nenhuma execução ainda" description="Use “Buscar agora” ou aguarde a próxima rodada automática." />
        ) : (
          runs.map((run) => (
            <Disclosure
              key={run.id}
              title={`${formatDateTime(run.startedAt)} · ${run.trigger === "MANUAL" ? "manual" : "automática"}`}
              summary={
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={RUN_STATUS_TONES[run.status]}>{RUN_STATUS_LABELS[run.status]}</Badge>
                  <span>
                    {run.matched} {run.matched === 1 ? "vaga compatível" : "vagas compatíveis"}, {run.created} {run.created === 1 ? "nova" : "novas"}
                  </span>
                </span>
              }
            >
              {run.sources.length ? (
                <ul className="flex flex-col gap-3 text-[13px]">
                  {run.sources.map((s) => (
                    <li key={s.source} className="flex flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="text-fg">{s.label}</span>
                        <Badge tone={SOURCE_STATUS_TONES[s.status]}>{SOURCE_STATUS_LABELS[s.status]}</Badge>
                      </span>
                      <span className="text-xs text-fg-subtle">
                        {s.fetched} lidas · {s.matched} compatíveis · {s.created} novas{s.message ? ` · ${s.message}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-fg-subtle">Sem detalhes por fonte.</p>
              )}
            </Disclosure>
          ))
        )}
      </Panel>
    </div>
  );
}
