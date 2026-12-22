import "server-only";
import { BRAZIL_STATES } from "@/lib/brazil";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import type { SourceFeed } from "@/generated/prisma/client";
import { claimDueFeeds, claimFeedIfDue, ensureFeedRows, feedAfterFirstRead } from "@/modules/search/feed-state";
import type { SourceRunStatus } from "@/modules/search/runner";
import { categoryGroup } from "./categories";
import { countriesOf, criteriaTitle, dateWindow, hasPlace, type EventCriteria } from "./criteria";
import { ensureEventFeeds, openAgendaFeed, PARTIAL_READ_MINUTES, refreshEventFeed, refreshOpenAgenda } from "./feeds";
import { OPENAGENDA_COUNTRIES, type OpenAgendaQuery } from "./connectors/openagenda";
import { dayIso } from "./normalize";
import { STATE_CODE } from "./place-codes";
import { LUMA_CITIES, parseCityFilter, stateName, statesWithCity, type LumaCity } from "./places";
import { EVENT_SOURCE_INFO } from "./registry";
import type { EventSearchSource } from "./types";

/**
 * Leitura das fontes para uma busca: cada uma é lida só se já passou o intervalo dela. O que não couber no
 * tempo continua em segundo plano e vale para a próxima consulta. `planSources` diz o que cada fonte tem
 * para uma busca; `readEventSources` lê, e `sourceStates` só conta a situação, para a tela.
 */

export interface EventSourceRead {
  source: string;
  label: string;
  status: SourceRunStatus;
  /** Eventos que a fonte tem para esta busca (ou na lista inteira). */
  fetched: number;
  created: number;
  message?: string;
}

/** Agendas de cidade ou de estado lidas por vez. Uma busca pela Europa inteira é coberta em algumas rodadas. */
const AGENDAS_PER_RUN = 8;

/** Agendas do Luma que servem a uma busca. Sem lugar, as duas do Brasil. */
export function lumaCitiesFor(c: Pick<EventCriteria, "cities" | "places" | "excludedCountries">): LumaCity[] {
  const keys = new Set(c.cities.map((label) => parseCityFilter(label)?.key).filter(Boolean));
  if (!hasPlace(c)) return c.excludedCountries.includes("BR") ? LUMA_CITIES.filter((x) => x.country !== "BR") : LUMA_CITIES.filter((x) => x.country === "BR");
  const countries = new Set(countriesOf({ places: c.places.filter((p) => !p.startsWith("BR-")), cities: [] }));
  const states: Record<string, string> = { "sao paulo": "BR-SP", "rio de janeiro": "BR-RJ" };
  return LUMA_CITIES.filter((x) => keys.has(x.key) || countries.has(x.country) || (x.country === "BR" && c.places.includes(states[x.key] ?? "")));
}

export const lumaKey = (city: LumaCity) => `luma:${city.slug}`;

/** Estados cujas lojas do Sebrae servem a uma busca. Vazio quando ela não passa pelo Brasil. */
export function sebraeStatesFor(c: Pick<EventCriteria, "cities" | "places" | "excludedCountries">): string[] {
  const all = BRAZIL_STATES.map((s): string => s.code);
  if (c.excludedCountries.includes("BR")) return [];
  if (!hasPlace(c)) return all;
  const wider = c.places.filter((p) => !STATE_CODE.test(p));
  const countries = countriesOf({ places: wider, cities: [] });
  if (wider.length && (!countries.length || countries.includes("BR"))) return all;
  const states = new Set(c.places.flatMap((p) => STATE_CODE.exec(p)?.[1] ?? []));
  for (const label of c.cities) {
    const city = parseCityFilter(label);
    // "Santa Luzia", sem dizer o estado, existe em quatro.
    if (city?.country === "BR") for (const state of city.region ? [city.region] : statesWithCity(city.key)) states.add(state);
  }
  return all.filter((s) => states.has(s));
}

