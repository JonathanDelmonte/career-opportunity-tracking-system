import type { EventFormat, EventStatus } from "@/generated/prisma/enums";
import type { EventCategory } from "./categories";

/** Origens de eventos do Farol. As de rede têm um conector em ./connectors. */
export const EVENT_SOURCES = [
  "confstech",
  "developers_events",
  "agendatech",
  "sebrae",
  "openagenda",
  "luma",
  "meetup",
  "ics",
  "web",
  "link",
  "manual",
] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export function isEventSource(value: string): value is EventSource {
  return (EVENT_SOURCES as readonly string[]).includes(value);
}

/** Fontes que uma operação ou uma busca de eventos pode selecionar. */
export const EVENT_SEARCH_SOURCES = ["confstech", "developers_events", "agendatech", "sebrae", "openagenda", "luma", "web"] as const;
export type EventSearchSource = (typeof EVENT_SEARCH_SOURCES)[number];

export function isEventSearchSource(value: string): value is EventSearchSource {
  return (EVENT_SEARCH_SOURCES as readonly string[]).includes(value);
}

/**
 * Momento como a fonte o informa:
 *  - `date`: só o dia ("2027-03-16");
 *  - `at`: instante exato (a fonte informou o fuso);
 *  - `local`: horário no lugar do evento, sem fuso ("2027-03-16T19:30").
 */
export type EventTime = { date: string } | { at: Date } | { local: string };

/** Evento como o conector o entrega, antes da classificação. Só dados públicos do anúncio. */
export interface RawEvent {
  externalId: string;
  title: string;
  /** Resumo curto da fonte: pesa na classificação tanto quanto o título. */
  summary?: string | null;
  description?: string | null;
  url?: string | null;
  sourceUrl?: string | null;
  registrationUrl?: string | null;
  /** Só com o dia, um prazo vale até o fim dele, no lugar do evento. */
  registrationDeadline?: EventTime | null;
  cfpUrl?: string | null;
  cfpEndsAt?: EventTime | null;
  start: EventTime;
  end?: EventTime | null;
  timeZone?: string | null;
  format?: EventFormat | null;
  venue?: string | null;
  address?: string | null;
  city?: string | null;
  region?: string | null;
  /** Nome do país ou código ISO. */
  country?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  isFree?: boolean | null;
  priceMin?: number | null;
  priceMax?: number | null;
  priceCurrency?: string | null;
  priceText?: string | null;
  organizer?: string | null;
  audience?: string | null;
  requirements?: string | null;
  minAge?: number | null;
  maxAge?: number | null;
  language?: string | null;
  tags?: string[];
  /** Categorias que a própria fonte garante (ex.: a lista só tem conferências de tecnologia). */
  categories?: EventCategory[];
  status?: EventStatus;
  soldOut?: boolean;
  /** Identificação comum às datas de um encontro que se repete. */
  seriesId?: string | null;
  /** A fonte diz que a data ainda não está fechada. */
  tentative?: boolean;
}

/** O que falta para o evento contar como confirmado. */
export const MISSING_KEYS = ["time", "place", "link", "tentative", "check"] as const;
export type MissingKey = (typeof MISSING_KEYS)[number];

/** Evento normalizado, pronto para gravar. */
export interface NormalizedEvent {
  source: EventSource;
  externalId: string;
  feedKey: string | null;
  seriesKey: string | null;
  title: string;
  description: string | null;
  url: string | null;
  sourceUrl: string | null;
  registrationUrl: string | null;
  registrationDeadline: Date | null;
  cfpUrl: string | null;
  cfpEndsAt: Date | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  timeZone: string | null;
  lastsUntil: Date;
  format: EventFormat | null;
  venue: string | null;
  address: string | null;
  city: string | null;
  cityKey: string | null;
  region: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
  isFree: boolean | null;
  priceMin: number | null;
  priceMax: number | null;
  priceCurrency: string | null;
  priceText: string | null;
  organizer: string | null;
  audience: string | null;
  requirements: string | null;
  minAge: number | null;
  maxAge: number | null;
  language: string | null;
  categories: EventCategory[];
  tags: string[];
  status: EventStatus;
  soldOut: boolean;
  missing: MissingKey[];
  searchText: string;
  dedupKey: string;
  urlKey: string | null;
  contentHash: string;
}

/** Fontes que uma operação nova já traz marcadas. A busca na web depende da chave da pessoa e gasta créditos. */
export const DEFAULT_EVENT_SOURCES: EventSearchSource[] = EVENT_SEARCH_SOURCES.filter((s) => s !== "web");

/** Intervalos entre execuções automáticas, em minutos. As fontes de eventos mudam devagar. */
export const EVENT_INTERVALS = [360, 720, 1440, 10_080] as const;
export const EVENT_INTERVAL_DEFAULT = 720;
