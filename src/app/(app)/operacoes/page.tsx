import type { Metadata } from "next";
import Link from "next/link";
import { Clock, Plus, Radar, TriangleAlert } from "lucide-react";
import { env } from "@/lib/env";
import { formatRelative } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { listOperations } from "@/modules/operations/service";
import { RUN_STATUS_LABELS, RUN_STATUS_TONES, sourceName } from "@/modules/opportunities/present";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { schedulerStatus } from "@/modules/search/scheduler";
import { parseBoardKey } from "@/modules/sources/boards";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { FlagStack } from "@/components/ui/flag";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Operações" };

/** O agendador roda a cada 30 minutos; sem rodada há mais de 2 horas, algo está errado. */
const STALE_TICK_MS = 2 * 60 * 60_000;

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ excluida?: string }> }) {
  const user = await requireUser();
  const [profiles, activeId, params] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader title="Operações de busca" />
        <div className="surface">
          <EmptyState
            icon={<Radar />}
            title="Primeiro, crie um perfil"
            description="Cada operação busca vagas para uma pessoa, com a elegibilidade calculada pelos dados dela."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const [operations, scheduler] = await Promise.all([listOperations(user.id, profile.id), schedulerStatus()]);
  const cronReady = Boolean(env().CRON_SECRET);
  const now = new Date();
  const tickStale = !scheduler.lastTickAt || now.getTime() - scheduler.lastTickAt.getTime() > STALE_TICK_MS;
  const automatic = operations.filter((o) => o.status === "ACTIVE" && o.autoRun);

  return (
    <>
      <PageHeader
        eyebrow={`Operações · ${profile.label}`}
        title="Operações de busca"
        description="Cada operação guarda o que procurar e onde. As automáticas rodam sozinhas a cada 30 minutos; as vagas compatíveis vão para Oportunidades, com a elegibilidade do perfil."
        actions={
          <ButtonLink href="/operacoes/nova" variant="accent">
            <Plus aria-hidden /> Nova operação
          </ButtonLink>
        }
      />
      <div className="flex flex-col gap-4">
        {params.excluida ? <Notice tone="success">Operação excluída. As vagas que ela encontrou continuam em Oportunidades.</Notice> : null}
        {automatic.length && !cronReady ? (
          <Notice tone="warning" icon={<TriangleAlert />} title="As buscas automáticas não estão rodando">
            Esta instalação não tem o agendador configurado (variável CRON_SECRET). Até lá, use “Buscar agora” em cada operação.{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              Ver como configurar
            </Link>
          </Notice>
        ) : automatic.length && tickStale ? (
          <Notice tone="warning" icon={<Clock />} title="O agendador não roda há algum tempo">
            {scheduler.lastTickAt ? `Última rodada ${formatRelative(scheduler.lastTickAt, now)}.` : "Nenhuma rodada registrada ainda."} Em produção, a Vercel chama o
            agendador a cada 30 minutos; confira em{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              Integrações
            </Link>
            .
          </Notice>
        ) : null}

        {operations.length === 0 ? (
          <div className="surface">
            <EmptyState
              icon={<Radar />}
              title="Nenhuma operação ainda"
              description="Crie uma operação com as palavras-chave e os países que interessam. O Farol consulta as fontes no intervalo que cada uma permite e avisa quando aparecer vaga nova."
              action={
                <ButtonLink href="/operacoes/nova" variant="accent">
                  <Plus aria-hidden /> Criar a primeira operação
                </ButtonLink>
              }
            />
          </div>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {operations.map((op) => {
              const sources = [...op.sources.map(sourceName), ...op.boards.map((b) => parseBoardKey(b)?.slug ?? b)];
              return (
                <li key={op.id}>
                  <Link href={`/operacoes/${op.id}`} className="surface flex h-full flex-col gap-3 p-5 transition-colors hover:border-white/20">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[15px] font-semibold text-fg">{op.name}</p>
                        <p className="mt-0.5 truncate text-[13px] text-fg-subtle">{op.keywords.length ? op.keywords.join(" · ") : "Todas as vagas dos quadros escolhidos"}</p>
                      </div>
                      {op.status === "PAUSED" ? <Badge>Pausada</Badge> : op.autoRun ? <Badge tone="accent">A cada 30 min</Badge> : <Badge>Só manual</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      {op.countries.length ? <FlagStack codes={op.countries} max={6} size="sm" /> : <span>Qualquer país</span>}
                      <span aria-hidden>·</span>
                      <span className="truncate">{sources.slice(0, 4).join(", ") + (sources.length > 4 ? ` e mais ${sources.length - 4}` : "")}</span>
                    </div>
                    <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-xs text-fg-subtle">
                      {op.lastRun ? (
                        <>
                          <Badge tone={RUN_STATUS_TONES[op.lastRun.status]}>{RUN_STATUS_LABELS[op.lastRun.status]}</Badge>
                          <span>{formatRelative(op.lastRun.startedAt, now)}</span>
                          <span>
                            {op.lastRun.matched} {op.lastRun.matched === 1 ? "vaga" : "vagas"}, {op.lastRun.created} {op.lastRun.created === 1 ? "nova" : "novas"}
                          </span>
                        </>
                      ) : (
                        <span>Ainda não executada</span>
                      )}
                      {op.newMatches ? (
                        <span className="ml-auto inline-flex items-center gap-1.5 font-medium text-accent">
                          <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                          {op.newMatches} não {op.newMatches === 1 ? "vista" : "vistas"}
                        </span>
                      ) : null}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
