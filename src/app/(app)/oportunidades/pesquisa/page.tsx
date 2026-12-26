import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Briefcase, Radar, Search, SlidersHorizontal } from "lucide-react";
import { countryName } from "@/lib/countries";
import { inPlace } from "@/lib/place-text";
import { listText, pluralize } from "@/lib/utils";
import type { SearchParams } from "@/lib/search-params";
import { requireUser } from "@/modules/auth/dal";
import { refreshJobSourcesAction, searchJobsAction } from "@/modules/job-search/actions";
import { EMPTY_SEARCH, isBlank, searchFilters, type JobSearch } from "@/modules/job-search/criteria";
import { interpretJobs } from "@/modules/job-search/interpret";
import { indexedJobSearches, outboundJobSearches } from "@/modules/job-search/outbound";
import { JOB_SLUGS, jobSearchHref, parseJobParams, type JobView } from "@/modules/job-search/params";
import { jobSourceStates } from "@/modules/job-search/refresh";
import { searchJobs, type JobSearchResult, type NearbyJobs } from "@/modules/job-search/search";
import { AD_LANGUAGES, MAX_AGE_OPTIONS, SENIORITY_OPTIONS, SOURCE_OPTIONS } from "@/modules/operations/options";
import { profileHome, profileTimeZone } from "@/modules/events/settings";
import { CONTRACT_TYPE_LABELS, options, WORK_MODE_LABELS } from "@/modules/profiles/labels";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { eligibilityContextFor } from "@/modules/search/profile-context";
import { AREA_OPTIONS } from "@/modules/sources/areas";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState, PageHeader } from "@/components/ui/layout";
import { Pagination } from "@/components/ui/pagination";
import { OpenApplication, StartApplication } from "@/components/applications/start-button";
import { JobFilterForm } from "@/components/opportunities/job-filter-form";
import { MatchActions } from "@/components/opportunities/match-actions";
import { PostingCard } from "@/components/opportunities/posting-card";
import { RegisterLink } from "@/components/opportunities/register-link";
import { SaveFound } from "@/components/opportunities/save-found";
import { ActiveFilters, Examples, LeftOut, NearbyList, OutboundLinks, type NearbyRow } from "@/components/search/parts";
import { PhraseBox } from "@/components/search/phrase-box";
import { SourceStatus } from "@/components/search/source-status";

export const metadata: Metadata = { title: "Pesquisar vagas" };
// As fontes são consultadas depois da resposta, e "Candidatar-se" lê o formulário da vaga, dentro deste limite.
export const maxDuration = 300;

/** Mostram que dá para dizer o tipo, a área, o lugar e a data de uma vez. */
const EXAMPLES = ["Estágio em marketing em Belo Horizonte", "Suporte técnico remoto no Brasil", "Trabalho de verão na Europa", "Jovem aprendiz em São Paulo nas últimas 2 semanas"];

const jobs = (n: number) => pluralize(n, "vaga", "vagas");

/** "o contrato ou o nível": o que a pesquisa pede e muitos anúncios não dizem. */
const askedDetails = (c: JobSearch) => listText([...(c.areas.length ? ["a área"] : []), ...(c.contractTypes.length ? ["o contrato"] : []), ...(c.seniorities.length ? ["o nível"] : [])], "ou");

function nearbyText(n: NearbyJobs): [label: string, detail: string | null] {
  switch (n.kind) {
    case "description":
      return ["Também na descrição", "mais vagas, com mais ruído"];
    case "remote":
      return ["Remotas", n.country ? `abertas a quem mora ${inPlace(n.country)}` : null];
    case "country":
      return [countryName(n.country!), "o país inteiro"];
    case "anywhere":
      return ["Qualquer lugar", null];
    case "mode":
      return ["Qualquer modalidade", "também presenciais e híbridas"];
    case "level":
      return ["Qualquer contrato e nível", null];
    case "area":
      return ["Qualquer área", null];
    case "date":
      return ["Qualquer data", null];
  }
}