export const sebraeKey = (state: string) => `sebrae:${state.toLowerCase()}`;

type ReadableSource = Exclude<EventSearchSource, "web">;

/** O que uma fonte lê para uma busca, ou por que não serve a ela. */
type SourcePlan = { source: ReadableSource; label: string } & (
  | { skip: string }
  | { skip: null; keys: string[]; units?: PlanUnits; query?: OpenAgendaQuery }
);

/** Fonte dividida em agendas: por cidade (Luma) ou por estado (Sebrae). */
interface PlanUnits {
  title: string;
  /** Como contar quando são muitas: "27 estados". */
  many: string;
  names: string[];
}

const ONLY_BRAZIL = "Só tem eventos no Brasil.";

interface PlanOptions {
  sources: readonly EventSearchSource[];
  now: Date;
  timeZone: string;
}

export function planSources(c: EventCriteria, opts: PlanOptions): SourcePlan[] {
  const wanted = countriesOf(c);
  return opts.sources.flatMap((source): SourcePlan[] => {
    if (source === "web") return [];
    const base = { source, label: EVENT_SOURCE_INFO[source].label };
    if (source === "luma") {
      const cities = lumaCitiesFor(c);
      return [cities.length ? { ...base, skip: null, keys: cities.map(lumaKey), units: { title: "Agendas", many: "cidades", names: cities.map((x) => x.name) } } : { ...base, skip: "O Luma não tem agenda de cidade nos lugares desta busca." }];
    }
    if (source === "sebrae") {
      const states = sebraeStatesFor(c);
      return [states.length ? { ...base, skip: null, keys: states.map(sebraeKey), units: { title: "Lojas", many: "estados", names: states.map(stateName) } } : { ...base, skip: ONLY_BRAZIL }];
    }
    if (source === "openagenda") {
      const countries = (wanted.length ? wanted : OPENAGENDA_COUNTRIES).filter((x) => OPENAGENDA_COUNTRIES.includes(x) && !c.excludedCountries.includes(x));
      if (!countries.length) return [{ ...base, skip: "Não cobre os lugares desta busca: os eventos são da França e de países vizinhos." }];
      const cityKeys = c.places.length
        ? []
        : c.cities.flatMap((label) => {
            const city = parseCityFilter(label);
            return city && (!city.country || countries.includes(city.country)) ? [city.key] : [];
          });
      const feed = openAgendaFeed({
        themes: c.categories.filter((x) => categoryGroup(x) === "theme"),
        types: c.categories.filter((x) => categoryGroup(x) === "type"),
        keywords: c.keywords,
        countries: wanted.length ? countries : [],
        cityKeys,
        until: dayIso(dateWindow(c, opts.timeZone, opts.now).until),
      });
      return [feed ? { ...base, skip: null, keys: [feed.key], query: feed.query } : { ...base, skip: "Precisa de um assunto ou de uma palavra para procurar." }];
    }
    if (source === "agendatech" && ((wanted.length && !wanted.includes("BR")) || c.excludedCountries.includes("BR"))) return [{ ...base, skip: ONLY_BRAZIL }];
    return [{ ...base, skip: null, keys: [source] }];
  });
}

interface ReadOptions extends PlanOptions {
  /** Instante (ms) até quando esperar. */
  deadline: number;
}

type ActivePlan = Extract<SourcePlan, { skip: null }>;

