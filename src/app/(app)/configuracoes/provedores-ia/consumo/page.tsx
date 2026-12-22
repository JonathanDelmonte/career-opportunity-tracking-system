import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { getAiSettings } from "@/modules/ai/settings";
import { AI_TASK_KINDS, TASK_INFO, formatUsd, isAiProvider, modelLabel, type AiTaskKind } from "@/modules/ai/catalog";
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

const PROVIDER_SHORT: Record<string, string> = { anthropic: "Anthropic", openai: "OpenAI", groq: "Groq", openrouter: "OpenRouter" };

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

function modelName(provider: string, model: string) {
  return isAiProvider(provider) ? modelLabel(provider, model) : model;
}

export default async function AiUsagePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const params = await searchParams;
  const now = new Date();
  const start = parseMonth(typeof params.mes === "string" ? params.mes : undefined, now);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const prev = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
  const isCurrent = monthKey(start) === monthKey(now);
  const where = { userId: user.id, createdAt: { gte: start, lt: end } };

  const [calls, total, groups, byTask, settings] = await Promise.all([
    prisma.aiCall.findMany({ where, orderBy: { createdAt: "desc" }, take: PAGE, include: { profile: { select: { label: true } } } }),
    prisma.aiCall.aggregate({ where, _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true }, _count: { _all: true } }),
    prisma.aiCall.groupBy({
      by: ["provider", "model"],
      where,
      _sum: { costMicroUsd: true, inputTokens: true, outputTokens: true },
      _count: { _all: true },
      orderBy: { _sum: { costMicroUsd: "desc" } },
    }),
    prisma.aiCall.groupBy({ by: ["task"], where, _sum: { costMicroUsd: true }, _count: { _all: true } }),
    getAiSettings(user.id),
  ]);
  const errors = await prisma.aiCall.count({ where: { ...where, status: "error" } });
  const spent = total._sum.costMicroUsd ?? 0;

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
            { label: "Gasto", value: formatUsd(spent), detail: isCurrent ? `limite de ${formatUsd(settings.monthlyLimitMicroUsd)}` : "no mês" },
            { label: "Chamadas", value: num(total._count._all), detail: errors ? `${num(errors)} com erro` : "nenhuma com erro" },
            { label: "Tokens de entrada", value: num(total._sum.inputTokens ?? 0), detail: "texto enviado" },
            { label: "Tokens de saída", value: num(total._sum.outputTokens ?? 0), detail: "texto gerado" },
          ].map((s) => (
            <div key={s.label} className="surface px-4 py-3">
              <p className="text-xs text-fg-subtle">{s.label}</p>
              <p className="num mt-1 text-lg font-semibold text-fg">{s.value}</p>
              <p className="text-xs text-fg-subtle">{s.detail}</p>
            </div>
          ))}
        </div>

        {total._count._all === 0 ? (
          <EmptyState title="Nenhuma chamada neste mês" description="As chamadas aparecem aqui assim que uma tarefa de IA rodar." />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Panel title="Por modelo" bodyClassName="p-0">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-fg-subtle">
                      <th className="px-5 py-2 font-medium">Modelo</th>
                      <th className="px-3 py-2 text-right font-medium">Chamadas</th>
                      <th className="px-5 py-2 text-right font-medium">Custo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {groups.map((g) => (
                      <tr key={`${g.provider}:${g.model}`}>
                        <td className="px-5 py-2 text-fg">
                          {PROVIDER_SHORT[g.provider] ?? g.provider} · {modelName(g.provider, g.model)}
                        </td>
                        <td className="num px-3 py-2 text-right text-fg-muted">{num(g._count._all)}</td>
                        <td className="num px-5 py-2 text-right text-fg">{formatUsd(g._sum.costMicroUsd ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
              <Panel title="Por tarefa" bodyClassName="p-0">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-xs text-fg-subtle">
                      <th className="px-5 py-2 font-medium">Tarefa</th>
                      <th className="px-3 py-2 text-right font-medium">Chamadas</th>
                      <th className="px-5 py-2 text-right font-medium">Custo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {byTask.map((t) => (
                      <tr key={t.task}>
                        <td className="px-5 py-2 text-fg">{(AI_TASK_KINDS as readonly string[]).includes(t.task) ? TASK_INFO[t.task as AiTaskKind].label : t.task}</td>
                        <td className="num px-3 py-2 text-right text-fg-muted">{num(t._count._all)}</td>
                        <td className="num px-5 py-2 text-right text-fg">{formatUsd(t._sum.costMicroUsd ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </div>

            <Panel
              title="Chamadas"
              description={total._count._all > PAGE ? `As ${PAGE} mais recentes de ${num(total._count._all)}.` : undefined}
              bodyClassName="p-0 overflow-x-auto"
            >
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-fg-subtle">
                    <th className="px-5 py-2 font-medium">Quando</th>
                    <th className="px-3 py-2 font-medium">Tarefa</th>
                    <th className="px-3 py-2 font-medium">Modelo</th>
                    <th className="px-3 py-2 font-medium">Situação</th>
                    <th className="px-3 py-2 text-right font-medium">Tokens (entrada / saída)</th>
                    <th className="px-5 py-2 text-right font-medium">Custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {calls.map((c) => {
                    const served = c.servedModels.filter((m) => m !== c.model);
                    return (
                      <tr key={c.id} className="align-top">
                        <td className="whitespace-nowrap px-5 py-2 text-fg-muted">{formatDateTime(c.createdAt)}</td>
                        <td className="px-3 py-2 text-fg">
                          {(AI_TASK_KINDS as readonly string[]).includes(c.task) ? TASK_INFO[c.task as AiTaskKind].label : c.task}
                          {c.profile ? <span className="block text-xs text-fg-subtle">{c.profile.label}</span> : null}
                        </td>
                        <td className="px-3 py-2 text-fg-muted">
                          {PROVIDER_SHORT[c.provider] ?? c.provider} · {modelName(c.provider, c.model)}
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
                          {c.latencyMs ? <span className="num block text-xs text-fg-subtle">{(c.latencyMs / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s</span> : null}
                        </td>
                        <td className="num whitespace-nowrap px-3 py-2 text-right text-fg-muted">
                          {num(c.inputTokens)} / {num(c.outputTokens)}
                        </td>
                        <td className="num whitespace-nowrap px-5 py-2 text-right text-fg">{c.free ? "grátis" : formatUsd(c.costMicroUsd)}</td>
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
