import { Fragment } from "react";
import Link from "@/components/ui/link";
import { CalendarDays, CalendarSearch, Radar, Rss, SlidersHorizontal } from "lucide-react";
import { calculateAge } from "@/lib/dates";
import { prisma } from "@/lib/db";
import type { SearchParams } from "@/lib/search-params";
import { requireUser } from "@/modules/auth/dal";
import { discoverEventsAction, refreshEventSourcesAction } from "@/modules/events/actions";
import { CATEGORY_OPTIONS, categoryLabel, categorySlug, type EventCategory } from "@/modules/events/categories";
import { DEFAULT_HORIZON, EMPTY_CRITERIA, HORIZON_OPTIONS, placeCodeLabel, type EventCriteria } from "@/modules/events/criteria";
import { interpretQuery } from "@/modules/events/interpret";
import { outboundSearches } from "@/modules/events/outbound";
import { eventHref, FORMAT_PARAM, parseEventParams, withHomeCountry, type EventView } from "@/modules/events/params";
import { FORMAT_LABELS, monthTitle, shownDays } from "@/modules/events/present";
import { sourceStates } from "@/modules/events/refresh";
import { EVENT_SOURCE_INFO } from "@/modules/events/registry";
import { searchEvents, type EventListItem } from "@/modules/events/search";
import { profileHome, profileTimeZone } from "@/modules/events/settings";
import { dayIso } from "@/modules/events/timing";
import { DEFAULT_EVENT_SOURCES, isEventSource } from "@/modules/events/types";
import { webPages, webQueryKey } from "@/modules/events/web";
import { webQuery } from "@/modules/events/web-query";
import { AD_LANGUAGES } from "@/modules/operations/options";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { credentialStatus } from "@/modules/search/credentials";
import { zonedParts } from "@/lib/timezone";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState, Notice, PageHeader, Panel } from "@/components/ui/layout";
import { Pagination } from "@/components/ui/pagination";
import { ActiveFilters, Examples, LeftOut, OutboundLinks } from "@/components/search/parts";
import { PhraseBox } from "@/components/search/phrase-box";
import { SourceStatus } from "@/components/search/source-status";
import { EventListScope } from "./event-list";
import { EventRow, type RowContext } from "./event-row";
import { EventFilterForm } from "./filter-form";
import { MarkEventsSeen } from "./mark-seen";
import { Hints, NothingFound, plural } from "./nearby";
import { RegisterEventLink } from "./register-event-link";
import { WebPageList } from "./web-pages";
import { WebSearchButton } from "./web-search-button";

/** As frases de exemplo do projeto: mostram que dá para dizer tema, lugar, preço e prazo de uma vez. */
const EXAMPLES = ["Eventos de empreendedorismo em São Paulo nos próximos 60 dias", "Workshops gratuitos de inteligência artificial na Europa", "Eventos de desenvolvimento de software em Juiz de Fora"];

interface FixedCategory {
  code: EventCategory;
  path: string;
}

const horizonLabel = (days: number) => (days === DEFAULT_HORIZON ? "1 ano" : days === 180 ? "6 meses" : `${days} dias`);
const br = (iso: string) => iso.split("-").reverse().join("/");

/** Filtros em vigor, cada um com a versão da busca sem ele. */
function activeFilters(c: EventCriteria, fixed: FixedCategory | null): { label: string; without: EventCriteria }[] {
  const drop = <K extends "categories" | "keywords" | "excludedKeywords" | "cities" | "places" | "excludedCountries" | "formats" | "languages">(key: K, value: string) => ({ ...c, [key]: (c[key] as string[]).filter((x) => x !== value) });
  const words = c.keywords.length > 3 ? [{ label: `${c.keywords[0]} e termos parecidos`, without: { ...c, keywords: [] } }] : c.keywords.map((w) => ({ label: `“${w}”`, without: drop("keywords", w) }));
  const when =
    c.from && c.until ? (c.from === c.until ? br(c.from) : `${br(c.from)} a ${br(c.until)}`)
    : c.until ? `Até ${br(c.until)}`
    : c.from ? `A partir de ${br(c.from)}`
    : c.horizonDays ? `Próximos ${horizonLabel(c.horizonDays)}`
    : null;
  return [
    ...c.categories.filter((x) => x !== fixed?.code).map((x) => ({ label: categoryLabel(x), without: drop("categories", x) })),
    ...words,
    ...c.cities.map((x) => ({ label: x, without: drop("cities", x) })),
    ...c.places.map((x) => ({ label: placeCodeLabel(x), without: drop("places", x) })),
    ...c.formats.map((x) => ({ label: FORMAT_LABELS[x], without: drop("formats", x) })),
    ...(when ? [{ label: when, without: { ...c, from: null, until: null, horizonDays: null } }] : []),
    ...(c.freeOnly ? [{ label: "Gratuitos", without: { ...c, freeOnly: false } }] : []),
    ...c.languages.map((x) => ({ label: `Em ${AD_LANGUAGES.find((l) => l.value === x)?.label.toLowerCase() ?? x}`, without: drop("languages", x) })),
    ...c.excludedCountries.map((x) => ({ label: `Fora: ${placeCodeLabel(x)}`, without: drop("excludedCountries", x) })),
    ...c.excludedKeywords.map((x) => ({ label: `Sem “${x}”`, without: drop("excludedKeywords", x) })),
  ];
}

