import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { ChartColumn, Columns3, List, Search, Send, SlidersHorizontal } from "lucide-react";
import { prisma } from "@/lib/db";
import { toLocalInput } from "@/lib/timezone";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { sendingAttention } from "@/modules/applications/attention";
import { cardView } from "@/modules/applications/card";
import { getEmailSender } from "@/modules/applications/email/service";
import { listApplications, parseApplicationFilters, type ApplicationFilters } from "@/modules/applications/service";
import { applicationSettings } from "@/modules/applications/settings";
import { applicationStats } from "@/modules/applications/stats";
import { expireLeases } from "@/modules/applications/submissions";
import { sourceName } from "@/modules/opportunities/present";
import { foundJobs } from "@/modules/opportunities/service";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { pendingReplies, replyTargets } from "@/modules/replies/service";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { Attention } from "@/components/applications/attention";
import { Board } from "@/components/applications/board";
import { FilterBar } from "@/components/applications/filter-bar";
import { Funnel } from "@/components/applications/funnel";
import { ApplicationsList } from "@/components/applications/list";
import { Numbers } from "@/components/applications/numbers";
import { PendingReplies } from "@/components/applications/replies";

export const metadata: Metadata = { title: "Candidaturas" };
// Os e-mails aprovados aqui saem logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

const VIEWS = [
  { value: "quadro", label: "Quadro", icon: Columns3 },
  { value: "lista", label: "Lista", icon: List },
  { value: "numeros", label: "Números", icon: ChartColumn },
] as const;
type View = (typeof VIEWS)[number]["value"];

const GROUPS = [
  { value: "preparar", group: "open", label: "Em preparação" },
  { value: "andamento", group: "progress", label: "Em andamento" },
  { value: "encerradas", group: "finished", label: "Encerradas" },
] as const;

