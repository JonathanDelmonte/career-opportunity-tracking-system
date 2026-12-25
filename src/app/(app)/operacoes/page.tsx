import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Briefcase, CalendarDays, Clock, Plus, Radar, TriangleAlert } from "lucide-react";
import { env } from "@/lib/env";
import { formatRelative } from "@/lib/dates";
import { requireUser } from "@/modules/auth/dal";
import { criteriaOfOperation, criteriaTitle, placeCodeLabel } from "@/modules/events/criteria";
import { eventSourceLabel } from "@/modules/events/registry";
import { frequencyLabel } from "@/modules/operations/options";
import { listOperations } from "@/modules/operations/service";
import { contractLabel, RUN_STATUS_LABELS, RUN_STATUS_TONES, seniorityLabel, sourceName } from "@/modules/opportunities/present";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { intervalOf } from "@/modules/search/runner";
import { lastRound } from "@/modules/search/scheduler";
import { areaLabel } from "@/modules/sources/areas";
import { parseBoardKey } from "@/modules/sources/boards";
import type { SearchOperation } from "@/generated/prisma/client";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { FlagStack } from "@/components/ui/flag";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Operações" };

/** O que uma operação de vagas procura, numa linha. */
const jobSubject = (op: Pick<SearchOperation, "keywords" | "areas" | "contractTypes" | "seniorities">) =>
  (op.keywords.length ? op.keywords : [...op.areas.map(areaLabel), ...op.contractTypes.map(contractLabel), ...op.seniorities.map(seniorityLabel)]).join(" · ") || "Todas as vagas dos quadros escolhidos";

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
            description="Cada operação busca vagas ou eventos para uma pessoa."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const [operations, round] = await Promise.all([listOperations(user.id, profile.id), lastRound()]);
  const cronReady = Boolean(env().CRON_SECRET);
  const now = new Date();
  const tickStale = !round.at || now.getTime() - round.at.getTime() > STALE_TICK_MS;
  const automatic = operations.filter((o) => o.status === "ACTIVE" && o.autoRun);

  return (
    <>
      <PageHeader
        eyebrow={`Operações · ${profile.label}`}
        title="Operações de busca"
        description="Cada operação guarda o que procurar e onde. As automáticas rodam sozinhas, na frequência que você escolher. As vagas aparecem em Oportunidades, e os eventos, em Eventos."
        actions={
          <ButtonLink href="/operacoes/nova" variant="accent">
            <Plus aria-hidden /> Nova operação
          </ButtonLink>
        }
      />
      <div className="flex flex-col gap-4">
        {params.excluida ? (
          <Notice tone="success">
            Operação excluída. {params.excluida === "eventos" ? "Os eventos que ela encontrou continuam em Eventos." : "As vagas que ela encontrou continuam em Oportunidades."}
          </Notice>
        ) : null}
        {automatic.length && !cronReady ? (
          <Notice tone="warning" icon={<TriangleAlert />} title="As buscas automáticas não estão rodando">
            Esta instalação não tem o agendador configurado (variável CRON_SECRET). Até lá, use “Buscar agora” em cada operação.{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              Ver como configurar
            </Link>
          </Notice>
        ) : automatic.length && tickStale ? (
          <Notice tone="warning" icon={<Clock />} title="O agendador não roda há algum tempo">
            {round.at ? `Última rodada ${formatRelative(round.at, now)}.` : "Nenhuma rodada registrada ainda."} Em produção, a Vercel chama o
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
              description="Crie uma operação de vagas ou de eventos com o que procurar e onde. O Farol consulta as fontes no intervalo que cada uma permite e avisa quando aparecer algo novo."
              action={
                <ButtonLink href="/operacoes/nova" variant="accent">
                  <Plus aria-hidden /> Criar a primeira operação
                </ButtonLink>
              }
            />
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {operations.map((op) => {
              const events = op.kind === "EVENTS";
              const sources = events ? op.sources.map(eventSourceLabel) : [...op.sources.map(sourceName), ...op.boards.map((b) => parseBoardKey(b)?.slug ?? b)];
              const countries = op.countries.filter((c) => c.length === 2);
              const areas = op.countries.filter((c) => c.length > 2).map(placeCodeLabel);
              const [one, many, fresh, freshes] = events ? ["evento", "eventos", "novo", "novos"] : ["vaga", "vagas", "nova", "novas"];
              const Icon = events ? CalendarDays : Briefcase;
              return (
                <li key={op.id}>
                  <Link href={`/operacoes/${op.id}`} className="surface flex h-full flex-col gap-3 p-5 transition-colors hover:border-white/20">
                    <div className="flex items-start gap-3">
                      <Icon className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-label={events ? "Eventos" : "Vagas"} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] font-semibold text-fg">{op.name}</p>
                        <p className="mt-0.5 truncate text-[13px] text-fg-subtle">
                          {events ? criteriaTitle({ ...criteriaOfOperation(op), cities: [], places: [] }) : jobSubject(op)}
                        </p>
                      </div>
                      {op.status === "PAUSED" ? <Badge>Pausada</Badge> : op.autoRun ? <Badge tone="accent">{frequencyLabel(intervalOf(op))}</Badge> : <Badge>Só manual</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                      {countries.length ? <FlagStack codes={countries} max={6} size="sm" /> : null}
                      {[...op.cities, ...areas].length ? <span className="truncate">{[...op.cities, ...areas].slice(0, 3).join(", ")}</span> : null}
                      {op.countries.length || (events && op.cities.length) ? null : <span>Qualquer {events ? "lugar" : "país"}</span>}
                      <span aria-hidden>·</span>
                      <span className="truncate">{sources.slice(0, 4).join(", ") + (sources.length > 4 ? ` e mais ${sources.length - 4}` : "")}</span>
                    </div>
                    <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-xs text-fg-subtle">
                      {op.lastRun ? (
                        <>
                          <Badge tone={RUN_STATUS_TONES[op.lastRun.status]}>{RUN_STATUS_LABELS[op.lastRun.status]}</Badge>
                          <span>{formatRelative(op.lastRun.startedAt, now)}</span>
                          <span>
                            {op.found.toLocaleString("pt-BR")} {op.found === 1 ? one : many}, {op.lastRun.created} {op.lastRun.created === 1 ? fresh : freshes}
                          </span>
                        </>
                      ) : (
                        <span>Ainda não executada</span>
                      )}
                      {op.newMatches ? (
                        <span className="ml-auto inline-flex items-center gap-1.5 font-medium text-accent">
                          <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                          {op.newMatches} não {op.newMatches === 1 ? (events ? "visto" : "vista") : events ? "vistos" : "vistas"}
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
