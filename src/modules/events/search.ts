import "server-only";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { eventWhere, hasPlace, visibleWhere, windowWhere, dateWindow, withoutFree, type EventCriteria, type WhereContext } from "./criteria";
import { parseCityFilter } from "./places";

/** Consulta dos eventos guardados: lista paginada, repetições recolhidas e o que ficou de fora. */

export const PAGE_SIZE = 25;

export const EVENT_LIST_SELECT = {
  id: true,
  source: true,
  ownerProfileId: true,
  title: true,
  url: true,
  startsAt: true,
  endsAt: true,
  allDay: true,
  timeZone: true,
  lastsUntil: true,
  format: true,
  venue: true,
  city: true,
  region: true,
  countryCode: true,
  isFree: true,
  priceMin: true,
  priceMax: true,
  priceCurrency: true,
  priceText: true,
  organizer: true,
  minAge: true,
  categories: true,
  status: true,
  soldOut: true,
  missing: true,
  missingSince: true,
} as const satisfies Prisma.EventSelect;

export type EventListRow = Prisma.EventGetPayload<{ select: typeof EVENT_LIST_SELECT }>;

export interface EventListItem extends EventListRow {
  saved: { id: string; status: "SAVED" | "INTERESTED" | "REGISTERED" | "ATTENDED" } | null;
  dismissed: boolean;
  /** Encontrado por uma operação e ainda não aberto. */
  isNew: boolean;
  /** Outras datas do mesmo encontro dentro da busca. */
  otherDates: number;
}

interface KeyRow {
  id: string;
  seriesKey: string | null;
  dedupKey: string;
  urlKey: string | null;
  cityKey: string | null;
  ownerProfileId: string | null;
}
const KEYS = { id: true, seriesKey: true, dedupKey: true, urlKey: true, cityKey: true, ownerProfileId: true } as const satisfies Prisma.EventSelect;

/** Dos eventos que a pessoa registrou, os que também estão numa fonte pública da mesma lista: fica o público, que é conferido sozinho. */
function publishedTwins(rows: KeyRow[]): Set<string> {
  const publics = rows.filter((r) => !r.ownerProfileId);
  const same = new Set(publics.map((r) => r.dedupKey));
  const urls = new Map(publics.filter((r) => r.urlKey).map((r) => [r.urlKey!, r]));
  return new Set(
    rows
      .filter((r) => {
        if (!r.ownerProfileId) return false;
        const twin = r.urlKey ? urls.get(r.urlKey) : undefined;
        return same.has(r.dedupKey) || (twin && (!twin.cityKey || !r.cityKey || twin.cityKey === r.cityKey));
      })
      .map((r) => r.id),
  );
}

/** Junta o que é o mesmo encontro: fica a primeira data de cada série e o evento público no lugar do registrado pela pessoa. */
export function collapse<T extends KeyRow>(rows: T[]): T[] {
  const twins = publishedTwins(rows);
  const series = new Set<string>();
  return rows.filter((r) => !twins.has(r.id) && (!r.seriesKey || (!series.has(r.seriesKey) && series.add(r.seriesKey))));
}

/** Uma lista como a pessoa vê, com as mesmas regras de `collapse`, contada pelo banco: ela pode ter milhares de eventos. */
interface Listing {
  where: Prisma.EventWhereInput;
  total: number;
  /** Datas a mais de cada série. */
  more: Map<string, number>;
}

async function listing(base: Prisma.EventWhereInput, profileId: string): Promise<Listing> {
  const own = await prisma.event.findMany({ where: { AND: [base, { ownerProfileId: profileId }] }, select: KEYS });
  const publics = own.length
    ? await prisma.event.findMany({ where: { AND: [base, { ownerProfileId: null, OR: [{ dedupKey: { in: own.map((e) => e.dedupKey) } }, { urlKey: { in: own.flatMap((e) => e.urlKey ?? []) } }] }] }, select: KEYS })
    : [];
  const twins = publishedTwins([...own, ...publics]);
  const where = twins.size ? { AND: [base, { id: { notIn: [...twins] } }] } : base;
  const [rows, repeated] = await Promise.all([
    prisma.event.count({ where }),
    prisma.event.groupBy({ by: ["seriesKey"], where, _count: { _all: true }, having: { seriesKey: { _count: { gt: 1 } } } }),
  ]);
  const more = new Map(repeated.map((s) => [s.seriesKey!, s._count._all - 1]));
  return { where, more, total: rows - extraDates(more) };
}