/** Eventos da página agrupados pelo mês em que começam; os que já começaram vêm antes. */
function byMonth(items: EventListItem[], timeZone: string, now: Date): { title: string; items: EventListItem[] }[] {
  const today = dayIso(zonedParts(now, timeZone));
  const groups: { title: string; items: EventListItem[] }[] = [];
  for (const e of items) {
    const { start } = shownDays(e, timeZone);
    const title = dayIso(start) < today ? "Em andamento" : monthTitle(start);
    const last = groups[groups.length - 1];
    if (last?.title === title) last.items.push(e);
    else groups.push({ title, items: [e] });
  }
  return groups;
}

/** Descobrir eventos: a mesma tela na busca geral e na página de cada categoria. */
export async function EventSearchPage({ params, fixedCategory = null, description }: { params: SearchParams; fixedCategory?: EventCategory | null; description: string }) {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  const fixed: FixedCategory | null = fixedCategory ? { code: fixedCategory, path: `/eventos/categoria/${categorySlug(fixedCategory)}` } : null;
  const title = fixed ? categoryLabel(fixed.code) : "Descobrir eventos";
  if (!profile)
    return (
      <>
        <PageHeader title={title} />
        <div className="surface">
          <EmptyState
            icon={<CalendarSearch />}
            title="Primeiro, crie um perfil"
            description="Os eventos salvos, os lembretes e o calendário são de uma pessoa."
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
  const [timeZone, home] = await Promise.all([profileTimeZone(profile.id), profileHome(profile.id)]);
  const asked = parseEventParams(params);
  if (fixed && !asked.criteria.categories.includes(fixed.code)) asked.criteria.categories = [fixed.code, ...asked.criteria.categories];
  const view = withHomeCountry(asked, home.country);
  const c = view.criteria;

  /** Endereço de uma variação desta busca. Continua na página da categoria enquanto ela for a única. */
  const linkTo = (changes: Partial<EventView>): string => {
    const next = { ...view, phrase: "", page: 1, dismissed: false, ...changes };
    const onlyFixed = fixed && next.criteria.categories.length === 1 && next.criteria.categories[0] === fixed.code;
    return onlyFixed ? eventHref({ ...next, criteria: { ...next.criteria, categories: [] } }, fixed.path) : eventHref(next);
  };
  const withCriteria = (criteria: EventCriteria) => linkTo({ criteria });
  /** Todos os filtros em vigor, para as ações que precisam repetir a busca. */
  const fullHref = eventHref(view);

  const query = webQuery(c, { timeZone, now });
  const [result, states, credentials, scope, pages] = await Promise.all([
    searchEvents(profile.id, { criteria: c, uncategorized: view.uncategorized, dismissed: view.dismissed, agenda: view.agenda, operationId: view.operationId, page: view.page }, { timeZone, now }),
    sourceStates(c, { sources: DEFAULT_EVENT_SOURCES, now, timeZone }),
    credentialStatus(user.id),
    loadScope(profile.id, view),
    query ? webPages(profile.id, { queryKey: webQueryKey(query) }, now) : [],
  ]);
  const scoped = Boolean(view.agenda || view.operationId);
  const filters = activeFilters(c, fixed);
  const understood = view.phrase ? interpretQuery(view.phrase, { now, timeZone, home: home.city }) : null;
  const ignored = understood && JSON.stringify(understood.criteria) === JSON.stringify(c) ? understood.ignored : [];
  const untouched = !view.phrase && !scoped && !fixed && filters.every((f) => home.country !== null && f.label === placeCodeLabel(home.country));
  const ctx: RowContext = { profileId: profile.id, timeZone, now, age: profile.personal?.birthDate ? calculateAge(profile.personal.birthDate) : null };
  const options = { themes: CATEGORY_OPTIONS.themes.map(({ value, label }) => ({ value, label })), types: CATEGORY_OPTIONS.types.map(({ value, label }) => ({ value, label })) };
  const saveHref = `/operacoes/nova?tipo=eventos&${fullHref.split("?")[1] ?? ""}`;

  return (
    <>
      <PageHeader
        eyebrow={`Eventos · ${profile.label}`}
        title={title}
        description={description}
        actions={
          <>
            <RegisterEventLink profileId={profile.id} profileLabel={profile.label} options={options} />
            <ButtonLink href="/eventos/agendas" variant="ghost">
              <Rss aria-hidden /> Agendas
            </ButtonLink>
            <ButtonLink href="/eventos/calendario">
              <CalendarDays aria-hidden /> Calendário
            </ButtonLink>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <PhraseBox action={discoverEventsAction} profileId={profile.id} phrase={view.phrase} label="O que você procura" placeholder="Ex.: workshops gratuitos de IA na Europa" />
        {untouched ? <Examples items={EXAMPLES.map((phrase) => ({ phrase, href: eventHref({ criteria: interpretQuery(phrase, { now, timeZone, home: home.city }).criteria, phrase }) }))} /> : null}
        <LeftOut parts={ignored} />

        {scope ? (
          <Notice tone="accent" icon={scope.kind === "operation" ? <Radar /> : <Rss />}>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {scope.kind === "operation" ? "Eventos encontrados pela operação " : "Eventos da agenda "}
                <Link href={scope.href} className="font-medium text-fg hover:text-accent">
                  {scope.label}
                </Link>
                .
              </span>
              {scope.kind === "operation" && result.items.some((e) => e.isNew) ? <MarkEventsSeen profileId={profile.id} operationId={scope.id} /> : null}
              <Link href={fixed?.path ?? "/eventos"} className="text-accent hover:underline">
                Ver todos os eventos
              </Link>
            </span>
          </Notice>
        ) : null}

        <ActiveFilters filters={filters.map((f) => ({ label: f.label, href: withCriteria(f.without) }))} clearHref={withCriteria({ ...EMPTY_CRITERIA, categories: fixed ? [fixed.code] : [] })} />

        <Disclosure icon={<SlidersHorizontal />} title="Filtros" summary="Assunto, tipo, lugar, datas, preço, modalidade e idioma">
          <EventFilterForm
            // Os campos guardam o que está sendo escolhido: numa busca nova, começam de novo.
            key={fullHref}
            themes={CATEGORY_OPTIONS.themes.map(({ slug, label }) => ({ value: slug, label }))}
            types={CATEGORY_OPTIONS.types.map(({ slug, label }) => ({ value: slug, label }))}
            formats={(["ONSITE", "ONLINE", "HYBRID"] as const).map((f) => ({ value: FORMAT_PARAM[f], label: FORMAT_LABELS[f] }))}
            languages={[...AD_LANGUAGES]}
            periods={[...HORIZON_OPTIONS.filter((d) => d !== DEFAULT_HORIZON).map((d) => ({ value: String(d), label: horizonLabel(d) })), { value: "", label: horizonLabel(DEFAULT_HORIZON) }]}
            fixed={fixed ? { slug: categorySlug(fixed.code), path: fixed.path } : null}
            keep={[...(view.agenda ? [{ name: "agenda", value: view.agenda }] : []), ...(view.operationId ? [{ name: "operacao", value: view.operationId }] : [])]}
            values={{
              categories: c.categories.map(categorySlug),
              keywords: c.keywords,
              excludedKeywords: c.excludedKeywords,
              cities: c.cities,
              places: c.places,
              excludedCountries: c.excludedCountries,
              formats: c.formats.map((f) => FORMAT_PARAM[f]),
              period: c.horizonDays && (HORIZON_OPTIONS as readonly number[]).includes(c.horizonDays) && c.horizonDays !== DEFAULT_HORIZON ? String(c.horizonDays) : "",
              from: c.from ?? "",
              until: c.until ?? "",
              freeOnly: c.freeOnly,
              languages: c.languages,
              uncategorized: view.uncategorized,
            }}
          />
        </Disclosure>

        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          {scoped || view.dismissed ? (
            <span />
          ) : (
            <SourceStatus
              key={fullHref}
              refresh={refreshEventSourcesAction.bind(null, profile.id, fullHref)}
              arriving="os eventos novos entram na lista"
              due={states.some((s) => s.due)}
              reading={states.some((s) => s.reading)}
              sources={states.map((s) => {
                const info = isEventSource(s.source) ? EVENT_SOURCE_INFO[s.source] : null;
                return { source: s.source, label: s.label, status: s.status, message: s.message, site: info?.site ?? null, license: info?.license ?? null };
              })}
            />
          )}
          <Link href={saveHref} className={buttonClass("ghost", "sm", "shrink-0 self-start")}>
            <Radar aria-hidden /> Salvar como operação
          </Link>
        </div>

        {view.dismissed ? (
          <Notice>
            Estes são os eventos que você tirou das suas listas nesta busca.{" "}
            <Link href={linkTo({})} className="text-accent hover:underline">
              Voltar aos eventos
            </Link>
          </Notice>
        ) : null}

        {result.items.length ? (
          <EventListScope profileId={profile.id}>
            <section aria-label="Eventos encontrados" className="surface overflow-hidden">
              <p className="border-b border-line px-4 py-3 text-[13px] text-fg-subtle sm:px-5">
                <span className="num font-medium text-fg">{plural(result.total, "evento", "eventos")}</span>, do mais próximo ao mais distante
              </p>
              {byMonth(result.items, timeZone, now).map((g) => (
                <Fragment key={g.title}>
                  <h2 className="border-b border-line bg-white/[0.02] px-4 py-2 text-xs font-medium text-fg-muted sm:px-5">{g.title}</h2>
                  <ul className="divide-y divide-line border-b border-line last:border-0">
                    {g.items.map((e) => (
                      <EventRow key={e.id} event={e} ctx={ctx} />
                    ))}
                  </ul>
                </Fragment>
              ))}
            </section>
          </EventListScope>
        ) : scoped || view.dismissed ? (
          <div className="surface">
            <EmptyState icon={<CalendarSearch />} title={view.dismissed ? "Nenhum evento descartado nesta busca" : "Nenhum evento por aqui"} description={view.dismissed ? undefined : "Os que já aconteceram saem da lista."} />
          </div>
        ) : (
          <NothingFound result={result} view={view} linkTo={linkTo} reading={states.some((s) => s.reading || s.status === "waiting")} />
        )}

        <Pagination page={result.page} pages={result.pages} hrefOf={(page) => linkTo({ page, phrase: view.phrase, dismissed: view.dismissed })} />

        {view.dismissed || (!scoped && !result.items.length) ? null : <Hints result={result} view={view} linkTo={linkTo} />}

        {scoped || view.dismissed ? null : (
          <Panel
            title="Procurar além das fontes"
            description="Nem todo site de eventos deixa outros programas fazerem buscas nele. Aqui você alcança esses também."
            bodyClassName="flex flex-col divide-y divide-line"
          >
            <div className="flex flex-col gap-3 px-5 py-4">
              <h3 className="text-sm font-medium text-fg">Busca na web</h3>
              {!credentials.tavily ? (
                <p className="text-[13px] leading-relaxed text-fg-subtle">
                  O Farol pode procurar páginas de eventos na web inteira com uma chave gratuita da Tavily, sua.{" "}
                  <Link href="/configuracoes/integracoes" className="text-accent hover:underline">
                    Cadastrar a chave
                  </Link>
                </p>
              ) : query ? (
                <>
                  <p className="text-[13px] leading-relaxed text-fg-subtle">
                    Texto enviado à Tavily: <span className="text-fg-muted">“{query.text}”</span>. Nada do seu perfil vai junto.
                  </p>
                  <WebSearchButton profileId={profile.id} href={fullHref} again={pages.length > 0} />
                </>
              ) : (
                <p className="text-[13px] text-fg-subtle">Escolha uma categoria ou uma palavra para buscar na web.</p>
              )}
            </div>
            {pages.length ? <WebPageList profileId={profile.id} pages={pages} empty="" /> : null}
            <OutboundLinks items={outboundSearches(c)}>Achou um evento lá? Copie o endereço e use “Registrar por link”: ele entra no seu calendário, com os lembretes.</OutboundLinks>
          </Panel>
        )}
      </div>
    </>
  );
}

type Scope = { kind: "operation" | "agenda"; id: string; label: string; href: string };

/** De onde vem a lista, quando ela é só de uma operação ou de uma agenda. */
async function loadScope(profileId: string, view: EventView): Promise<Scope | null> {
  if (view.operationId) {
    const op = await prisma.searchOperation.findFirst({ where: { id: view.operationId, profileId }, select: { id: true, name: true } });
    return op ? { kind: "operation", id: op.id, label: op.name, href: `/operacoes/${op.id}` } : null;
  }
  if (!view.agenda) return null;
  const agenda = await prisma.eventAgenda.findUnique({ where: { profileId_feedKey: { profileId, feedKey: view.agenda } }, select: { id: true, label: true } });
  return agenda ? { kind: "agenda", id: agenda.id, label: agenda.label, href: "/eventos/agendas" } : null;
}
