import Link from "@/components/ui/link";
import { Briefcase, Mail, Radar, Search, SlidersHorizontal } from "lucide-react";
import { ofPlace } from "@/lib/place-text";
import type { SearchParams } from "@/lib/search-params";
import { cn, pluralize } from "@/lib/utils";
import { prisma } from "@/lib/db";
import { requireUser } from "@/modules/auth/dal";
import type { JobSearch } from "@/modules/job-search/criteria";
import { jobSearchHref } from "@/modules/job-search/params";
import {
  ALL_TITLE,
  kindContracts,
  listFilters,
  opportunitiesHref,
  parseFilters,
  STATUS_TABS,
  withoutFilters,
  type OpportunityFilters,
  type OpportunityPage,
  type StatusTab,
} from "@/modules/opportunities/filters";
import { sourceName } from "@/modules/opportunities/present";
import { listMatches } from "@/modules/opportunities/service";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { ButtonLink } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState, Notice, PageHeader } from "@/components/ui/layout";
import { Pagination } from "@/components/ui/pagination";
import { OpenApplication, StartApplication } from "@/components/applications/start-button";
import { QuickSearch } from "@/components/search/filter-form";
import { ActiveFilters } from "@/components/search/parts";
import { ListFilterForm } from "./list-filter-form";
import { MatchActions } from "./match-actions";
import { PostingCard } from "./posting-card";
import { RegisterLink } from "./register-link";

const jobs = (n: number) => pluralize(n, "vaga", "vagas");

/** Uma aba sem nada, com a lista tendo vagas em outras. */
const EMPTY_TABS: Record<StatusTab, string> = { new: "Nenhuma vaga nova", saved: "Nenhuma vaga salva", all: "Todas foram descartadas", discarded: "Nenhuma vaga descartada" };

interface PageText {
  description: string;
  /** Quando não há nenhuma. */
  none: string;
  /** Uma pesquisa que acha mais vagas como estas. */
  search: { label: string; criteria: Partial<JobSearch> };
}

function pageText(at: OpportunityPage, home: string): PageText {
  switch (at.slug) {
    case "estagios":
      return {
        description: "Vagas de estágio encontradas para este perfil, em qualquer lugar.",
        none: "Nenhum estágio encontrado ainda",
        search: { label: "Pesquisar estágios", criteria: { contractTypes: [...kindContracts("estagios")] } },
      };
    case "programas-de-formacao":
      return {
        description: "Vagas de trainee e de jovem aprendiz encontradas para este perfil.",
        none: "Nenhum programa de formação encontrado ainda",
        search: { label: "Pesquisar programas", criteria: { contractTypes: [...kindContracts("programas-de-formacao")] } },
      };
    case "internacionais":
      return {
        description: "Vagas em outros países, com a situação de visto e de autorização de trabalho de cada uma. As remotas ficam em Todas as oportunidades.",
        none: `Nenhuma vaga fora ${ofPlace(home)} encontrada ainda`,
        search: { label: "Pesquisar no exterior", criteria: { excludedCountries: [home], workModes: ["ONSITE", "HYBRID"] } },
      };
    default:
      return {
        description: "Vagas de emprego encontradas para este perfil. As que não dizem o tipo de contrato também ficam aqui.",
        none: "Nenhum emprego encontrado ainda",
        search: { label: "Pesquisar vagas", criteria: {} },
      };
  }
}

