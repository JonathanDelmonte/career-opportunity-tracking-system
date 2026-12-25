import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { cn, pluralize } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { AI_TASK_KINDS, TASK_INFO, formatUsd, isAiProvider, modelLabel, modelTitle, type AiTaskKind } from "@/modules/ai/catalog";
import { aiProviderPageData } from "@/modules/ai/views";
import type { AiProviderView } from "@/components/ai/provider-form";
import { QuotaUse } from "@/components/ai/quota-use";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Consumo de IA" };

const ERROR_LABELS: Record<string, string> = {
  auth: "Chave recusada",
  no_credit: "Sem créditos",
  rate_limit: "Limite do provedor",
  too_large: "Grande demais",
  unavailable: "Provedor instável",
  timeout: "Tempo esgotado",
  refusal: "Recusa do modelo",
  invalid_output: "Resposta fora do formato",
  model_not_found: "Modelo indisponível",
  bad_request: "Pedido recusado",
};

const PAGE = 200;

function parseMonth(raw: string | undefined, now: Date): Date {
  const m = raw?.match(/^(\d{4})-(\d{2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (y >= 2024 && y <= 2100 && mo >= 1 && mo <= 12) return new Date(Date.UTC(y, mo - 1, 1));
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
// "dezembro de 2026" → "Dezembro de 2026" (só a primeira letra; a classe capitalize subiria o "de").
const monthName = (d: Date) => {
  const s = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const num = (n: number) => n.toLocaleString("pt-BR");
const seconds = (ms: number) => `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`;

interface ModelUse {
  key: string;
  name: string;
  calls: number;
  failed: number;
  input: number;
  output: number;
  /** Tempo médio das chamadas concluídas. */
  ms: number | null;
  cost: number;
}

const modelName = (provider: string, model: string) => (isAiProvider(provider) ? modelLabel(provider, model) : model);
const taskName = (task: string) => ((AI_TASK_KINDS as readonly string[]).includes(task) ? TASK_INFO[task as AiTaskKind].label : task);

/** O limite que o provedor informa; no servidor da pessoa, o contexto do modelo. */
const knownLimit = (v: AiProviderView) =>
  v.provider === "compatible" ? `Sem cota. Cada pedido precisa caber no contexto do modelo${v.status!.contextTokens ? ` (${num(v.status!.contextTokens)} tokens)` : ""}.` : v.billing;

export default async function AiUsagePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const params = await searchParams;
  const now = new Date();
  const start = parseMonth(typeof params.mes === "string" ? params.mes : undefined, now);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const prev = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const isCurrent = monthKey(start) === monthKey(now);
  const where = { userId: user.id, createdAt: { gte: start, lt: end } };

  const [calls, groups, byTask, providers] = await Promise.all([
    prisma.aiCall.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: PAGE,
      select: { id: true, task: true, provider: true, model: true, servedModels: true, status: true, errorKind: true, inputTokens: true, outputTokens: true, costMicroUsd: true, free: true, latencyMs: true, createdAt: true, profile: { select: { label: true } } },
    }),
    prisma.aiCall.groupBy({
      by: ["provider", "model", "status"],
      where,
      _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
      _avg: { latencyMs: true },
      _count: { _all: true },
    }),
    prisma.aiCall.groupBy({ by: ["task"], where, _sum: { costMicroUsd: true }, _count: { _all: true } }),
    aiProviderPageData(user.id),
  ]);
  const models = new Map<string, ModelUse>();
  for (const g of groups) {
    const key = `${g.provider}:${g.model}`;
    const m = models.get(key) ?? { key, name: modelTitle(g.provider, g.model), calls: 0, failed: 0, input: 0, output: 0, ms: null, cost: 0 };
    m.calls += g._count._all;
    if (g.status === "error") m.failed += g._count._all;
    if (g.status === "ok") m.ms = g._avg.latencyMs;
    m.input += g._sum.inputTokens ?? 0;
    m.output += g._sum.outputTokens ?? 0;
    m.cost += g._sum.costMicroUsd ?? 0;
    models.set(key, m);
  }
  const byModel = [...models.values()].sort((a, b) => b.cost - a.cost || b.calls - a.calls);
  const tasks = byTask.map((t) => ({ task: t.task, calls: t._count._all, cost: t._sum.costMicroUsd ?? 0 })).sort((a, b) => b.cost - a.cost || b.calls - a.calls);
  const sum = (pick: (m: ModelUse) => number) => byModel.reduce((n, m) => n + pick(m), 0);
  const count = sum((m) => m.calls);
  const errors = sum((m) => m.failed);

  return (
    <>
      <PageHeader
        eyebrow="Provedores de IA"
        title="Consumo de IA"
        description="Cada chamada aos provedores, com o modelo que respondeu, os tokens e o custo. Planos gratuitos aparecem com custo zero."
        actions={
          <Link href="/configuracoes/provedores-ia" className={buttonClass("secondary", "sm")}>
            Voltar aos provedores
          </Link>
        }
      />
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`?mes=${monthKey(prev)}`} className={buttonClass("ghost", "sm")} aria-label="Mês anterior">
            <ChevronLeft aria-hidden />
          </Link>
          <span className="min-w-40 text-center text-sm font-medium text-fg">{monthName(start)}</span>
          {isCurrent ? (
            <span className={cn(buttonClass("ghost", "sm"), "pointer-events-none opacity-40")} aria-hidden>
              <ChevronRight />
            </span>
          ) : (
            <Link href={`?mes=${monthKey(end)}`} className={buttonClass("ghost", "sm")} aria-label="Próximo mês">
              <ChevronRight aria-hidden />
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Gasto", value: formatUsd(sum((m) => m.cost)), detail: isCurrent ? `limite de ${formatUsd(providers.monthlyLimitMicroUsd)}` : "no mês" },
            { label: "Chamadas", value: num(count), detail: errors ? pluralize(errors, "falha", "falhas") : "nenhuma falha" },
            { label: "Tokens de entrada", value: num(sum((m) => m.input)), detail: "texto enviado" },
            { label: "Tokens de saída", value: num(sum((m) => m.output)), detail: "texto gerado" },
          ].map((s) => (
            <div key={s.label} className="surface px-4 py-3">
              <p className="text-xs text-fg-subtle">{s.label}</p>
              <p className="num mt-1 text-lg font-semibold text-fg">{s.value}</p>
              <p className="text-xs text-fg-subtle">{s.detail}</p>
            </div>
          ))}
        </div>

        {isCurrent && providers.configured.length ? (
          <Panel
            title="Limites conhecidos"
            description="O que cada provedor informa, com o uso de hoje contado pelo Farol (o dia vira às 21h de Brasília). Uso da mesma chave fora do Farol não aparece aqui."
            bodyClassName="p-0"
          >
            <ul className="divide-y divide-line">
              {providers.configured.map((v) => (
                <li key={v.provider} className="flex flex-col gap-2 px-5 py-3.5 text-[13px]">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-fg">
                    {v.label}
                    {v.status!.paused ? <Badge>Pausado</Badge> : v.status!.quotaBack ? <Badge tone="warning">Cota esgotada</Badge> : null}
                  </p>
                  <p className="leading-relaxed text-fg-muted">{knownLimit(v)}</p>
                  <QuotaUse view={v} />
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {count === 0 ? (
          <EmptyState title="Nenhuma chamada neste mês" description="As chamadas aparecem aqui assim que uma tarefa de IA rodar." />
        ) : (
          <>
            <Panel title="Por modelo" bodyClassName="p-0">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-fg-subtle">
                    <th className="py-2 pl-5 pr-2 font-medium">Modelo</th>
                    <th className="px-2 py-2 text-right font-medium">Chamadas</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Falhas</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Tokens (entrada / saída)</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Tempo médio</th>
                    <th className="py-2 pl-2 pr-5 text-right font-medium">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {byModel.map((m) => (
                    <tr key={m.key} className="align-top">
                      <td className="break-words py-2 pl-5 pr-2 text-fg">
                        {m.name}
                        <span className="mt-0.5 block text-xs text-fg-subtle md:hidden">
                          {m.failed ? pluralize(m.failed, "falha", "falhas") : "nenhuma falha"} · {num(m.input)} / {num(m.output)} tokens
                          {m.ms === null ? "" : ` · ${seconds(m.ms)} em média`}
                        </span>
                      </td>
                      <td className="num px-2 py-2 text-right text-fg-muted">{num(m.calls)}</td>
                      <td className="num hidden px-3 py-2 text-right text-fg-muted md:table-cell">{num(m.failed)}</td>
                      <td className="num hidden whitespace-nowrap px-3 py-2 text-right text-fg-muted md:table-cell">
                        {num(m.input)} / {num(m.output)}
                      </td>
                      <td className="num hidden whitespace-nowrap px-3 py-2 text-right text-fg-muted md:table-cell">{m.ms === null ? "sem dado" : seconds(m.ms)}</td>
                      <td className="num whitespace-nowrap py-2 pl-2 pr-5 text-right text-fg">{formatUsd(m.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel title="Por tarefa" bodyClassName="p-0">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-fg-subtle">
                    <th className="py-2 pl-5 pr-2 font-medium">Tarefa</th>
                    <th className="px-2 py-2 text-right font-medium">Chamadas</th>
                    <th className="py-2 pl-2 pr-5 text-right font-medium">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {tasks.map((t) => (
                    <tr key={t.task}>
                      <td className="py-2 pl-5 pr-2 text-fg">{taskName(t.task)}</td>
                      <td className="num px-2 py-2 text-right text-fg-muted">{num(t.calls)}</td>
                      <td className="num whitespace-nowrap py-2 pl-2 pr-5 text-right text-fg">{formatUsd(t.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>

            <Panel
              title="Chamadas"
              description={count > PAGE ? `As ${PAGE} mais recentes de ${num(count)}.` : undefined}
              bodyClassName="p-0 md:overflow-x-auto"
            >
              <table className="w-full text-[13px] md:min-w-[760px]">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-fg-subtle">
                    <th className="hidden px-5 py-2 font-medium md:table-cell">Quando</th>
                    <th className="py-2 pl-5 pr-3 font-medium md:pl-3">Tarefa</th>
                    <th className="hidden px-3 py-2 font-medium md:table-cell">Modelo</th>
                    <th className="px-3 py-2 font-medium">Situação</th>
                    <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Tokens (entrada / saída)</th>
                    <th className="py-2 pl-3 pr-5 text-right font-medium">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {calls.map((c) => {
                    const served = c.servedModels.filter((m) => m !== c.model);
                    return (
                      <tr key={c.id} className="align-top">
                        <td className="hidden whitespace-nowrap px-5 py-2 text-fg-muted md:table-cell">{formatDateTime(c.createdAt)}</td>
                        <td className="break-words py-2 pl-5 pr-3 text-fg md:pl-3">
                          {taskName(c.task)}
                          {c.profile ? <span className="block text-xs text-fg-subtle">{c.profile.label}</span> : null}
                          <span className="mt-0.5 block text-xs text-fg-subtle md:hidden">
                            {modelTitle(c.provider, c.model)}
                            <br />
                            {formatDateTime(c.createdAt)}
                            {c.inputTokens ? ` · ${num(c.inputTokens)} / ${num(c.outputTokens)} tokens` : ""}
                          </span>
                        </td>
                        <td className="hidden px-3 py-2 text-fg-muted md:table-cell">
                          {modelTitle(c.provider, c.model)}
                          {served.length ? <span className="block text-xs text-fg-subtle">respondeu: {served.map((m) => modelName(c.provider, m)).join(", ")}</span> : null}
                        </td>
                        <td className="px-3 py-2">
                          {c.status === "ok" ? (
                            <Badge tone="success">Concluída</Badge>
                          ) : c.status === "running" ? (
                            <Badge tone="accent">Em andamento</Badge>
                          ) : (
                            <Badge tone="danger">{ERROR_LABELS[c.errorKind ?? ""] ?? "Erro"}</Badge>
                          )}
                          {c.latencyMs ? <span className="num block text-xs text-fg-subtle">{seconds(c.latencyMs)}</span> : null}
                        </td>
                        <td className="num hidden whitespace-nowrap px-3 py-2 text-right text-fg-muted md:table-cell">
                          {num(c.inputTokens)} / {num(c.outputTokens)}
                        </td>
                        <td className="num whitespace-nowrap py-2 pl-3 pr-5 text-right text-fg">{c.free ? "grátis" : formatUsd(c.costMicroUsd)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Panel>
          </>
        )}
      </div>
    </>
  );
}
