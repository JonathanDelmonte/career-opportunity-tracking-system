import { addDays, zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import type { DateParts } from "@/lib/dates";
import { expandScope } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import type { EventFormat } from "@/generated/prisma/enums";
import type { Prisma, SearchOperation } from "@/generated/prisma/client";
import { categoryGroup, categoryLabel, cleanCategories, type EventCategory } from "./categories";
import { dayIso } from "./normalize";
import { placeCodeLabel, STATE_CODE } from "./place-codes";
import { cityLabel, findCity, parseCityFilter } from "./places";

export { isPlaceCode, placeCodeLabel } from "./place-codes";

/**
 * Critérios de uma busca de eventos, iguais na tela de descoberta e nas operações, e a tradução deles
 * para a consulta ao banco.
 */

export interface EventCriteria {
  /** Assuntos e tipos: os assuntos somam entre si, os tipos também, e os dois grupos se combinam. */
  categories: EventCategory[];
  /** Basta uma das expressões; dentro de cada uma, todas as palavras. */
  keywords: string[];
  excludedKeywords: string[];
  /** Rótulos: "Juiz de Fora, MG", "Lisboa". */
  cities: string[];
  /** País ("PT"), região ("EUROPE") ou estado do Brasil ("BR-MG"). */
  places: string[];
  excludedCountries: string[];
  formats: EventFormat[];
  /** Dias à frente, contados de hoje. Usado quando não há datas marcadas. */
  horizonDays: number | null;
  /** "AAAA-MM-DD", no fuso da pessoa. */
  from: string | null;
  until: string | null;
  freeOnly: boolean;
  languages: string[];
}

/** Critérios guardados numa operação de eventos. */
export function criteriaOfOperation(
  op: Pick<SearchOperation, "eventCategories" | "keywords" | "excludedKeywords" | "cities" | "countries" | "excludedCountries" | "eventFormats" | "horizonDays" | "freeOnly" | "languages">,
): EventCriteria {
  return {
    categories: cleanCategories(op.eventCategories),
    keywords: op.keywords,
    excludedKeywords: op.excludedKeywords,
    cities: op.cities,
    places: op.countries,
    excludedCountries: op.excludedCountries,
    formats: op.eventFormats,
    horizonDays: op.horizonDays,
    from: null,
    until: null,
    freeOnly: op.freeOnly,
    languages: op.languages,
  };
}

export const EMPTY_CRITERIA: EventCriteria = {
  categories: [],
  keywords: [],
  excludedKeywords: [],
  cities: [],
  places: [],
  excludedCountries: [],
  formats: [],
  horizonDays: null,
  from: null,
  until: null,
  freeOnly: false,
  languages: [],
};

export const HORIZON_OPTIONS = [7, 15, 30, 60, 90, 180, 365] as const;
/** Sem prazo escolhido, a busca olha um ano à frente. */
export const DEFAULT_HORIZON = 365;

// ───────────────────────────── Lugares ─────────────────────────────

/** Países em que a busca pode ter resultado; vazio = qualquer um. */
export function countriesOf(c: Pick<EventCriteria, "places" | "cities">): string[] {
  const out = expandScope(c.places.map((p) => (STATE_CODE.test(p) ? "BR" : p)));
  for (const label of c.cities) {
    const country = parseCityFilter(label)?.country;
    if (country) out.add(country);
  }
  return [...out];
}

export const hasPlace = (c: Pick<EventCriteria, "places" | "cities">) => c.places.length > 0 || c.cities.length > 0;

/**
 * O lugar mais específico vale no lugar do que está em volta dele: "Brasil" com "Juiz de Fora" é só Juiz de
 * Fora. Sem isto, o país do perfil, que já vem marcado, faria a cidade escolhida não mudar nada na busca.
 */
export function narrowPlaces<T extends Pick<EventCriteria, "places" | "cities">>(c: T): T {
  const states = c.places.flatMap((p) => STATE_CODE.exec(p)?.[1] ?? []);
  // "Santa Luzia" com Minas Gerais escolhida é a de Minas.
  const cities = c.cities.map((label) => {
    const city = parseCityFilter(label);
    if (!city || city.region || (city.country && city.country !== "BR")) return label;
    const inState = states.map((region) => findCity(city.name, { country: "BR", region })).filter((x, i) => x?.region === states[i]);
    return inState.length === 1 ? cityLabel(inState[0]!) : label;
  });
  const found = cities.flatMap((label) => parseCityFilter(label) ?? []);
  const around = (place: string): boolean => {
    const state = STATE_CODE.exec(place)?.[1];
    if (state) return found.some((x) => x.country === "BR" && x.region === state);
    if (place === "BR" && states.length) return true;
    const countries = expandScope([place]);
    return found.some((x) => (x.country ? countries.has(x.country) : c.places.length === 1));
  };
  return { ...c, cities: [...new Set(cities)], places: c.places.filter((p) => !around(p)) };
}

function placeWhere(c: Pick<EventCriteria, "places" | "cities">): Prisma.EventWhereInput | null {
  const or: Prisma.EventWhereInput[] = [];
  const countries = expandScope(c.places.filter((p) => !STATE_CODE.test(p)));
  if (countries.size) or.push({ countryCode: { in: [...countries] } });
  const states = c.places.flatMap((p) => STATE_CODE.exec(p)?.[1] ?? []);
  if (states.length) or.push({ countryCode: "BR", region: { in: states } });
  for (const label of c.cities) {
    const city = parseCityFilter(label);
    // Homônimas: com o país e o estado conhecidos, "Santa Luzia, MG" não traz a da Paraíba.
    if (city) or.push({ cityKey: city.key, ...(city.country ? { countryCode: city.country } : {}), ...(city.region ? { OR: [{ region: city.region }, { region: null }] } : {}) });
  }
  return or.length ? { OR: or } : null;
}

// ───────────────────────────── Texto ─────────────────────────────

/**
 * Trecho procurado no texto do evento. As palavras curtas ("ia", "ux") só valem inteiras; as demais, pelo
 * começo e sem o plural: "mulheres" acha "mulher", "robótica" acha "robóticas".
 */
export function searchNeedle(word: string): string {
  if (word.length <= 3) return ` ${word} `;
  const stem =
    word.length >= 6 && /(oes|aes)$/.test(word) ? word.slice(0, -3)
    : word.length >= 6 && /(ais|eis|res|zes|ses)$/.test(word) ? word.slice(0, -2)
    : word.length >= 5 && /ns$/.test(word) ? word.slice(0, -2)
    : word.length >= 5 && /s$/.test(word) ? word.slice(0, -1)
    : word;
  return ` ${stem}`;
}

/** Ligações que não ajudam a achar nada: "ciência de dados" procura "ciência" e "dados". */
const LINKS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "para", "com", "the", "of", "and", "for", "des", "et", "la", "le"]);