const extraDates = (more: Listing["more"]) => [...more.values()].reduce((a, b) => a + b, 0);

async function pageOf({ where, more }: Listing, page: number): Promise<{ id: string; otherDates: number }[]> {
  const rows = await prisma.event.findMany({ where, select: { id: true, seriesKey: true }, orderBy: [{ startsAt: "asc" }, { id: "asc" }], take: page * PAGE_SIZE + extraDates(more) });
  const series = new Set<string>();
  const first = rows.filter((r) => !r.seriesKey || (!series.has(r.seriesKey) && series.add(r.seriesKey)));
  return first.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((r) => ({ id: r.id, otherDates: (r.seriesKey && more.get(r.seriesKey)) || 0 }));
}

export interface EventSearchInput {
  criteria: EventCriteria;
  uncategorized?: boolean;
  /** Só os que o perfil descartou. */
  dismissed?: boolean;
  /** Restringe a uma agenda acompanhada. */
  agenda?: string | null;
  /** Restringe ao que uma operação encontrou. */
  operationId?: string | null;
  page?: number;
}

export interface EventSearchResult {
  items: EventListItem[];
  total: number;
  page: number;
  pages: number;
  /** Eventos que ficaram de fora por falta de informação ou por escolha da pessoa, com contagem. */
  hidden: { uncategorized: number; unknownPrice: number; dismissed: number };
  /** Buscas vizinhas que trazem mais eventos que esta. */
  nearby: NearbySearch[];
}

/** A mesma busca com um filtro mais largo. */
export interface NearbySearch {
  /** `place` sem lugares é o mundo todo; `subject` tira categorias e palavras. */
  kind: "place" | "online" | "price" | "date" | "subject";
  change: Partial<EventCriteria>;
  /** Tamanho da lista que ela abre. */
  count: number;
}

function whereOf(input: EventSearchInput, ctx: WhereContext): Prisma.EventWhereInput {
  // A agenda e a operação já dizem o que mostrar: os demais filtros só estreitam.
  if (input.operationId)
    return {
      AND: [visibleWhere(ctx.profileId), windowWhere(dateWindow(input.criteria, ctx.timeZone, ctx.now), ctx.timeZone, ctx.now), { matches: { some: { profileId: ctx.profileId, operationIds: { has: input.operationId } } } }, ...(filtersBeyondDates(input.criteria) ? [eventWhere(input.criteria, { ...ctx, uncategorized: true })] : [])],
    };
  if (input.agenda) return { AND: [eventWhere(input.criteria, { ...ctx, uncategorized: true }), { OR: [{ feedKey: input.agenda }, { duplicates: { some: { feedKey: input.agenda } } }] }] };
  return eventWhere(input.criteria, { ...ctx, uncategorized: input.uncategorized });
}

const filtersBeyondDates = (c: EventCriteria) =>
  c.categories.length + c.keywords.length + c.excludedKeywords.length + c.cities.length + c.places.length + c.excludedCountries.length + c.formats.length + c.languages.length > 0 || c.freeOnly;

/**
 * Um passo a mais de alcance: da cidade para o estado (no Brasil) ou para o país; do estado para o país; do
 * país para qualquer lugar (lista vazia).
 */
export function widerPlaces(c: Pick<EventCriteria, "cities" | "places">): string[] | null {
  if (!hasPlace(c)) return null;
  const out = new Set<string>();
  if (c.cities.length) {
    for (const p of c.places) out.add(p);
    for (const label of c.cities) {
      const city = parseCityFilter(label);
      if (!city?.country) return [];
      out.add(city.country === "BR" && city.region ? `BR-${city.region}` : city.country);
    }
    return [...out];
  }
  if (!c.places.some((p) => p.startsWith("BR-"))) return [];
  for (const p of c.places) out.add(p.startsWith("BR-") ? "BR" : p);
  return [...out];
}

/** Os passos até o mundo todo: Juiz de Fora → Minas Gerais → Brasil → qualquer lugar. */
export function placeSteps(c: Pick<EventCriteria, "cities" | "places">): string[][] {
  const next = widerPlaces(c);
  return next ? [next, ...placeSteps({ cities: [], places: next })] : [];
}

/** Com menos que isto na lista, vale mostrar o que há em volta. */
const FEW = 5;

