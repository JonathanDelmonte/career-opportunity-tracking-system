import type { EventFormat } from "@/generated/prisma/enums";
import { parseDateInput } from "@/lib/dates";
import { flag, many, one, pageNumber, withParams, type SearchParams } from "@/lib/search-params";
import { categoryFromSlug, categorySlug, cleanCategories, type EventCategory } from "./categories";
import { EMPTY_CRITERIA, hasPlace, isPlaceCode, narrowPlaces, type EventCriteria } from "./criteria";

/** A busca de eventos no endereço da página. */

export interface EventView {
  criteria: EventCriteria;
  /** Frase digitada, só para mostrar de volta na caixa de busca. */
  phrase: string;
  /** Sem lugar por escolha da pessoa. Sem isto, a página começa pelo país do perfil. */
  anywhere: boolean;
  /** Mostra também os eventos sem categoria. */
  uncategorized: boolean;
  /** Só os que a pessoa tirou das listas, para poder trazer de volta. */
  dismissed: boolean;
  /** Só os eventos de uma agenda acompanhada (chave do feed). */
  agenda: string | null;
  operationId: string | null;
  page: number;
}

export const LIMITS = { keywords: 15, excluded: 20, cities: 10, places: 40, phrase: 300 } as const;

/** Valor de `onde` que quer dizer "em qualquer lugar". */
export const ANYWHERE = "mundo";

const FORMAT_PARAM: Record<EventFormat, string> = { ONSITE: "presencial", ONLINE: "online", HYBRID: "hibrido" };
const FORMAT_BY_PARAM = new Map(Object.entries(FORMAT_PARAM).map(([k, v]) => [v, k as EventFormat]));

const placeCodes = (sp: SearchParams, key: string) => [...new Set(many(sp, key, LIMITS.places, 14).map((c) => c.toUpperCase()))].filter(isPlaceCode);
const date = (value: string) => (parseDateInput(value) ? value : null);

export function parseEventParams(sp: SearchParams): EventView {
  const days = Number(one(sp, "periodo"));
  const operation = one(sp, "operacao");
  const agenda = one(sp, "agenda");
  return {
    criteria: narrowPlaces({
      categories: cleanCategories(many(sp, "categoria", 20).map(categoryFromSlug).filter((c): c is EventCategory => c !== null)),
      keywords: many(sp, "palavras", LIMITS.keywords),
      excludedKeywords: many(sp, "sem", LIMITS.excluded),
      cities: many(sp, "cidade", LIMITS.cities),
      places: placeCodes(sp, "pais"),
      excludedCountries: placeCodes(sp, "fora"),
      formats: many(sp, "formato", 3).map((f) => FORMAT_BY_PARAM.get(f)).filter((f): f is EventFormat => f !== undefined),
      horizonDays: Number.isInteger(days) && days >= 1 && days <= 730 ? days : null,
      from: date(one(sp, "de")),
      until: date(one(sp, "ate")),
      freeOnly: flag(sp, "gratis"),
      languages: many(sp, "idioma", 6).filter((l) => /^[a-z]{2}$/.test(l)),
    }),
    phrase: one(sp, "q").slice(0, LIMITS.phrase),
    anywhere: one(sp, "onde") === ANYWHERE,
    uncategorized: flag(sp, "todos"),
    dismissed: flag(sp, "descartados"),
    agenda: /^[a-z]+:[\w-]{1,80}$/i.test(agenda) ? agenda : null,
    operationId: /^[a-z0-9]{10,40}$/i.test(operation) ? operation : null,
    page: pageNumber(sp),
  };
}

/** Uma lista própria (agenda, operação) já diz de onde são os eventos. */
const hasScope = (view: { agenda?: string | null; operationId?: string | null }) => Boolean(view.agenda || view.operationId);

/** A página aberta sem nenhum lugar começa pelo país do perfil, que aparece como um filtro a mais. */
export function withHomeCountry(view: EventView, home: string | null): EventView {
  if (!home || !isPlaceCode(home) || view.anywhere || view.phrase || hasScope(view) || hasPlace(view.criteria)) return view;
  return { ...view, criteria: { ...view.criteria, places: [home] } };
}

/** Endereço de uma busca. Os parâmetros vazios ficam de fora. */
export function eventHref(view: Partial<Omit<EventView, "criteria" | "anywhere">> & { criteria?: Partial<EventCriteria> }, path = "/eventos"): string {
  const c = { ...EMPTY_CRITERIA, ...view.criteria };
  const params = new URLSearchParams();
  const put = (key: string, values: readonly string[]) => values.length && params.set(key, values.join(";"));
  if (view.phrase) params.set("q", view.phrase);
  put("categoria", c.categories.map(categorySlug));
  put("palavras", c.keywords);
  put("sem", c.excludedKeywords);
  put("cidade", c.cities);
  put("pais", c.places);
  if (!hasPlace(c) && !hasScope(view)) params.set("onde", ANYWHERE);
  put("fora", c.excludedCountries);
  put("formato", c.formats.map((f) => FORMAT_PARAM[f]));
  if (c.from) params.set("de", c.from);
  if (c.until) params.set("ate", c.until);
  if (c.horizonDays && !c.until) params.set("periodo", String(c.horizonDays));
  if (c.freeOnly) params.set("gratis", "1");
  put("idioma", c.languages);
  if (view.uncategorized) params.set("todos", "1");
  if (view.dismissed) params.set("descartados", "1");
  if (view.agenda) params.set("agenda", view.agenda);
  if (view.operationId) params.set("operacao", view.operationId);
  if (view.page && view.page > 1) params.set("p", String(view.page));
  return withParams(path, params);
}

export { FORMAT_PARAM };