export default async function JobSearchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const user = await requireUser();
  const [profiles, activeId, params] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId), searchParams]);
  const profile = profiles.find((p) => p.id === activeId);
  if (!profile)
    return (
      <>
        <PageHeader title="Pesquisar vagas" />
        <div className="surface">
          <EmptyState
            icon={<Search />}
            title="Primeiro, crie um perfil"
            description="As vagas são avaliadas para uma pessoa, e as que você salvar ficam no perfil dela."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const now = new Date();
  const view = parseJobParams(params);
  const c = view.criteria;
  const blank = isBlank(c);
  const href = jobSearchHref(view);
  /** Endereço de uma variação desta pesquisa. */
  const linkTo = (changes: Partial<JobView>) => jobSearchHref({ ...view, phrase: "", page: 1, ...changes });
  const home = await profileHome(profile.id);
  const understood = view.phrase ? interpretJobs(view.phrase, { home: home.city }) : null;
  const [result, states, credentials] = await Promise.all([
    blank ? null : eligibilityContextFor(profile.id).then((ctx) => searchJobs(profile.id, view, { ctx, now })),
    blank ? [] : profileTimeZone(profile.id).then((timeZone) => jobSourceStates(c, { userId: user.id, residence: home.country }, { now, timeZone })),
    credentialStatus(user.id),
  ]);
  const reading = states.some((s) => s.due || s.reading);
  const outbound = outboundJobSearches(c, home.country);
  const indexed = indexedJobSearches(c, home.country);

  return (
    <>
      <PageHeader
        eyebrow={`Oportunidades · ${profile.label}`}
        title="Pesquisar vagas"
        description="Uma busca na hora, sem criar uma operação. A vaga só entra nas suas oportunidades quando você salva."
        actions={<RegisterLink profileId={profile.id} profileLabel={profile.label} />}
      />

      <div className="flex flex-col gap-4">
        <PhraseBox action={searchJobsAction} profileId={profile.id} phrase={view.phrase} label="Que vaga você procura" placeholder="Ex.: estágio em marketing em Belo Horizonte" />
        {blank ? <Examples items={EXAMPLES.map((phrase) => ({ phrase, href: jobSearchHref({ criteria: interpretJobs(phrase, { home: home.city }).criteria, phrase }) }))} /> : null}
        <LeftOut parts={understood && (blank || JSON.stringify(understood.criteria) === JSON.stringify(c)) ? understood.ignored : []} />
        <ActiveFilters filters={searchFilters(c).map((f) => ({ label: f.label, href: linkTo({ criteria: f.without }) }))} clearHref={linkTo({ criteria: EMPTY_SEARCH, uninformed: false })} />

        <Disclosure icon={<SlidersHorizontal />} title="Filtros" summary="Palavras, área, contrato, nível, lugar, modalidade, data e idioma">
          <JobFilterForm
            // Os campos guardam o que está sendo escolhido: numa pesquisa nova, começam de novo.
            key={href}
            areas={AREA_OPTIONS.map((o) => ({ value: JOB_SLUGS.area(o.value), label: o.label }))}
            contracts={options(CONTRACT_TYPE_LABELS).map((o) => ({ value: JOB_SLUGS.contract(o.value as keyof typeof CONTRACT_TYPE_LABELS), label: o.label }))}
            levels={SENIORITY_OPTIONS.map((o) => ({ value: JOB_SLUGS.level(o.value), label: o.label }))}
            modes={options(WORK_MODE_LABELS).map((o) => ({ value: JOB_SLUGS.mode(o.value as keyof typeof WORK_MODE_LABELS), label: o.label }))}
            languages={[...AD_LANGUAGES]}
            ages={MAX_AGE_OPTIONS.map((o) => ({ value: o.value === "any" ? "" : o.value, label: o.label }))}
            values={{
              ...c,
              areas: c.areas.map((x) => JOB_SLUGS.area(x as Parameters<typeof JOB_SLUGS.area>[0])),
              contractTypes: c.contractTypes.map(JOB_SLUGS.contract),
              seniorities: c.seniorities.map((x) => JOB_SLUGS.level(x as Parameters<typeof JOB_SLUGS.level>[0])),
              workModes: c.workModes.map(JOB_SLUGS.mode),
              maxAgeDays: MAX_AGE_OPTIONS.some((o) => o.value === String(c.maxAgeDays)) ? String(c.maxAgeDays) : "",
              uninformed: view.uninformed,
            }}
          />
        </Disclosure>

        {result ? (
          <>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <SourceStatus
                key={href}
                refresh={refreshJobSourcesAction.bind(null, profile.id, href)}
                arriving="as vagas novas entram na lista"
                due={states.some((s) => s.due)}
                reading={states.some((s) => s.reading)}
                more={states.some((s) => s.more)}
                sources={states.map((s) => ({ source: s.source, label: s.label, status: s.status, message: s.message, site: SOURCE_INFO[s.source].site || null, license: null }))}
              />
              <Link href={`/operacoes/nova?origem=pesquisa&${href.split("?")[1] ?? ""}`} className={buttonClass("ghost", "sm", "shrink-0 self-start max-sm:-ml-3")}>
                <Radar aria-hidden /> Salvar como operação
              </Link>
            </div>
            <Results result={result} view={view} linkTo={linkTo} reading={reading} profileId={profile.id} now={now} hasOutbound={outbound.length > 0} />
            <Pagination page={result.page} pages={result.pages} hrefOf={(page) => linkTo({ page, phrase: view.phrase })} />
          </>
        ) : (
          <Coverage keyed={Object.keys(credentials)} />
        )}

        {outbound.length ? (
          <section aria-label="Outros sites" className="surface">
            <OutboundLinks items={outbound} indexed={indexed}>
              O Farol não pesquisa neles, e eles têm muitas vagas que as fontes acima não têm. O Google às vezes mostra uma que já encerrou. Achou uma boa? Copie o endereço e use “Registrar por link”: ela entra nas
              suas oportunidades, avaliada como as outras.
            </OutboundLinks>
          </section>
        ) : null}
      </div>
    </>
  );
}