const time = (d: Date, timeZone: string) => d.toLocaleString("pt-BR", { timeZone, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");

type FeedInfo = Pick<SourceFeed, "key" | "itemCount" | "lastSuccessAt" | "lastStatus" | "lastError" | "nextFetchAt" | "leaseUntil">;
const FEED_INFO = { key: true, itemCount: true, lastSuccessAt: true, lastStatus: true, lastError: true, nextFetchAt: true, leaseUntil: true } as const;

/** Uma consulta ao OpenAgenda traz no máximo 100 eventos, dos mais próximos. */
const OPENAGENDA_MAX = 100;

/** Situação de uma fonte a partir das leituras guardadas dela. Null quando nunca foi lida com sucesso. */
function describe(plan: ActivePlan, feeds: FeedInfo[], timeZone: string): { fetched: number; message: string } | null {
  const read = feeds.filter((f) => f.lastSuccessAt);
  if (!read.length) return null;
  const failing = feeds.find((f) => f.lastStatus && f.lastStatus !== "ok");
  if (plan.units) {
    const { title, many, names } = plan.units;
    const pending = plan.keys.length - read.length;
    const fetched = read.reduce((n, f) => n + f.itemCount, 0);
    // A próxima leitura marcada para logo quer dizer que a última não coube inteira numa rodada.
    const partial = read.some((f) => f.lastStatus === "ok" && f.nextFetchAt.getTime() - f.lastSuccessAt!.getTime() <= PARTIAL_READ_MINUTES * 60_000);
    return {
      fetched,
      message: [
        `${title}: ${names.length <= 4 ? names.join(", ") : `${names.length} ${many}`}.`,
        pending > 0 ? `${pending === 1 ? "Falta 1, lida" : `Faltam ${pending}, lidas`} aos poucos nas próximas rodadas.` : partial ? "Parte das páginas fica para a próxima rodada." : !fetched && !failing ? "Nenhum evento por vir." : null,
        failing?.lastError,
      ].filter(Boolean).join(" "),
    };
  }
  const feed = read[0]!;
  const at = time(feed.lastSuccessAt!, timeZone);
  const stale = failing ? `A última leitura falhou; valem os eventos lidos em ${at}.` : null;
  if (plan.query && feed.itemCount > OPENAGENDA_MAX)
    return { fetched: OPENAGENDA_MAX, message: stale ?? `Lidos os ${OPENAGENDA_MAX} eventos mais próximos, de ${feed.itemCount.toLocaleString("pt-BR")}. Um assunto ou lugar mais específico alcança os demais.` };
  return { fetched: feed.itemCount, message: stale ?? `${plan.query ? "Consultada" : "Lida"} em ${at}.` };
}

const failureOf = (feeds: FeedInfo[]): { status: SourceRunStatus; message: string } => {
  const failed = feeds.find((f) => f.lastError);
  return { status: failed?.lastStatus === "rate_limited" ? "rate_limited" : "error", message: failed?.lastError ?? "A fonte ainda não pôde ser lida." };
};

/** Garante o controle de leitura dos feeds de uma fonte. */
async function ensurePlan(plan: ActivePlan, c: EventCriteria): Promise<void> {
  if (plan.query) await ensureFeedRows([{ key: plan.keys[0]!, source: "openagenda", ref: null, label: criteriaTitle({ ...c, horizonDays: null, from: null, until: null }).slice(0, 120) }]);
  else await ensureEventFeeds(plan.keys);
}

/** Lê o que já passou do intervalo e devolve a situação da fonte. */
async function readPlan(plan: ActivePlan, c: EventCriteria, opts: ReadOptions): Promise<EventSourceRead> {
  await ensurePlan(plan, c);
  let created = 0;
  let didRead = false;
  if (plan.query) {
    const key = plan.keys[0]!;
    if (await claimFeedIfDue(key, new Date())) {
      didRead = true;
      created = (await refreshOpenAgenda(key, plan.query, new Date())).created;
    }
  } else {
    const claimed = await claimDueFeeds(plan.keys, AGENDAS_PER_RUN, new Date());
    didRead = claimed.length > 0;
    // Três por vez, para não despejar pedidos no site.
    for (let i = 0; i < claimed.length; i += 3) for (const r of await Promise.all(claimed.slice(i, i + 3).map((k) => refreshEventFeed(k, new Date())))) created += r.created;
  }
  // Uma leitura por outra execução, se for a primeira, vale a espera.
  if (plan.keys.length === 1) await feedAfterFirstRead(plan.keys[0]!, opts.deadline);
  const feeds = await prisma.sourceFeed.findMany({ where: { key: { in: plan.keys } }, select: FEED_INFO });
  const known = describe(plan, feeds, opts.timeZone);
  const base = { source: plan.source, label: plan.label, created };
  return known ? { ...base, status: didRead ? "ok" : "up_to_date", ...known } : { ...base, fetched: 0, ...failureOf(feeds) };
}

/** Lê as fontes de uma busca. `pending` são as leituras que passaram do tempo e ainda estão correndo. */
export async function readEventSources(c: EventCriteria, opts: ReadOptions): Promise<{ reads: EventSourceRead[]; pending: Promise<unknown>[] }> {
  const pending: Promise<unknown>[] = [];
  const reads = await Promise.all(
    planSources(c, opts).map(async (plan): Promise<EventSourceRead> => {
      const base = { source: plan.source, label: plan.label, fetched: 0, created: 0 };
      if (plan.skip !== null) return { ...base, status: "skipped", message: plan.skip };
      const work = readPlan(plan, c, opts).catch((err): EventSourceRead => {
        logger.error({ err, source: plan.source }, "falha ao ler fonte de eventos");
        return { ...base, status: "error", message: "Falha inesperada ao ler a fonte." };
      });
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), Math.max(0, opts.deadline - Date.now()))));
      const result = await Promise.race([work, late]);
      clearTimeout(timer);
      if (result) return result;
      pending.push(work);
      return { ...base, status: "timed_out", message: "Ainda está sendo lida. Os eventos dela aparecem em instantes." };
    }),
  );
  return { reads: reads.sort((a, b) => Number(a.status === "skipped") - Number(b.status === "skipped")), pending };
}

