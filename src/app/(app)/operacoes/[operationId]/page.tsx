import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { notFound } from "next/navigation";
import { ChevronLeft, History, KeyRound } from "lucide-react";
import { countryName } from "@/lib/countries";
import { formatDateTime, formatRelative } from "@/lib/dates";
import { languageName } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { categoryLabel } from "@/modules/events/categories";
import { criteriaOfOperation, placeCodeLabel } from "@/modules/events/criteria";
import { FORMAT_LABELS } from "@/modules/events/present";
import { EVENT_SOURCE_INFO } from "@/modules/events/registry";
import { profileTimeZone } from "@/modules/events/settings";
import { isEventSource } from "@/modules/events/types";
import { webPages } from "@/modules/events/web";
import { webQuery } from "@/modules/events/web-query";
import { frequencyLabel, runSummary, sourceDetail, unusedSources } from "@/modules/operations/options";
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
import { intervalOf } from "@/modules/search/runner";
import { areaLabel } from "@/modules/sources/areas";
import { boardUrl, parseBoardKey } from "@/modules/sources/boards";
import { SOURCE_INFO } from "@/modules/sources/registry";
import type { SearchOperation } from "@/generated/prisma/client";
import { WebPageList } from "@/components/events/web-pages";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { DefinitionList, EmptyState, Notice, Panel } from "@/components/ui/layout";
import { OperationMenu } from "@/components/operations/operation-menu";
import { RunNow } from "@/components/operations/run-now";

export const metadata: Metadata = { title: "Operação" };
// "Buscar agora" roda dentro desta página; a leitura por IA das páginas da web continua depois da resposta.
export const maxDuration = 300;

const intervalLabel = (minutes: number | null) => (minutes ? frequencyLabel(minutes).toLowerCase() : "");

interface Row {
  label: string;
  value: string;
}

function jobCriteria(op: SearchOperation): Row[] {
  return [
    { label: "Palavras-chave", value: op.keywords.length ? op.keywords.join(", ") : op.sources.length ? "Nenhuma: entram as vagas que dizem o que está marcado abaixo" : "Nenhuma: todas as vagas dos quadros" },
    ...(op.excludedKeywords.length ? [{ label: "Ignorar no título", value: op.excludedKeywords.join(", ") }] : []),
    ...(op.keywords.length ? [{ label: "Busca na descrição", value: op.searchDescription ? "Sim" : "Não, só título e etiquetas" }] : []),
    ...(op.areas.length ? [{ label: "Área", value: op.areas.map(areaLabel).join(", ") }] : []),
    { label: "Países", value: op.countries.length ? op.countries.map((c) => countryName(c)).join(", ") : "Qualquer país" },
    ...(op.excludedCountries.length ? [{ label: "Fora da busca", value: op.excludedCountries.map((c) => countryName(c)).join(", ") }] : []),
    ...(op.cities.length ? [{ label: "Cidades", value: op.cities.join(", ") }] : []),
    { label: "Modalidade", value: op.workModes.length ? op.workModes.map((m) => workModeLabel(m)).join(", ") : "Todas" },
    ...(op.contractTypes.length ? [{ label: "Contrato", value: op.contractTypes.map((c) => contractLabel(c)).join(", ") }] : []),
    ...(op.seniorities.length ? [{ label: "Nível", value: op.seniorities.map((s) => seniorityLabel(s)).join(", ") }] : []),
    ...(op.languages.length ? [{ label: "Idioma do anúncio", value: op.languages.map((l) => languageName(l)).join(", ") }] : []),
    ...(op.salaryMin
      ? [{ label: "Salário mínimo", value: formatSalary({ salaryMin: op.salaryMin, salaryMax: null, salaryCurrency: op.salaryCurrency, salaryPeriod: op.salaryPeriod }) ?? "" }]
      : []),
    { label: "Publicadas há", value: op.maxAgeDays ? `até ${op.maxAgeDays} dias` : "qualquer data" },
  ];
}

