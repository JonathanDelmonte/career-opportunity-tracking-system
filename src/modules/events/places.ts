import { BRAZIL_STATES, findBrazilState } from "@/lib/brazil";
import { countryName, isCountryCode } from "@/lib/countries";
import { countryFromName } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import { BR_STATE_TIME_ZONES, CITY_ROWS, COUNTRY_TIME_ZONES, type CityRow } from "./data/cities";
import { MUNICIPALITIES } from "./data/municipalities";

/**
 * Lugares dos eventos: reconhece a cidade escrita em qualquer idioma, dá a ela uma chave única
 * ("lisboa" para Lisbon, Lisbonne e Lisboa) e descobre o fuso horário do lugar.
 *
 * Não adivinha: uma cidade fora das listas mantém o nome que a fonte informou, com a chave desse nome.
 */

export interface KnownCity {
  key: string;
  name: string;
  country: string;
  /** UF, só no Brasil. Vazio quando há cidades de mesmo nome em mais de um estado. */
  region: string | null;
  timeZone: string | null;
}

interface CityIndex {
  /** Nome ou apelido normalizado → cidades da tabela (fora do Brasil). */
  world: Map<string, CityRow[]>;
  /** Nome normalizado → nome oficial e UFs em que existe um município com esse nome. */
  brazil: Map<string, { name: string; states: string[] }>;
  /** Apelidos de cidades brasileiras ("rio" → "rio de janeiro"). */
  brazilAliases: Map<string, string>;
  maxWords: number;
}

let index: CityIndex | null = null;

function buildIndex(): CityIndex {
  const world = new Map<string, CityRow[]>();
  const brazilAliases = new Map<string, string>();
  const brazil = new Map<string, { name: string; states: string[] }>();
  let maxWords = 1;
  const measure = (key: string) => (maxWords = Math.max(maxWords, key.split(" ").length));

  for (const [state, list] of Object.entries(MUNICIPALITIES))
    for (const name of list.split("|")) {
      const key = normalizeText(name);
      const known = brazil.get(key);
      if (known) known.states.push(state);
      else brazil.set(key, { name, states: [state] });
      measure(key);
    }
  for (const row of CITY_ROWS) {
    const names = [row.name.replace(/\s*\(.*\)$/, ""), ...row.aliases].map(normalizeText);
    for (const n of names) {
      measure(n);
      if (row.country === "BR") {
        if (n !== normalizeText(row.name)) brazilAliases.set(n, normalizeText(row.name));
        continue;
      }
      const rows = world.get(n);
      if (rows) rows.push(row);
      else world.set(n, [row]);
    }
  }
  return { world, brazil, brazilAliases, maxWords };
}

function cities(): CityIndex {
  index ??= buildIndex();
  return index;
}

export const maxPlaceWords = () => cities().maxWords;

const worldCity = (row: CityRow): KnownCity => ({
  key: normalizeText(row.name),
  name: row.name.replace(/\s*\(.*\)$/, ""),
  country: row.country,
  region: null,
  timeZone: row.tz,
});

/** Capitais: entre municípios de mesmo nome, "Belém" é a do Pará e "Campo Grande", a de Mato Grosso do Sul. */
const CAPITALS = new Map(
  Object.entries({
    AC: "Rio Branco", AL: "Maceió", AM: "Manaus", AP: "Macapá", BA: "Salvador", CE: "Fortaleza", DF: "Brasília", ES: "Vitória", GO: "Goiânia",
    MA: "São Luís", MG: "Belo Horizonte", MS: "Campo Grande", MT: "Cuiabá", PA: "Belém", PB: "João Pessoa", PE: "Recife", PI: "Teresina",
    PR: "Curitiba", RJ: "Rio de Janeiro", RN: "Natal", RO: "Porto Velho", RR: "Boa Vista", RS: "Porto Alegre", SC: "Florianópolis",
    SE: "Aracaju", SP: "São Paulo", TO: "Palmas",
  }).map(([state, city]) => [normalizeText(city), state]),
);

function brazilCity(name: string, state?: string | null): KnownCity | null {
  const { brazil, brazilAliases } = cities();
  const key = brazilAliases.get(name) ?? name;
  const found = brazil.get(key);
  if (!found || (state && !found.states.includes(state))) return null;
  // "Santa Luzia" existe em quatro estados: sem o estado, o filtro vale para todas.
  const region = state ?? CAPITALS.get(key) ?? (found.states.length === 1 ? found.states[0]! : null);
  return { key, name: found.name, country: "BR", region, timeZone: region ? (BR_STATE_TIME_ZONES[region] ?? null) : null };
}

/** Capitais e cidades com nome próprio na tabela: reconhecidas mesmo soltas numa frase. */
export function isMajorCity(name: string): boolean {
  const n = normalizeText(name);
  const { world, brazilAliases } = cities();
  return world.has(n) || brazilAliases.has(n) || CAPITALS.has(n);
}

/** Capital de um estado brasileiro ("MG" → "belo horizonte"), pela chave normalizada. */
export const capitalOf = (state: string): string => [...CAPITALS].find(([, code]) => code === state)?.[0] ?? "";