/** A lista de vagas do perfil: a mesma tela em Todas as oportunidades e nas páginas de cada tipo. */
export async function OpportunityListPage({ params, at = null }: { params: SearchParams; at?: OpportunityPage | null }) {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  const title = at?.title ?? ALL_TITLE;
  if (!profile)
    return (
      <>
        <PageHeader title={title} />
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

  const filters = parseFilters(params, at);
  const [data, operations, sources] = await Promise.all([
    listMatches(user.id, profile.id, filters, at),
    prisma.searchOperation.findMany({ where: { profileId: profile.id, kind: "JOBS" }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    prisma.$queryRaw<{ source: string }[]>`SELECT DISTINCT unnest("foundVia") AS source FROM "OpportunityMatch" WHERE "profileId" = ${profile.id} ORDER BY 1`,
  ]);
  const now = new Date();
  const { NEW = 0, SAVED = 0, DISCARDED = 0 } = data.statusCount;
  const tabCount = { new: NEW, saved: SAVED, discarded: DISCARDED, all: NEW + SAVED };
  const page = at && pageText(at, data.home);
  /** Endereço desta lista com mudanças. Toda mudança volta para a primeira página. */
  const linkTo = (changes: Partial<OpportunityFilters>) => opportunitiesHref({ ...filters, page: 1, ...changes }, at);
  const clear = opportunitiesHref(withoutFilters(filters, at), at);
  const active = listFilters(filters, { home: data.home, operation: (id) => operations.find((o) => o.id === id)?.name ?? "Operação excluída", source: sourceName }, at);
  const searchHref = jobSearchHref({ criteria: page?.search.criteria });
  const query = searchHref.split("?")[1];
  const search = (
    <ButtonLink href={searchHref}>
      <Search aria-hidden /> {page?.search.label ?? "Pesquisar vagas"}
    </ButtonLink>
  );

  return (
    <>
      <PageHeader
        eyebrow={`Oportunidades · ${profile.label}`}
        title={title}
        description={page?.description ?? "Vagas encontradas pelas operações deste perfil, com a elegibilidade calculada pelos dados reais dele: idade, cidadanias, autorizações de trabalho e idiomas."}
        actions={
          at ? (
            search
          ) : (
            <>
              <RegisterLink profileId={profile.id} profileLabel={profile.label} />
              <ButtonLink href="/configuracoes/integracoes/alertas" variant="ghost">
                <Mail aria-hidden /> Alertas por e-mail
              </ButtonLink>
              {search}
            </>
          )
        }
      />

      {NEW + SAVED + DISCARDED === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<Briefcase />}
            title={page?.none ?? (operations.length ? "Nenhuma vaga encontrada ainda" : "Nenhuma operação de busca ainda")}
            description={
              page
                ? "Crie uma operação para o Farol procurar sozinho, ou faça uma pesquisa avulsa e salve só as que servirem."
                : operations.length
                  ? "As operações automáticas rodam sozinhas, na frequência que você escolheu. Para não esperar, abra a operação e use “Buscar agora” ou faça uma pesquisa avulsa."
                  : "Crie uma operação com as palavras-chave e os países que interessam: o Farol consulta as fontes e traz as vagas para cá. Ou faça uma pesquisa avulsa e salve só as que servirem."
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href={query ? `/operacoes/nova?origem=pesquisa&${query}` : operations.length && !page ? "/operacoes" : "/operacoes/nova"} variant="accent">
                  <Radar aria-hidden /> {operations.length && !page ? "Ver operações" : "Criar operação"}
                </ButtonLink>
                {search}
              </div>
            }
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <nav aria-label="Situação" className="flex flex-wrap gap-1.5 border-b border-line pb-3">
            {STATUS_TABS.map((t) => (
              <Link
                key={t.value}
                href={linkTo({ tab: t.value, eligibility: null })}
                aria-current={filters.tab === t.value ? "page" : undefined}
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors",
                  filters.tab === t.value ? "bg-white/[0.08] font-medium text-fg" : "text-fg-muted hover:bg-white/[0.04] hover:text-fg",
                )}
              >
                {t.label}
                <span className="num text-xs text-fg-subtle">{tabCount[t.value]}</span>
              </Link>
            ))}
          </nav>

          <QuickSearch href={linkTo({ q: null })} name="q" label="Cargo ou empresa" defaultValue={filters.q ?? ""} />
          <ActiveFilters filters={active.map((f) => ({ label: f.label, href: linkTo(f.without) }))} clearHref={clear} />
          <Disclosure icon={<SlidersHorizontal />} title="Filtros" summary={at?.fixed.kinds ? "Área, lugar, elegibilidade, operação e fonte" : at ? "Tipo, área, país, elegibilidade, operação e fonte" : "Tipo, área, lugar, elegibilidade, operação e fonte"}>
            <ListFilterForm
              // Os campos guardam o que está sendo escolhido: com outros filtros, começam de novo.
              key={linkTo({})}
              filters={filters}
              at={at}
              breakdown={data.breakdown}
              eligibility={data.eligibilityCount}
              home={data.home}
              operations={operations}
              sources={sources.map((s) => s.source)}
            />
          </Disclosure>

          {filters.tab === "new" && (data.eligibilityCount.INELIGIBLE ?? 0) > 0 && !filters.eligibility ? (
            <Notice tone="neutral">
              {data.eligibilityCount.INELIGIBLE} {data.eligibilityCount.INELIGIBLE === 1 ? "vaga tem" : "vagas têm"} impedimento para este perfil (idade, escolaridade, autorização de
              trabalho ou local). Elas continuam na lista, marcadas, para você conferir o motivo.
            </Notice>
          ) : null}

          {data.rows.length ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] text-fg-subtle">
                <p className="px-1">
                  <span className="num font-medium text-fg">{jobs(data.total)}</span>
                  {at ? null : (
                    <>
                      {" · "}
                      <Link href={`/candidaturas?ver=numeros${filters.operationId ? `&operacao=${encodeURIComponent(filters.operationId)}` : ""}`} className="text-accent hover:underline">
                        Ver gráficos
                      </Link>
                    </>
                  )}
                </p>
                <p className="flex flex-wrap items-center gap-1.5 text-xs">
                  Ordenar:
                  {(["recent", "score"] as const).map((sort) => (
                    <Link
                      key={sort}
                      href={linkTo({ sort })}
                      aria-current={filters.sort === sort ? "true" : undefined}
                      className={cn("rounded-md px-2 py-1", filters.sort === sort ? "bg-white/[0.08] text-fg" : "hover:bg-white/[0.04] hover:text-fg")}
                    >
                      {sort === "recent" ? "Mais recentes" : "Maior nota da IA"}
                    </Link>
                  ))}
                </p>
              </div>
              <ul className="flex flex-col gap-2.5" aria-label="Vagas">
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
              <Pagination page={data.page} pages={data.pages} hrefOf={(n) => linkTo({ page: n })} />
            </>
          ) : (
            <div className="surface">
              {active.length && tabCount[filters.tab] ? (
                <EmptyState
                  icon={<Search />}
                  title="Nenhuma vaga com estes filtros"
                  description={`Sem eles, esta lista tem ${jobs(tabCount[filters.tab])}.`}
                  action={<ButtonLink href={clear}>Tirar os filtros</ButtonLink>}
                />
              ) : (
                <EmptyState icon={<Briefcase />} title={EMPTY_TABS[filters.tab]} />
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
