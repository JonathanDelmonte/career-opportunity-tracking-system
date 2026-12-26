import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Briefcase, Mail, Radar, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { requireUser } from "@/modules/auth/dal";
import { JOB_SEARCH_PATH } from "@/modules/job-search/params";
import { listMatches, parseFilters, STATUS_TABS, type OpportunityFilters } from "@/modules/opportunities/service";
import { ELIGIBILITY_LABELS, sourceName } from "@/modules/opportunities/present";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { prisma } from "@/lib/db";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";
import { Pagination } from "@/components/ui/pagination";
import { OpenApplication, StartApplication } from "@/components/applications/start-button";
import { MatchActions } from "@/components/opportunities/match-actions";
import { PostingCard } from "@/components/opportunities/posting-card";
import { RegisterLink } from "@/components/opportunities/register-link";

export const metadata: Metadata = { title: "Oportunidades" };
// "Candidatar-se" lê as perguntas do formulário logo depois da resposta, dentro deste limite.
export const maxDuration = 300;

const ELIGIBILITY_ORDER = ["ELIGIBLE", "CONDITIONAL", "UNKNOWN", "INELIGIBLE"] as const;

function hrefWith(f: OpportunityFilters, changes: Partial<Record<"aba" | "elegibilidade" | "operacao" | "fonte" | "q" | "ordem" | "pagina", string | null>>) {
  const params = new URLSearchParams();
  const current: Record<string, string | null> = {
    aba: f.tab === "new" ? null : f.tab,
    elegibilidade: f.eligibility,
    operacao: f.operationId,
    fonte: f.source,
    q: f.q,
    ordem: f.sort === "score" ? "nota" : null,
    pagina: null,
  };
  for (const [k, v] of Object.entries({ ...current, ...changes })) if (v) params.set(k, v);
  const qs = params.toString();
  return qs ? `/oportunidades?${qs}` : "/oportunidades";
}

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const [profiles, activeId, params] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader title="Oportunidades" />
        <div className="surface">
          <EmptyState
            icon={<Briefcase />}
            title="Primeiro, crie um perfil"
            description="As vagas são buscadas e avaliadas para uma pessoa."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const filters = parseFilters(params);
  const [data, operations, sources] = await Promise.all([
    listMatches(user.id, profile.id, filters),
    prisma.searchOperation.findMany({ where: { profileId: profile.id }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.$queryRaw<{ source: string }[]>`SELECT DISTINCT unnest("foundVia") AS source FROM "OpportunityMatch" WHERE "profileId" = ${profile.id} ORDER BY 1`,
  ]);
  const now = new Date();
  const filtered = Boolean(filters.eligibility || filters.operationId || filters.source || filters.q);
  const total = (data.statusCount.NEW ?? 0) + (data.statusCount.SAVED ?? 0) + (data.statusCount.DISCARDED ?? 0);
  const tabCount = { new: data.statusCount.NEW ?? 0, saved: data.statusCount.SAVED ?? 0, discarded: data.statusCount.DISCARDED ?? 0, all: (data.statusCount.NEW ?? 0) + (data.statusCount.SAVED ?? 0) };

  return (
    <>
      <PageHeader
        eyebrow={`Oportunidades · ${profile.label}`}
        title="Oportunidades"
        description="Vagas encontradas pelas operações deste perfil, com a elegibilidade calculada pelos dados reais dele: idade, cidadanias, autorizações de trabalho e idiomas."
        actions={
          <>
            <RegisterLink profileId={profile.id} profileLabel={profile.label} />
            <ButtonLink href="/configuracoes/integracoes/alertas" variant="ghost">
              <Mail aria-hidden /> Alertas por e-mail
            </ButtonLink>
            <ButtonLink href={JOB_SEARCH_PATH}>
              <Search aria-hidden /> Pesquisar vagas
            </ButtonLink>
          </>
        }
      />

      {total === 0 && !filtered ? (
        <div className="surface">
          <EmptyState
            icon={<Briefcase />}
            title={operations.length ? "Nenhuma vaga encontrada ainda" : "Nenhuma operação de busca ainda"}
            description={
              operations.length
                ? "As operações automáticas rodam sozinhas, na frequência que você escolheu. Para não esperar, abra a operação e use “Buscar agora” ou faça uma pesquisa avulsa."
                : "Crie uma operação com as palavras-chave e os países que interessam: o Farol consulta as fontes e traz as vagas para cá. Ou faça uma pesquisa avulsa e salve só as que servirem."
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href={operations.length ? "/operacoes" : "/operacoes/nova"} variant="accent">
                  <Radar aria-hidden /> {operations.length ? "Ver operações" : "Criar operação"}
                </ButtonLink>
                <ButtonLink href={JOB_SEARCH_PATH}>
                  <Search aria-hidden /> Pesquisar vagas
                </ButtonLink>
              </div>
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <nav aria-label="Situação" className="flex flex-wrap gap-1.5 border-b border-line pb-3">
            {STATUS_TABS.map((t) => {
              const active = filters.tab === t.value;
              return (
                <Link
                  key={t.value}
                  href={hrefWith(filters, { aba: t.value === "new" ? null : t.value, elegibilidade: null })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors",
                    active ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
                  )}
                >
                  {t.label}
                  <span className="num text-xs text-fg-subtle">{tabCount[t.value]}</span>
                </Link>
              );
            })}
          </nav>

          <form method="get" action="/oportunidades" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {filters.tab !== "new" ? <input type="hidden" name="aba" value={filters.tab} /> : null}
            {filters.sort === "score" ? <input type="hidden" name="ordem" value="nota" /> : null}
            <div className="relative min-w-0 sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" aria-hidden />
              <Input name="q" defaultValue={filters.q ?? ""} placeholder="Cargo ou empresa" aria-label="Buscar por cargo ou empresa" className="pl-9" />
            </div>
            <Select name="elegibilidade" defaultValue={filters.eligibility ?? ""} aria-label="Elegibilidade" className="sm:w-48">
              <option value="">Qualquer elegibilidade</option>
              {ELIGIBILITY_ORDER.map((s) => (
                <option key={s} value={s}>
                  {ELIGIBILITY_LABELS[s]} ({data.eligibilityCount[s] ?? 0})
                </option>
              ))}
            </Select>
            {operations.length ? (
              <Select name="operacao" defaultValue={filters.operationId ?? ""} aria-label="Operação" className="sm:w-52">
                <option value="">Todas as operações</option>
                {operations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            ) : null}
            {sources.length > 1 ? (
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
              <Link href={hrefWith(filters, { elegibilidade: null, operacao: null, fonte: null, q: null })} className={buttonClass("ghost", "md")}>
                Limpar filtros
              </Link>
            ) : null}
          </form>

          <p className="flex flex-wrap items-center gap-1.5 text-xs text-fg-subtle">
            Ordenar:
            {(
              [
                { value: null, label: "Mais recentes" },
                { value: "nota", label: "Maior nota da IA" },
              ] as const
            ).map((o) => {
              const active = (filters.sort === "score" ? "nota" : null) === o.value;
              return (
                <Link
                  key={o.label}
                  href={hrefWith(filters, { ordem: o.value })}
                  aria-current={active ? "true" : undefined}
                  className={cn("rounded-md px-2 py-1", active ? "bg-white/[0.08] text-fg" : "hover:bg-white/[0.04] hover:text-fg")}
                >
                  {o.label}
                </Link>
              );
            })}
          </p>

          {filters.tab === "new" && (data.eligibilityCount.INELIGIBLE ?? 0) > 0 && !filters.eligibility ? (
            <Notice tone="neutral">
              {data.eligibilityCount.INELIGIBLE} {data.eligibilityCount.INELIGIBLE === 1 ? "vaga tem" : "vagas têm"} impedimento para este perfil (idade, autorização de trabalho
              ou local). Elas continuam na lista, marcadas, para você conferir o motivo.
            </Notice>
          ) : null}

          {data.rows.length === 0 ? (
            <div className="surface">
              <EmptyState icon={<Search />} title="Nada aqui" description={filtered ? "Nenhuma vaga com esses filtros." : "Nenhuma vaga nesta lista."} />
            </div>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {data.rows.map((m) => (
                <PostingCard
                  key={m.id}
                  posting={m.opportunity}
                  matchId={m.id}
                  eligibility={{ status: m.eligibilityStatus, summary: m.eligibility.summary }}
                  score={m.aiScore !== null && m.aiRecommendation ? { value: m.aiScore, recommendation: m.aiRecommendation } : null}
                  unseen={m.status === "NEW" && !m.seenAt}
                  foundAt={m.firstMatchedAt}
                  foundVia={m.foundVia}
                  now={now}
                >
                  {m.application ? (
                    <OpenApplication application={m.application} />
                  ) : (
                    <>
                      {m.status !== "DISCARDED" ? <StartApplication profileId={profile.id} matchId={m.id} variant="secondary" size="sm" /> : null}
                      <MatchActions profileId={profile.id} matchId={m.id} status={m.status} />
                    </>
                  )}
                </PostingCard>
              ))}
            </ul>
          )}

          <Pagination page={filters.page} pages={data.pages} total={`${data.total.toLocaleString("pt-BR")} vagas`} hrefOf={(page) => hrefWith(filters, { pagina: String(page) })} />
        </div>
      )}
    </>
  );
}