/** Todos os nomes por que se conhece uma cidade de fora do Brasil, normalizados: "lisboa", "lisbon", "lisbonne". */
export function worldCityNames(name: string, country: string): string[] {
  const row = cities().world.get(normalizeText(name))?.find((r) => r.country === country);
  return row ? [row.name.replace(/\s*\(.*\)$/, ""), ...row.aliases].map(normalizeText) : [];
}

/** Estados em que há um município com este nome (chave normalizada). */
export const statesWithCity = (key: string): string[] => cities().brazil.get(key)?.states ?? [];

/** Reconhece uma cidade pelo nome. O país ou o estado, quando conhecidos, desfazem os homônimos. */
export function findCity(name: string | null | undefined, where: { country?: string | null; region?: string | null } = {}): KnownCity | null {
  const n = normalizeText(name);
  if (!n) return null;
  const state = where.region ? (findBrazilState(where.region)?.code ?? null) : null;
  if (where.country === "BR" || (state && !where.country)) return brazilCity(n, state) ?? (state ? brazilCity(n) : null);
  const rows = cities().world.get(n) ?? [];
  const row = where.country ? rows.find((r) => r.country === where.country) : rows[0];
  if (row) return worldCity(row);
  return where.country ? null : brazilCity(n);
}

/** Cidades em que o primeiro apelido da tabela não é o nome em inglês, porque ele é igual ao nosso. */
const SAME_IN_ENGLISH = new Set(
  "Porto,Verona,Pisa,Barcelona,Granada,Alicante,Las Palmas,Paris,Lyon,Toulouse,Nice,Liège,Lausanne,Frankfurt,Düsseldorf,Stuttgart,Leipzig,Dresden,Nuremberg,Heidelberg,Dublin,Malmo,Aarhus,Reykjavik,Tallinn,Vilnius,Gdansk,Cluj-Napoca,Zagreb,Buenos Aires,Santiago,San José,San José (Califórnia),Washington,Montreal,Hong Kong,Bangalore,Mumbai,Tel Aviv,Lagos (Nigéria)".split(","),
);

/** "Milão" → "Milan": nome da cidade para as buscas em inglês. */
export function englishCityName(name: string, country: string): string {
  const row = cities().world.get(normalizeText(name))?.find((r) => r.country === country);
  if (!row?.aliases[0] || SAME_IN_ENGLISH.has(row.name)) return name;
  return row.aliases[0].replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

export interface CityFilter {
  key: string;
  name: string;
  country: string | null;
  region: string | null;
}

/**
 * Lê o texto de um filtro de cidade: "Juiz de Fora", "Juiz de Fora, MG", "Lisboa, Portugal".
 * Uma cidade desconhecida vira filtro pelo próprio nome.
 */
export function parseCityFilter(label: string): CityFilter | null {
  const text = label.trim();
  if (!text) return null;
  const m = /^(.+?)\s*(?:,|\s[-–]\s|\/)\s*([^,/]+)$/.exec(text);
  if (m) {
    const [name, tail] = [m[1]!, m[2]!.trim()];
    const state = findBrazilState(tail);
    const inState = state && brazilCity(normalizeText(name), state.code);
    if (inState) return { key: inState.key, name: inState.name, country: "BR", region: state.code };
    const country = countryFromName(tail);
    if (country) {
      const city = findCity(name, { country });
      return { key: city?.key ?? normalizeText(name), name: city?.name ?? name, country, region: null };
    }
  }
  const city = findCity(text);
  if (city) return { key: city.key, name: city.name, country: city.country, region: city.region };
  const key = normalizeText(text);
  return key ? { key, name: text, country: null, region: null } : null;
}

/** "Juiz de Fora, MG" · "Lisboa". É também o texto que volta para o filtro. */
export function cityLabel(city: { name: string; country?: string | null; region?: string | null }): string {
  return city.country === "BR" && city.region ? `${city.name}, ${city.region}` : city.name;
}

const SMALL_WORDS = new Set(["de", "da", "do", "das", "dos", "e", "di", "del", "della", "la", "le", "les", "sur", "sous", "en", "et", "am", "an", "der", "den", "und", "of", "the", "upon", "aan"]);

/** "BOULOGNE-BILLANCOURT" → "Boulogne-Billancourt". Nomes com minúsculas ficam como vieram. */
export function tidyName(name: string): string {
  if (/[a-zà-ÿ]/.test(name) || name.length < 4) return name;
  let first = true;
  return name.toLowerCase().replace(/[\p{L}\d]+/gu, (word) => {
    const keep = !first && SMALL_WORDS.has(word);
    first = false;
    return keep ? word : word[0]!.toUpperCase() + word.slice(1);
  });
}

export interface ResolvedPlace {
  city: string | null;
  cityKey: string | null;
  region: string | null;
  countryCode: string | null;
  timeZone: string | null;
  /** Sobra do campo de cidade que descreve o local ("São Paulo · Frei Caneca"). */
  venueHint: string | null;
}

/** Junta cidade, estado e país como a fonte os escreveu. */
export function resolvePlace(input: { city?: string | null; region?: string | null; country?: string | null }): ResolvedPlace {
  let country = countryFromName(input.country);
  let rawCity = (input.city ?? "").replace(/\s+/g, " ").trim();
  let region = input.region?.trim() || null;
  let venueHint: string | null = null;

  const split = /^(.+?)\s+[·|•]\s+(.+)$/.exec(rawCity);
  if (split) [rawCity, venueHint] = [split[1]!, split[2]!];
  rawCity = rawCity.replace(/\s*\([^)]*\)\s*$/, "").replace(/^\d{4,6}(-\d{3})?\s+/, "").replace(/\s+\d{4,6}$/, "").trim();
  // "Vitória, ES" · "Belo Horizonte - MG" · "Lisbon, Portugal"
  const tail = /^(.+?)\s*(?:,|\s[-–]\s|\/)\s*([^,/]+)$/.exec(rawCity);
  if (tail) {
    const state = (!country || country === "BR") && findBrazilState(tail[2]!);
    const tailCountry = countryFromName(tail[2]!);
    if (state && brazilCity(normalizeText(tail[1]!), state.code)) [rawCity, region, country] = [tail[1]!, state.code, "BR"];
    else if (tailCountry && (!country || country === tailCountry)) [rawCity, country] = [tail[1]!, tailCountry];
    else if (country === "US" || country === "CA") [rawCity, region] = [tail[1]!, region ?? tail[2]!];
  }

  if (country === "BR") region = findBrazilState(region)?.code ?? null;
  const known = rawCity ? findCity(rawCity, { country, region: country === "BR" || !country ? region : null }) : null;
  if (known) {
    country ??= known.country;
    if (known.country === "BR") region = known.region ?? region;
  }
  const city = known?.name ?? (rawCity ? tidyName(rawCity) : null);
  return {
    city: city || null,
    cityKey: known?.key ?? (normalizeText(city) || null),
    region: region ? region.slice(0, 80) : null,
    countryCode: country,
    timeZone: known?.timeZone ?? (country === "BR" && region ? (BR_STATE_TIME_ZONES[region] ?? null) : country ? (COUNTRY_TIME_ZONES[country] ?? null) : null),
    venueHint,
  };
}