function hrefWith(view: View, f: ApplicationFilters, changes: Partial<Record<"ver" | "q" | "fonte" | "operacao" | "situacao", string | null>> = {}) {
  const current: Record<string, string | null> = {
    ver: view === "quadro" ? null : view,
    q: f.q,
    fonte: f.source,
    operacao: f.operationId,
    situacao: GROUPS.find((g) => g.group === f.group)?.value ?? null,
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...changes })) if (v) params.set(k, v);
  const qs = params.toString();
  return qs ? `/candidaturas?${qs}` : "/candidaturas";
}

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const [profiles, activeId, params] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader title="Candidaturas" />
        <div className="surface">
          <EmptyState
            icon={<Send />}
            title="Primeiro, crie um perfil"
            description="Cada pessoa tem as próprias candidaturas, currículos e respostas."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const filters = parseApplicationFilters(params);
  // Uma situação escolhida só faz sentido na lista: no quadro, as colunas já separam.
  const view: View = params.ver === "numeros" ? "numeros" : params.ver === "lista" || filters.group !== "all" ? "lista" : "quadro";
  const now = new Date();
  await expireLeases(now, profile.id);
  const [settings, stats, attention, sender, operations, sources, rows, jobs, waiting] = await Promise.all([
    applicationSettings(profile.id),
    applicationStats(user.id, profile.id, { operationId: filters.operationId, now }),
    sendingAttention(user.id, profile.id),
    getEmailSender(profile.id),
    prisma.searchOperation.findMany({ where: { profileId: profile.id, kind: "JOBS" }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.application.findMany({ where: { profileId: profile.id }, distinct: ["source"], select: { source: true }, orderBy: { source: "asc" } }),
    view === "numeros" ? [] : listApplications(user.id, profile.id, filters),
    view === "numeros" ? foundJobs(user.id, profile.id, filters.operationId) : null,
    pendingReplies(user.id, profile.id),
  ]);
  const targets = waiting.total ? await replyTargets(user.id, profile.id) : [];
  const context = { now, timeZone: settings.timeZone, emailReady: sender?.status === "ok" };
  const cards = rows.map((r) => cardView(r, context, sourceName(r.source)));
  const nowInput = toLocalInput(now, settings.timeZone);
  const filtered = [filters.q, filters.source, filters.operationId, filters.group !== "all"].filter(Boolean).length;
  const none = !sources.length;
  const emptyState = (
    <EmptyState
      icon={<Send />}
      title="Nenhuma candidatura ainda"
      description="Abra uma vaga em Oportunidades e use “Candidatar-se”: o Farol junta o currículo, a carta e as respostas e mostra o que falta conferir."
      action={
        <ButtonLink href="/oportunidades" variant="accent">
          Ver oportunidades
        </ButtonLink>
      }
    />
  );

  return (
    <>
      <TaskRefresher active={attention.sending > 0 || (attention.emails > 0 && !settings.pausedAt && (!attention.nextEmailAt || attention.nextEmailAt <= now))} />
      <PageHeader
        eyebrow={`Oportunidades · ${profile.label}`}
        title="Candidaturas"
        description={`O Farol prepara o currículo, a carta e as respostas de cada vaga e acompanha tudo até o resultado. ${
          settings.autoEnabled && settings.autoSendEmail ? "Só os e-mails que passam nos seus critérios saem sem aprovação." : "Nada sai sem a sua aprovação."
        }`}
        actions={
          <>
            <ButtonLink href="/configuracoes/automacao" variant="ghost">
              <SlidersHorizontal aria-hidden />
              <span>
                Limites<span className="max-sm:hidden"> e modo automático</span>
              </span>
            </ButtonLink>
            <ButtonLink href="/oportunidades">
              <Search aria-hidden /> Escolher vagas
            </ButtonLink>
          </>
        }
      />

      {none && !stats.found && !filters.operationId ? (
        <div className="flex flex-col gap-4">
          <Attention profileId={profile.id} data={attention} settings={settings} now={now} />
          <div className="surface">{emptyState}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <PendingReplies profileId={profile.id} {...waiting} targets={targets} timeZone={settings.timeZone} now={now} />
          <Attention profileId={profile.id} data={attention} settings={settings} now={now} />
          <Funnel stats={stats} />

          <FilterBar
            active={filtered}
            views={
              <nav aria-label="Visão" className="flex gap-1 sm:gap-1.5">
                {VIEWS.map(({ value, label, icon: Icon }) => (
                  <Link
                    key={value}
                    href={hrefWith(value, filters, value === "lista" ? {} : { situacao: null })}
                    aria-current={view === value ? "page" : undefined}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm transition-colors sm:px-3",
                      view === value ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
                    )}
                  >
                    <Icon className="size-4 max-sm:hidden" aria-hidden /> {label}
                  </Link>
                ))}
              </nav>
            }
          >
            {(view === "numeros" ? operations.length : !none) ? (
              <form method="get" action="/candidaturas" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                {view !== "quadro" ? <input type="hidden" name="ver" value={view} /> : null}
                {view !== "numeros" ? (
                  <div className="relative min-w-0 sm:w-52">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
                    <Input name="q" defaultValue={filters.q ?? ""} placeholder="Cargo ou empresa" aria-label="Buscar por cargo ou empresa" className="pl-9" />
                  </div>
                ) : null}
                {view === "lista" ? (
                  <Select name="situacao" defaultValue={GROUPS.find((g) => g.group === filters.group)?.value ?? ""} aria-label="Situação" className="sm:w-44">
                    <option value="">Qualquer situação</option>
                    {GROUPS.map((g) => (
                      <option key={g.value} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </Select>
                ) : null}
                {operations.length ? (
                  <Select name="operacao" defaultValue={filters.operationId ?? ""} aria-label="Operação" className="sm:w-48">
                    <option value="">Todas as operações</option>
                    {operations.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </Select>
                ) : null}
                {view !== "numeros" && sources.length > 1 ? (
                  <Select name="fonte" defaultValue={filters.source ?? ""} aria-label="Fonte" className="sm:w-44">
                    <option value="">Todas as fontes</option>
                    {sources.map((s) => (
                      <option key={s.source} value={s.source}>
                        {sourceName(s.source)}
                      </option>
                    ))}
                  </Select>
                ) : null}
                <button type="submit" className={buttonClass("secondary", "md")}>
                  Filtrar
                </button>
                {filtered ? (
                  <Link href={hrefWith(view, { q: null, source: null, operationId: null, group: "all" })} className={buttonClass("ghost", "md")}>
                    Limpar
                  </Link>
                ) : null}
              </form>
            ) : null}
          </FilterBar>

          {jobs ? (
            <Numbers stats={stats} jobs={jobs} operationId={filters.operationId} timeZone={settings.timeZone} />
          ) : cards.length === 0 ? (
            <div className="surface">{none ? emptyState : <EmptyState icon={<Search />} title="Nada aqui" description="Nenhuma candidatura com esses filtros." />}</div>
          ) : view === "lista" ? (
            <ApplicationsList cards={cards} nowInput={nowInput} />
          ) : (
            <Board profileId={profile.id} cards={cards} nowInput={nowInput} autoSubmit={settings.formAutoSubmit} listHref={hrefWith("lista", filters)} />
          )}
        </div>
      )}
    </>
  );
}
