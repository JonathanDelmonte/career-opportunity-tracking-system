import { findBrazilState } from "@/lib/brazil";
import { countryName } from "@/lib/countries";
import { capitalOf, findCity, parseCityFilter, stateName, statesWithCity, worldCityNames } from "@/modules/events/places";
import { expandScope, isNorthAmericanState } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";

/**
 * Cidades e estados de uma busca de vagas. O anúncio escreve o lugar como quer ("Lisbon, Portugal", "BH - MG"),
 * então cada lugar vale por todos os nomes que tem.
 */

export interface JobPlace {
  kind: "city" | "state";
  /** Nome em português, sem o estado nem o país. */
  name: string;
  country: string | null;
  /** UF, só no Brasil. */
  state: string | null;
  /** O próprio texto diz o país ou o estado ("Porto, Portugal"), em vez de o Farol supor pelo nome. */
  explicit: boolean;
  /** Cada item é uma lista de palavras que precisam aparecer todas; basta um item. */
  names: string[][];
}

const words = (text: string) => normalizeText(text).split(" ").filter(Boolean);

/** Tira as repetições e o que outra alternativa mais curta já aceita: "London" dispensa "London UK". */
function shortest(list: string[][]): string[][] {
  const kept: string[][] = [];
  for (const item of list.filter((w) => w.length).sort((a, b) => a.length - b.length)) if (!kept.some((k) => k.every((w) => item.includes(w)))) kept.push(item);
  return kept;
}

/** "Minas Gerais", "MG" ou "Estado de São Paulo". Sem "estado", São Paulo e Rio de Janeiro são as cidades. */
function readState(text: string): JobPlace | null {
  const named = /^estado (?:de |do |da )?(.+)$/.exec(normalizeText(text))?.[1];
  const state = findBrazilState(named ?? text);
  if (!state || (!named && (state.code === "SP" || state.code === "RJ") && text.trim().length > 2)) return null;
  // "para" é mais comum como preposição do que como o nome do estado.
  const names = [[state.code.toLowerCase()], ...(state.code === "PA" ? [] : [words(state.name)]), words(capitalOf(state.code))];
  return { kind: "state", name: state.name, country: "BR", state: state.code, explicit: true, names: shortest(names) };
}

/** Lê um lugar como a pessoa o escreveu. Uma cidade que o Farol não conhece vale pelo próprio nome. */
export function readJobPlace(label: string): JobPlace | null {
  const state = readState(label);
  if (state) return state;
  const city = parseCityFilter(label);
  if (!city) return null;
  const tail = /[,/]\s*([A-Z]{2})$/.exec(label.trim())?.[1];
  // Sem saber se "Springfield, IL" fala de Illinois ou de Israel, o país não entra no filtro.
  if (tail && !city.region && isNorthAmericanState(tail) && !findCity(city.name, { country: city.country }))
    return { kind: "city", name: label.trim(), country: null, state: null, explicit: false, names: [words(city.name)] };
  const region = city.region ?? (city.country === "BR" ? (findCity(city.name, { country: "BR" })?.region ?? null) : null);
  const base = { kind: "city" as const, name: city.name, country: city.country, state: region, explicit: city.country !== null && /[,/]|\s[-–]\s/.test(label) };
  if (region) {
    // Homônimos só com o estado ao lado: "Santa Luzia" existe em quatro. A capital é a que se entende pelo nome sozinho.
    const alone = statesWithCity(city.key).length < 2 || capitalOf(region) === city.key;
    const name = words(city.name);
    return { ...base, names: alone ? [name] : [[...name, region.toLowerCase()], [...name, ...words(stateName(region))]] };
  }
  const names = city.country && city.country !== "BR" ? worldCityNames(city.name, city.country).map((n) => n.split(" ")) : [];
  return { ...base, names: names.length ? shortest(names) : [words(city.name)] };
}

/** "Juiz de Fora, MG" · "Estado de São Paulo" · "Lisboa, Portugal": o lugar escrito sem deixar dúvida. */
export function jobPlaceLabel(p: JobPlace): string {
  if (p.kind === "state") return p.state === "SP" ? "Estado de São Paulo" : p.state === "RJ" ? "Estado do Rio de Janeiro" : p.name;
  if (p.state) return `${p.name}, ${p.state}`;
  const country = p.country && countryName(p.country, "pt");
  return country && normalizeText(country) !== normalizeText(p.name) ? `${p.name}, ${country}` : p.name;
}

export const placesOf = (labels: readonly string[]): JobPlace[] => labels.flatMap((label) => readJobPlace(label) ?? []);

interface Where {
  countries: readonly string[];
  excludedCountries: readonly string[];
  cities: readonly string[];
}

/** Países de uma busca, sem os deixados de fora: os escolhidos; sem eles, os das cidades; sem cidades, `any`. */
export function wantedCountries(search: Where, any: string[] = []): string[] {
  const excluded = expandScope(search.excludedCountries);
  const fromCities = placesOf(search.cities).flatMap((p) => p.country ?? []);
  const chosen = search.countries.length ? expandScope(search.countries) : fromCities.length ? fromCities : any;
  return [...new Set(chosen)].filter((country) => !excluded.has(country));
}

/** O lugar no formato do filtro. */
export interface PlaceFilter {
  names: string[][];
  /** País em que ele fica, quando a busca não deixa dúvida: "Porto, Portugal" não é Porto Alegre. */
  country: string | null;
}

export function placeFilters(labels: readonly string[], countries: ReadonlySet<string>): PlaceFilter[] {
  return labels.flatMap((label) => {
    const place = readJobPlace(label);
    if (!place) return [];
    return [{ names: place.names, country: place.country && (place.explicit || countries.has(place.country)) ? place.country : null }];
  });
}