export interface EventSourceState {
  source: string;
  label: string;
  /** `waiting`: ainda não foi lida nenhuma vez para esta busca. */
  status: "ok" | "error" | "waiting" | "skipped";
  fetched: number;
  message: string;
  /** Já passou o intervalo da fonte: dá para ler de novo. */
  due: boolean;
  /** Está sendo lida agora. */
  reading: boolean;
}

/** Como está cada fonte para uma busca, sem ler nada: é o que a tela mostra. */
export async function sourceStates(c: EventCriteria, opts: PlanOptions): Promise<EventSourceState[]> {
  const plans = planSources(c, opts);
  const keys = plans.flatMap((p) => (p.skip === null ? p.keys : []));
  const rows = new Map((await prisma.sourceFeed.findMany({ where: { key: { in: keys } }, select: FEED_INFO })).map((f) => [f.key, f]));
  return plans
    .map((plan): EventSourceState => {
      const base = { source: plan.source, label: plan.label, fetched: 0, due: false, reading: false };
      if (plan.skip !== null) return { ...base, status: "skipped", message: plan.skip };
      const feeds = plan.keys.flatMap((k) => rows.get(k) ?? []);
      const leased = (f: FeedInfo) => f.leaseUntil !== null && f.leaseUntil > opts.now;
      const due = feeds.length < plan.keys.length || feeds.some((f) => f.nextFetchAt <= opts.now && !leased(f));
      const flags = { due, reading: feeds.some(leased) };
      const known = describe(plan, feeds, opts.timeZone);
      if (known) return { ...base, ...flags, status: feeds.some((f) => f.lastStatus && f.lastStatus !== "ok") ? "error" : "ok", ...known };
      return feeds.some((f) => f.lastError) ? { ...base, ...flags, status: "error", message: failureOf(feeds).message } : { ...base, ...flags, status: "waiting", message: "Ainda não foi consultada para esta busca." };
    })
    .sort((a, b) => Number(a.status === "skipped") - Number(b.status === "skipped"));
}