export function timeZoneOfCountry(country: string | null | undefined): string | null {
  return country ? (COUNTRY_TIME_ZONES[country] ?? (country === "BR" ? "America/Sao_Paulo" : null)) : null;
}

/** "Lisboa, Portugal" · "Juiz de Fora, MG" · "Brasil" — para mostrar na tela. */
export function placeLabel(e: { city: string | null; region?: string | null; countryCode: string | null }): string {
  if (e.countryCode === "BR") return e.city ? [e.city, e.region].filter(Boolean).join(", ") : e.region ? `${stateName(e.region)}, Brasil` : "Brasil";
  const country = e.countryCode ? countryName(e.countryCode, "pt") : null;
  // Luxemburgo, Singapura: a cidade já diz o país.
  if (e.city && country && normalizeText(e.city) === normalizeText(country)) return e.city;
  return [e.city, country].filter(Boolean).join(", ");
}

/** Endereço numa linha só, sem repetir o que uma parte já diz: "Espaço X, Rua Y, 100, Juiz de Fora, MG". */
export function fullPlace(e: { venue: string | null; address: string | null; city: string | null; region?: string | null; countryCode: string | null }): string | null {
  const parts: string[] = [];
  for (const part of [e.venue, e.address, placeLabel(e)]) {
    if (!part) continue;
    const said = normalizeText(parts.join(" "));
    // "Lisboa, Portugal" depois de um endereço que já termina em "1200 Lisboa" só repetiria a cidade.
    if (parts.length && (said.includes(normalizeText(part)) || (part !== e.address && e.city && said.includes(normalizeText(e.city))))) continue;
    if (part === e.address && e.venue && normalizeText(part).startsWith(normalizeText(e.venue))) parts.length = 0;
    parts.push(part);
  }
  return parts.join(", ") || null;
}

export const stateName = (code: string) => BRAZIL_STATES.find((s) => s.code === code)?.name ?? code;

/** Cidade com agenda pública no Luma, pelo endereço curto da agenda. */
export interface LumaCity {
  slug: string;
  id: string;
  key: string;
  name: string;
  country: string;
  timeZone: string;
}

export const LUMA_CITIES: LumaCity[] = CITY_ROWS.filter((r) => r.luma).map((r) => ({
  slug: r.luma!.slug,
  id: r.luma!.id,
  key: normalizeText(r.name),
  name: r.name.replace(/\s*\(.*\)$/, ""),
  country: r.country,
  timeZone: r.tz,
}));
const LUMA_BY_SLUG = new Map(LUMA_CITIES.map((c) => [c.slug, c]));
export const lumaCity = (slug: string) => LUMA_BY_SLUG.get(slug) ?? null;

export { isCountryCode };