/** Uma expressão: todas as palavras, em qualquer ordem. */
function phraseWhere(phrase: string): Prisma.EventWhereInput | null {
  const all = normalizeText(phrase).split(" ").filter(Boolean);
  const words = all.filter((w) => !LINKS.has(w)).slice(0, 8);
  if (!words.length) return null;
  return { AND: words.map((w) => ({ searchText: { contains: searchNeedle(w) } })) };
}

function textWhere(phrases: string[]): Prisma.EventWhereInput | null {
  const or = phrases.map(phraseWhere).filter((w): w is Prisma.EventWhereInput => w !== null);
  return or.length ? { OR: or } : null;
}

// ───────────────────────────── Datas ─────────────────────────────

export interface DateWindow {
  from: DateParts;
  until: DateParts;
}

const parseIso = (value: string | null): DateParts | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  return m ? { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) } : null;
};

/** Janela de dias da busca, no fuso da pessoa. O passado nunca entra. */
export function dateWindow(c: Pick<EventCriteria, "from" | "until" | "horizonDays">, timeZone: string, now: Date): DateWindow {
  const p = zonedParts(now, timeZone);
  const today: DateParts = { year: p.year, month: p.month, day: p.day };
  const asked = parseIso(c.from);
  const from = asked && dayIso(asked) > dayIso(today) ? asked : today;
  const until = parseIso(c.until) ?? addDays(c.from ? from : today, c.horizonDays ?? DEFAULT_HORIZON);
  return { from, until: dayIso(until) < dayIso(from) ? from : until };
}

/** Eventos que acontecem em algum momento da janela, contando os que já começaram e ainda não terminaram. */
export function windowWhere(w: DateWindow, timeZone: string, now: Date): Prisma.EventWhereInput {
  const utc = (d: DateParts) => new Date(Date.UTC(d.year, d.month - 1, d.day));
  const start = zonedTimeToUtc(w.from, 0, timeZone);
  const end = zonedTimeToUtc(addDays(w.until, 1), 0, timeZone);
  return {
    lastsUntil: { gt: now },
    OR: [
      { allDay: false, startsAt: { lt: end }, lastsUntil: { gt: start } },
      // Dia inteiro: `startsAt` e `endsAt` são datas, sem fuso.
      { allDay: true, startsAt: { lte: utc(w.until) }, OR: [{ endsAt: { gte: utc(w.from) } }, { endsAt: null, startsAt: { gte: utc(w.from) } }] },
    ],
  };
}

// ───────────────────────────── Consulta ─────────────────────────────

export interface WhereContext {
  profileId: string;
  timeZone: string;
  now: Date;
  /** Fontes consideradas; sem lista, todas. */
  sources?: string[];
  /** Agendas (chaves de leitura) que entram além das fontes. */
  agendas?: string[];
  /** Mostra também os eventos públicos sem categoria reconhecida. */
  uncategorized?: boolean;
}

/** "Presencial" e "Online" incluem os híbridos: dá para participar dos dois jeitos. */
const formatsOf = (formats: EventFormat[]): EventFormat[] => (formats.length ? [...new Set<EventFormat>([...formats, ...(formats.some((f) => f !== "HYBRID") ? (["HYBRID"] as const) : [])])] : []);