function eventCriteria(op: SearchOperation): Row[] {
  const c = criteriaOfOperation(op);
  return [
    { label: "Categorias", value: c.categories.length ? c.categories.map(categoryLabel).join(", ") : "Qualquer uma" },
    ...(c.keywords.length ? [{ label: "Palavras-chave", value: c.keywords.join(", ") }] : []),
    ...(c.excludedKeywords.length ? [{ label: "Ignorar", value: c.excludedKeywords.join(", ") }] : []),
    { label: "Lugares", value: [...c.cities, ...c.places.map(placeCodeLabel)].join(", ") || "Qualquer lugar" },
    ...(c.excludedCountries.length ? [{ label: "Fora da busca", value: c.excludedCountries.map(placeCodeLabel).join(", ") }] : []),
    { label: "Modalidade", value: c.formats.length ? c.formats.map((f) => FORMAT_LABELS[f]).join(", ") : c.places.length || c.cities.length ? "Presenciais e híbridos" : "Todas" },
    { label: "Período", value: `Próximos ${c.horizonDays ?? 365} dias` },
    ...(c.freeOnly ? [{ label: "Preço", value: "Só gratuitos" }] : []),
    ...(c.languages.length ? [{ label: "Idioma", value: c.languages.map((l) => languageName(l)).join(", ") }] : []),
  ];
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

  const events = op.kind === "EVENTS";
  const criteria = [
    ...(op.objective ? [{ label: "Objetivo", value: op.objective }] : []),
    ...(events ? eventCriteria(op) : jobCriteria(op)),
    { label: "Execução", value: op.status === "PAUSED" ? "Pausada" : op.autoRun ? `Automática, ${intervalLabel(intervalOf(op))}` : "Só quando você pedir" },
    { label: "Avisos", value: op.notify ? `Nas execuções automáticas${op.notifyOutside ? "" : ", só dentro do Farol"}` : "Não" },
  ];
  const pages = events && op.sources.includes("web") ? await webPages(op.profileId, { operationId: op.id }, now) : [];
  const query = events && op.sources.includes("web") ? webQuery(criteriaOfOperation(op), { timeZone: await profileTimeZone(op.profileId), now }) : null;
  const resultsHref = events ? `/eventos?operacao=${op.id}` : `/oportunidades?operacao=${op.id}&aba=all`;

  const sourceRows = [
    ...op.sources.map((key) => {
      if (events && isEventSource(key)) {
        const info = EVENT_SOURCE_INFO[key];
        const how = key === "sebrae" ? "Lojas dos estados" : { feed: "Lista pública", query: "Consulta por assunto e lugar", agenda: "Agendas públicas de cidades", private: "" }[info.kind];
        return { key, label: info.label, detail: key === "web" ? "Busca na web, no máximo uma vez por dia" : `${how} · ${intervalLabel(info.intervalMinutes)}`, needsKey: info.apiKey === "required" && !credentials[key] };
      }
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

  const unused = events ? [] : unusedSources(op, Object.keys(credentials));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href="/operacoes" className="-ml-1 mb-2 inline-flex min-h-8 items-center gap-1 pr-2 text-[13px] text-fg-subtle hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden /> Operações · {op.profile.label}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-words text-[22px] font-semibold leading-tight tracking-tight text-fg">{op.name}</h1>
            {op.status === "PAUSED" ? <Badge>Pausada</Badge> : op.autoRun ? <Badge tone="accent">{frequencyLabel(intervalOf(op))}</Badge> : <Badge>Só manual</Badge>}
          </div>
          <p className="mt-1.5 text-sm text-fg-muted">
            {op.lastRunAt ? `Última execução ${formatRelative(op.lastRunAt, now)}` : "Ainda não executada"}
            {automatic && op.nextRunAt ? ` · próxima ${op.nextRunAt <= now ? "na próxima rodada do agendador" : formatRelative(op.nextRunAt, now)}` : ""}
          </p>
        </div>
        <div className="flex items-start gap-2">
          <RunNow operationId={op.id} kind={op.kind} />
          <OperationMenu operationId={op.id} name={op.name} status={op.status} kind={op.kind} />
        </div>
      </div>

      {criada ? (
        <Notice tone="success" title="Operação criada">
          {automatic
            ? "A primeira busca acontece na próxima rodada do agendador, que roda a cada 30 minutos. Para ver resultados já, use “Buscar agora”."
            : "Ela roda quando você usar “Buscar agora”."}
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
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
                    <span className="block text-xs text-fg-subtle">{s.detail}</span>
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
          {unused.length ? (
            <p className="border-t border-line px-5 py-3 text-xs leading-relaxed text-fg-subtle">
              Não consultadas por esta operação: {unused.map((o) => o.label).join(", ")}.{" "}
              <Link href={`/operacoes/${op.id}/editar`} className="text-accent hover:underline">
                Incluir na edição
              </Link>
            </p>
          ) : null}
        </Panel>
      </div>

      {events && op.sources.includes("web") ? (
        <Panel
          title="Páginas encontradas na web"
          description={query ? `Texto que vai para a Tavily: “${query.text}”. Cada busca gasta 1 crédito da sua chave.` : "A busca na web precisa de uma categoria ou de uma palavra-chave."}
          bodyClassName="p-0"
        >
          <WebPageList profileId={op.profileId} pages={pages} empty="Nenhuma página ainda. Elas aparecem depois da primeira busca na web desta operação." />
        </Panel>
      ) : null}

      <Panel
        title="Histórico de execuções"
        description="As 30 execuções mais recentes. Uma execução parcial significa que alguma fonte ficou de fora (sem chave, limite atingido, tempo esgotado ou erro): abra a execução para ver o motivo de cada uma."
        actions={
          <Link href={resultsHref} className={buttonClass("secondary", "sm")}>
            {events ? "Ver eventos encontrados" : "Ver vagas encontradas"}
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
                  <span>{runSummary(op.kind, run)}</span>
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
                        {sourceDetail(op.kind, s)}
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