/** Antes da primeira busca: onde ela procura, e o que fica de fora. */
function Coverage({ keyed }: { keyed: string[] }) {
  const without = SOURCE_OPTIONS.filter((o) => o.needsKey && !keyed.includes(o.value)).map((o) => o.label);
  const sources = SOURCE_OPTIONS.filter((o) => o.value !== "jobtech" && !without.includes(o.label)).map((o) => o.label);
  return (
    <div className="flex max-w-2xl flex-col gap-2 text-[13px] leading-relaxed text-fg-subtle">
      <p>
        A busca olha as vagas que o Farol já guardou e consulta na hora {listText(sources)}. Com a Suécia entre os países, também o serviço público de empregos de lá.
      </p>
      <p>
        Não é a internet inteira: LinkedIn, Indeed e Gupy, por exemplo, não oferecem busca para outros programas. Para esses, a página traz um atalho com a mesma busca.
        {without.length ? (
          <>
            {" "}
            {listText(without)} {without.length > 1 ? "entram" : "entra"} com uma chave gratuita, sua:{" "}
            <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
              cadastrar
            </Link>
            .
          </>
        ) : null}
      </p>
    </div>
  );
}

function Results({
  result,
  view,
  linkTo,
  reading,
  profileId,
  now,
  hasOutbound,
}: {
  result: JobSearchResult;
  view: JobView;
  linkTo: (changes: Partial<JobView>) => string;
  reading: boolean;
  profileId: string;
  now: Date;
  hasOutbound: boolean;
}) {
  const c = view.criteria;
  const rows = result.nearby.map((n): NearbyRow => {
    const [label, detail] = nearbyText(n);
    return { label, detail, count: jobs(n.count), href: linkTo({ criteria: n.criteria }) };
  });
  const uninformed = result.uninformed ? (
    <p className="px-1 text-[13px] text-fg-subtle">
      {jobs(result.uninformed)} {result.uninformed === 1 ? "não diz" : "não dizem"} {askedDetails(c)} e {result.uninformed === 1 ? "ficou" : "ficaram"} de fora.{" "}
      <Link href={linkTo({ uninformed: true })} className="text-accent hover:underline">
        Ver também
      </Link>
    </p>
  ) : null;

  if (!result.items.length)
    return (
      <>
        <section aria-label="Resultado da busca" className="surface overflow-hidden">
          <EmptyState
            icon={<Briefcase />}
            title={reading ? "Nenhuma vaga até agora" : "Nenhuma vaga com estes filtros"}
            description={
              reading ? "Ainda há fontes sendo consultadas para esta busca. A lista se atualiza sozinha." : `As fontes abertas não cobrem todas as vagas que existem.${hasOutbound ? " Procure também nos sites logo abaixo." : ""}`
            }
          />
          <NearbyList rows={rows} />
        </section>
        {uninformed}
      </>
    );
  return (
    <>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px] text-fg-subtle">
        <span>
          <span className="num font-medium text-fg">{jobs(result.total)}</span>, das mais recentes às mais antigas
        </span>
        {result.atHome ? (
          <Link href={linkTo({ criteria: { ...c, countries: [result.atHome.country] } })} className="text-accent hover:underline">
            Só para quem mora {inPlace(result.atHome.country)} ({result.atHome.count.toLocaleString("pt-BR")})
          </Link>
        ) : null}
      </p>
      <ul className="flex flex-col gap-2.5" aria-label="Vagas encontradas">
        {result.items.map(({ posting, evaluation, match }) => (
          <PostingCard
            key={posting.id}
            posting={posting}
            matchId={match?.id ?? null}
            eligibility={{ status: evaluation.eligibilityStatus, summary: evaluation.eligibility.summary }}
            foundAt={posting.firstSeenAt}
            now={now}
          >
            {match?.application ? (
              <OpenApplication application={match.application} />
            ) : match ? (
              <>
                {match.status !== "DISCARDED" ? <StartApplication profileId={profileId} matchId={match.id} variant="secondary" size="sm" /> : null}
                <MatchActions profileId={profileId} matchId={match.id} status={match.status} />
              </>
            ) : (
              <>
                <StartApplication profileId={profileId} opportunityId={posting.id} variant="secondary" size="sm" />
                <SaveFound profileId={profileId} opportunityId={posting.id} />
              </>
            )}
          </PostingCard>
        ))}
      </ul>
      {uninformed}
      {rows.length ? (
        <section aria-label="Buscas parecidas" className="surface overflow-hidden [&>h2]:border-t-0">
          <NearbyList rows={rows} />
        </section>
      ) : null}
    </>
  );
}