/** Públicos e os do próprio perfil; nunca os de outro. Só a referência de cada grupo de cópias. */
export const visibleWhere = (profileId: string): Prisma.EventWhereInput => ({ OR: [{ ownerProfileId: null, missingSince: null }, { ownerProfileId: profileId }], canonicalId: null });

export function eventWhere(c: EventCriteria, ctx: WhereContext): Prisma.EventWhereInput {
  const and: Prisma.EventWhereInput[] = [visibleWhere(ctx.profileId), windowWhere(dateWindow(c, ctx.timeZone, ctx.now), ctx.timeZone, ctx.now)];
  if (ctx.sources) {
    // O evento que está em várias fontes tem uma referência só: a cópia também conta.
    const listed: Prisma.EventWhereInput = { OR: [{ source: { in: ctx.sources } }, { feedKey: { in: ctx.agendas ?? [] } }] };
    and.push({ OR: [listed, { duplicates: { some: listed } }] });
  }

  const themes = c.categories.filter((x) => categoryGroup(x) === "theme");
  const types = c.categories.filter((x) => categoryGroup(x) === "type");
  if (themes.length) and.push({ categories: { hasSome: themes } });
  if (types.length) and.push({ categories: { hasSome: types } });
  const text = textWhere(c.keywords);
  if (text) and.push(text);
  // Encontros sociais e afins, sem categoria: só com o filtro próprio, com palavras ou se forem da pessoa.
  if (!themes.length && !types.length && !text && !ctx.uncategorized) and.push({ OR: [{ categories: { isEmpty: false } }, { ownerProfileId: ctx.profileId }] });
  for (const phrase of c.excludedKeywords) {
    const words = normalizeText(phrase);
    if (words) and.push({ NOT: { searchText: { contains: words.length <= 3 ? ` ${words} ` : ` ${words}` } } });
  }

  const place = placeWhere(c);
  const formats = formatsOf(c.formats);
  if (place) {
    // Com lugar escolhido, os online só entram quando a pessoa pede: eles não acontecem lá.
    const online = formats.includes("ONLINE") ? [{ format: "ONLINE" as const }] : [];
    const here = { AND: [place, formats.length ? { format: { in: formats.filter((f) => f !== "ONLINE") } } : { OR: [{ format: null }, { format: { not: "ONLINE" as const } }] }] };
    and.push(online.length ? { OR: [here, ...online] } : here);
  } else if (formats.length) and.push({ format: { in: formats } });
  if (c.excludedCountries.length) and.push({ OR: [{ countryCode: null }, { countryCode: { notIn: [...expandScope(c.excludedCountries)] } }] });

  if (c.freeOnly) and.push({ isFree: true });
  if (c.languages.length) and.push({ OR: [{ language: null }, { language: { in: c.languages } }] });
  return { AND: and };
}

/** Os que ficaram de fora de uma busca por gratuitos só porque não dizem o preço. */
export function withoutFree(c: EventCriteria, ctx: WhereContext): Prisma.EventWhereInput {
  return { AND: [eventWhere({ ...c, freeOnly: false }, ctx), { isFree: null }] };
}

const FORMAT_PLURAL: Record<EventFormat, string> = { ONSITE: "presenciais", ONLINE: "online", HYBRID: "híbridos" };

/** "Workshops · Inteligência artificial · Europa · gratuitos": título de uma busca e nome sugerido de uma operação. */
export function criteriaTitle(c: EventCriteria): string {
  const of = (group: "type" | "theme") => c.categories.filter((x) => categoryGroup(x) === group).map(categoryLabel);
  const some = (items: string[], max: number) => (items.length > max ? `${items.slice(0, max).join(", ")} e mais ${items.length - max}` : items.join(", "));
  const br = (iso: string) => iso.split("-").reverse().join("/");
  const when =
    c.from && c.until ? (c.from === c.until ? br(c.from) : `${br(c.from)} a ${br(c.until)}`)
    : c.until ? `até ${br(c.until)}`
    : c.from ? `a partir de ${br(c.from)}`
    : c.horizonDays ? `próximos ${c.horizonDays} dias`
    : null;
  const places = [...c.cities, ...c.places.map(placeCodeLabel)];
  const parts = [
    some(of("type"), 3),
    some(of("theme"), 3),
    // As demais palavras costumam ser a primeira em outros idiomas.
    c.keywords[0] ?? "",
    c.formats.length ? c.formats.map((f) => FORMAT_PLURAL[f]).join(" e ") : "",
    places.length ? some(places, 3) : c.excludedCountries.includes("BR") ? "fora do Brasil" : "",
    c.freeOnly ? "gratuitos" : "",
    when,
  ].filter((x): x is string => Boolean(x));
  const text = c.categories.length || c.keywords.length ? parts : ["Eventos", ...parts];
  return text.join(" · ").replace(/^./, (x) => x.toUpperCase());
}

export const isEmptyCriteria = (c: EventCriteria): boolean => JSON.stringify(c) === JSON.stringify(EMPTY_CRITERIA);