/** O que afrouxar numa busca, do mais parecido com ela ao menos. */
function relaxations(c: EventCriteria, few: boolean): Omit<NearbySearch, "count">[] {
  const place = hasPlace(c);
  const dated = Boolean(c.horizonDays || c.from || c.until);
  const online: Omit<NearbySearch, "count">[] = place && !c.formats.includes("ONLINE") ? [{ kind: "online", change: { cities: [], places: [], formats: ["ONLINE"] } }] : [];
  if (!few) return online;
  const subject = c.categories.length + c.keywords.length > 0;
  return [
    ...placeSteps(c).map((places) => ({ kind: "place" as const, change: { cities: [], places } })),
    ...online,
    ...(c.freeOnly ? [{ kind: "price" as const, change: { freeOnly: false } }] : []),
    ...(dated ? [{ kind: "date" as const, change: { horizonDays: null, from: null, until: null } }] : []),
    // Sem nenhum outro filtro, "outros assuntos" seria a lista inteira.
    ...(subject && (place || dated || c.freeOnly || c.formats.length) ? [{ kind: "subject" as const, change: { categories: [], keywords: [] } }] : []),
  ];
}

export async function searchEvents(profileId: string, input: EventSearchInput, opts: { timeZone: string; now: Date }): Promise<EventSearchResult> {
  const ctx: WhereContext = { profileId, timeZone: opts.timeZone, now: opts.now };
  const dismissed: Prisma.EventWhereInput = { matches: { some: { profileId, dismissedAt: { not: null } } } };
  const list = await listing({ AND: [whereOf(input, ctx), input.dismissed ? dismissed : { NOT: dismissed }] }, profileId);
  const pages = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
  const page = Math.min(input.page ?? 1, pages);
  const slice = await pageOf(list, page);
  const found = new Map((await loadItems(profileId, slice.map((g) => g.id))).map((e) => [e.id, e]));
  const items = slice.flatMap((g) => {
    const e = found.get(g.id);
    return e ? [{ ...e, otherDates: g.otherDates }] : [];
  });

  const { criteria } = input;
  const scoped = Boolean(input.agenda || input.operationId);
  const noTheme = !criteria.categories.length && !criteria.keywords.length;
  const around = scoped || input.dismissed ? [] : relaxations(criteria, list.total < FEW);
  const [uncategorized, unknownPrice, dismissedCount, ...counts] = await Promise.all([
    !scoped && noTheme && !input.uncategorized ? prisma.event.count({ where: { AND: [eventWhere(criteria, { ...ctx, uncategorized: true }), { categories: { isEmpty: true }, ownerProfileId: null }] } }) : 0,
    !scoped && criteria.freeOnly ? prisma.event.count({ where: withoutFree(criteria, ctx) }) : 0,
    input.dismissed ? 0 : prisma.event.count({ where: { AND: [whereOf(input, ctx), dismissed] } }),
    ...around.map(async ({ kind, change }) => {
      const where = { AND: [eventWhere({ ...criteria, ...change }, { ...ctx, uncategorized: input.uncategorized }), { NOT: dismissed }] } satisfies Prisma.EventWhereInput;
      // "Online" traz também os híbridos, que já podiam estar na lista: só vale se houver algum só online.
      if (kind === "online" && !(await prisma.event.findFirst({ where: { AND: [where, { format: "ONLINE" }] }, select: { id: true } }))) return 0;
      return (await listing(where, profileId)).total;
    }),
  ]);
  // Cada passo de lugar só interessa se trouxer mais que o anterior.
  let most = list.total;
  const nearby = around.flatMap((n, i): NearbySearch[] => {
    const count = counts[i]!;
    if (n.kind !== "place") return count > (n.kind === "online" ? 0 : list.total) ? [{ ...n, count }] : [];
    if (count <= most) return [];
    most = count;
    return [{ ...n, count }];
  });
  return {
    items,
    total: list.total,
    page,
    pages,
    hidden: { uncategorized, unknownPrice, dismissed: dismissedCount },
    nearby,
  };
}

/** Eventos prontos para a lista, com o que o perfil registrou sobre cada um. */
export async function loadItems(profileId: string, ids: string[]): Promise<Omit<EventListItem, "otherDates">[]> {
  if (!ids.length) return [];
  const rows = await prisma.event.findMany({
    where: { id: { in: ids } },
    select: {
      ...EVENT_LIST_SELECT,
      saved: { where: { profileId }, select: { id: true, status: true } },
      matches: { where: { profileId }, select: { seenAt: true, dismissedAt: true } },
    },
  });
  return rows.map(({ saved, matches, ...e }) => ({ ...e, saved: saved[0] ?? null, dismissed: Boolean(matches[0]?.dismissedAt), isNew: matches.length > 0 && !matches[0]!.seenAt }));
}
