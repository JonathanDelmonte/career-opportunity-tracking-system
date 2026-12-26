import { COUNTRY_NAMES } from "@/lib/locale-names";
import { COUNTRY_CODES, EEA_NON_EU, EU_MEMBERS, SWITZERLAND } from "@/lib/countries";
import { isRegion, type Region } from "@/lib/regions";
import { normalizeText } from "./text";

/**
 * Leitura de locais escritos livremente pelas fontes ("San Francisco, CA", "Remote - LATAM",
 * "São Paulo - SP", "Zürich", "USA, Canada, Europe") em países ISO e regiões.
 *
 * É uma heurística: quando não reconhece o local, devolve listas vazias — e a vaga é tratada como
 * "local não identificado", nunca como compatível ou incompatível por suposição.
 */

export { isRegion, REGION_LABELS, REGIONS, type Region } from "@/lib/regions";

export type WorkModeGuess = "REMOTE" | "HYBRID" | "ONSITE";

const EUROPE_EXTRA = ["GB", "AL", "BA", "ME", "MK", "RS", "MD", "UA", "AD", "MC", "SM", "VA", "GI", "IM", "JE", "GG", "FO"];
const LATAM = ["AR", "BO", "BR", "CL", "CO", "CR", "CU", "DO", "EC", "SV", "GT", "HN", "MX", "NI", "PA", "PY", "PE", "PR", "UY", "VE"];
const MIDDLE_EAST_AFRICA = [
  "AE", "SA", "QA", "KW", "BH", "OM", "IL", "JO", "LB", "TR", "EG", "MA", "TN", "DZ", "ZA", "NG", "KE", "GH", "RW", "UG", "TZ", "ET", "SN", "CI", "CM",
];
const APAC = ["AU", "NZ", "JP", "KR", "CN", "HK", "TW", "SG", "MY", "TH", "VN", "PH", "ID", "IN", "PK", "BD", "LK", "NP"];

const EUROPE = [...EU_MEMBERS, ...EEA_NON_EU, SWITZERLAND, ...EUROPE_EXTRA];

const REGION_COUNTRIES: Record<Region, readonly string[]> = {
  WORLDWIDE: COUNTRY_CODES,
  EU: EU_MEMBERS,
  EUROPE,
  EMEA: [...EUROPE, ...MIDDLE_EAST_AFRICA],
  LATAM,
  AMERICAS: [...LATAM, "US", "CA", "JM", "TT", "BS", "BB", "BZ", "GY", "SR", "HT"],
  NORTH_AMERICA: ["US", "CA", "MX"],
  APAC,
};

/** Expande códigos de país e regiões num conjunto de países. */
export function expandScope(scope: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const code of scope) {
    if (isRegion(code)) for (const c of REGION_COUNTRIES[code]) out.add(c);
    else out.add(code);
  }
  return out;
}

// ───────────────────────────── Dicionários ─────────────────────────────

const ALIASES: Record<string, string> = {
  usa: "US",
  "u s a": "US",
  "u s": "US",
  "united states of america": "US",
  "estados unidos da america": "US",
  eua: "US",
  america: "US",
  uk: "GB",
  "u k": "GB",
  "great britain": "GB",
  britain: "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  inglaterra: "GB",
  holland: "NL",
  "the netherlands": "NL",
  netherland: "NL",
  "czech republic": "CZ",
  czechia: "CZ",
  "south korea": "KR",
  korea: "KR",
  uae: "AE",
  "u a e": "AE",
  emirates: "AE",
  turkiye: "TR",
  "republic of ireland": "IE",
  "hong kong sar": "HK",
  "mainland china": "CN",
  brasil: "BR",
  "the philippines": "PH",
  russia: "RU",
  vietnam: "VN",
  "viet nam": "VN",
  "ivory coast": "CI",
  macedonia: "MK",
  "bosnia": "BA",
  "slovak republic": "SK",
  "dominican republic": "DO",
  "puerto rico": "PR",
  schweiz: "CH",
  suisse: "CH",
  svizzera: "CH",
  osterreich: "AT",
  deutschland: "DE",
  espana: "ES",
  italia: "IT",
  nederland: "NL",
  belgique: "BE",
  belgie: "BE",
  danmark: "DK",
  norge: "NO",
  sverige: "SE",
  suomi: "FI",
  polska: "PL",
  "cesko": "CZ",
  magyarorszag: "HU",
};

/** Siglas que, sozinhas, identificam um país sem ambiguidade relevante em anúncios de vagas. */
const UNAMBIGUOUS_CODES = new Set(["US", "USA", "UK", "UAE", "EUA"]);

const US_STATES: Record<string, string> = {
  AL: "alabama", AK: "alaska", AZ: "arizona", AR: "arkansas", CA: "california", CO: "colorado", CT: "connecticut",
  DE: "delaware", FL: "florida", GA: "georgia", HI: "hawaii", ID: "idaho", IL: "illinois", IN: "indiana", IA: "iowa",
  KS: "kansas", KY: "kentucky", LA: "louisiana", ME: "maine", MD: "maryland", MA: "massachusetts", MI: "michigan",
  MN: "minnesota", MS: "mississippi", MO: "missouri", MT: "montana", NE: "nebraska", NV: "nevada", NH: "new hampshire",
  NJ: "new jersey", NM: "new mexico", NY: "new york", NC: "north carolina", ND: "north dakota", OH: "ohio", OK: "oklahoma",
  OR: "oregon", PA: "pennsylvania", RI: "rhode island", SC: "south carolina", SD: "south dakota", TN: "tennessee",
  TX: "texas", UT: "utah", VT: "vermont", VA: "virginia", WA: "washington", WV: "west virginia", WI: "wisconsin",
  WY: "wyoming", DC: "district of columbia",
};

const CA_PROVINCES: Record<string, string> = {
  AB: "alberta", BC: "british columbia", MB: "manitoba", NB: "new brunswick", NL: "newfoundland", NS: "nova scotia",
  NT: "northwest territories", NU: "nunavut", ON: "ontario", PE: "prince edward island", QC: "quebec",
  SK: "saskatchewan", YT: "yukon",
};

/** "IL" depois de uma cidade é tanto Illinois quanto Israel; "CA", Califórnia e Canadá. */
export const isNorthAmericanState = (code: string): boolean => Object.hasOwn(US_STATES, code) || Object.hasOwn(CA_PROVINCES, code);

const BR_STATES: Record<string, string> = {
  AC: "acre", AL: "alagoas", AP: "amapa", AM: "amazonas", BA: "bahia", CE: "ceara", DF: "distrito federal",
  ES: "espirito santo", GO: "goias", MA: "maranhao", MT: "mato grosso", MS: "mato grosso do sul", MG: "minas gerais",
  PA: "para", PB: "paraiba", PR: "parana", PE: "pernambuco", PI: "piaui", RJ: "rio de janeiro", RN: "rio grande do norte",
  RS: "rio grande do sul", RO: "rondonia", RR: "roraima", SC: "santa catarina", SP: "sao paulo", SE: "sergipe",
  TO: "tocantins",
};

/** Cidades frequentes em anúncios de vagas (normalizadas) → país. */
const CITIES: Record<string, string> = {
  // Brasil
  "sao paulo": "BR", "rio de janeiro": "BR", "belo horizonte": "BR", "brasilia": "BR", curitiba: "BR", "porto alegre": "BR",
  recife: "BR", salvador: "BR", fortaleza: "BR", florianopolis: "BR", campinas: "BR", goiania: "BR", manaus: "BR",
  belem: "BR", vitoria: "BR", "sao jose dos campos": "BR", "ribeirao preto": "BR", sorocaba: "BR", santos: "BR",
  joinville: "BR", londrina: "BR", maringa: "BR", uberlandia: "BR", "juiz de fora": "BR", niteroi: "BR", natal: "BR",
  "joao pessoa": "BR", maceio: "BR", aracaju: "BR", teresina: "BR", "sao luis": "BR", "campo grande": "BR", cuiaba: "BR",
  "porto velho": "BR", "boa vista": "BR", macapa: "BR", palmas: "BR", "rio branco": "BR", barueri: "BR", osasco: "BR",
  "santo andre": "BR", "sao bernardo do campo": "BR", guarulhos: "BR", blumenau: "BR", "caxias do sul": "BR",
  // Europa
  london: "GB", manchester: "GB", edinburgh: "GB", glasgow: "GB", bristol: "GB", cambridge: "GB", oxford: "GB",
  birmingham: "GB", leeds: "GB", belfast: "GB", dublin: "IE", cork: "IE", galway: "IE",
  berlin: "DE", munich: "DE", munchen: "DE", hamburg: "DE", frankfurt: "DE", "frankfurt am main": "DE", cologne: "DE",
  koln: "DE", dusseldorf: "DE", stuttgart: "DE", leipzig: "DE", dresden: "DE", heidelberg: "DE", karlsruhe: "DE",
  nuremberg: "DE", nurnberg: "DE", hannover: "DE", bonn: "DE", essen: "DE", dortmund: "DE", bremen: "DE", mannheim: "DE",
  paris: "FR", lyon: "FR", marseille: "FR", toulouse: "FR", bordeaux: "FR", lille: "FR", nantes: "FR", nice: "FR",
  montpellier: "FR", strasbourg: "FR", rennes: "FR", grenoble: "FR", "sophia antipolis": "FR",
  amsterdam: "NL", rotterdam: "NL", utrecht: "NL", "the hague": "NL", "den haag": "NL", eindhoven: "NL", delft: "NL",
  brussels: "BE", bruxelles: "BE", brussel: "BE", antwerp: "BE", antwerpen: "BE", ghent: "BE", gent: "BE",
  luxembourg: "LU", zurich: "CH", geneva: "CH", geneve: "CH", basel: "CH", lausanne: "CH", bern: "CH", zug: "CH",
  vienna: "AT", wien: "AT", graz: "AT", linz: "AT", salzburg: "AT", innsbruck: "AT",
  madrid: "ES", barcelona: "ES", valencia: "ES", seville: "ES", sevilla: "ES", malaga: "ES", bilbao: "ES",
  lisbon: "PT", lisboa: "PT", porto: "PT", braga: "PT", coimbra: "PT", aveiro: "PT",
  milan: "IT", milano: "IT", rome: "IT", roma: "IT", turin: "IT", torino: "IT", bologna: "IT", florence: "IT",
  firenze: "IT", naples: "IT", napoli: "IT", genoa: "IT", genova: "IT", padova: "IT", padua: "IT", verona: "IT",
  pisa: "IT", trieste: "IT", bari: "IT", palermo: "IT", catania: "IT", venezia: "IT", venice: "IT", bergamo: "IT",
  brescia: "IT", modena: "IT", parma: "IT", trento: "IT",
  stockholm: "SE", gothenburg: "SE", goteborg: "SE", malmo: "SE", uppsala: "SE", linkoping: "SE", vasteras: "SE", orebro: "SE", copenhagen: "DK", kobenhavn: "DK", aarhus: "DK",
  oslo: "NO", bergen: "NO", helsinki: "FI", espoo: "FI", tampere: "FI", reykjavik: "IS",
  warsaw: "PL", warszawa: "PL", krakow: "PL", wroclaw: "PL", gdansk: "PL", poznan: "PL", lodz: "PL",
  prague: "CZ", praha: "CZ", brno: "CZ", budapest: "HU", bucharest: "RO", bucuresti: "RO", "cluj napoca": "RO",
  sofia: "BG", athens: "GR", thessaloniki: "GR", zagreb: "HR", ljubljana: "SI", bratislava: "SK", tallinn: "EE",
  riga: "LV", vilnius: "LT", belgrade: "RS", kyiv: "UA", kiev: "UA", lviv: "UA", istanbul: "TR", ankara: "TR",
  valletta: "MT", nicosia: "CY", limassol: "CY",
  // Américas
  "new york": "US", "new york city": "US", nyc: "US", "san francisco": "US", "los angeles": "US", seattle: "US",
  boston: "US", chicago: "US", austin: "US", denver: "US", atlanta: "US", miami: "US", dallas: "US", houston: "US",
  "san jose": "US", "palo alto": "US", "mountain view": "US", "menlo park": "US", sunnyvale: "US", "santa clara": "US",
  "redwood city": "US", "san diego": "US", portland: "US", philadelphia: "US", pittsburgh: "US", phoenix: "US",
  "salt lake city": "US", minneapolis: "US", detroit: "US", "washington dc": "US", nashville: "US", charlotte: "US",
  raleigh: "US", "new orleans": "US", "las vegas": "US", baltimore: "US", columbus: "US", cincinnati: "US",
  toronto: "CA", vancouver: "CA", montreal: "CA", ottawa: "CA", calgary: "CA", waterloo: "CA", edmonton: "CA",
  "mexico city": "MX", "ciudad de mexico": "MX", cdmx: "MX", guadalajara: "MX", monterrey: "MX",
  "buenos aires": "AR", cordoba: "AR", rosario: "AR", santiago: "CL", bogota: "CO", medellin: "CO", cali: "CO",
  lima: "PE", montevideo: "UY", quito: "EC", asuncion: "PY", "la paz": "BO", caracas: "VE", "san juan": "PR",
  "panama city": "PA",
  // Ásia, Oceania, África, Oriente Médio
  singapore: "SG", tokyo: "JP", osaka: "JP", seoul: "KR", beijing: "CN", shanghai: "CN", shenzhen: "CN",
  "hong kong": "HK", taipei: "TW", bangalore: "IN", bengaluru: "IN", mumbai: "IN", "new delhi": "IN", delhi: "IN",
  hyderabad: "IN", pune: "IN", chennai: "IN", gurgaon: "IN", gurugram: "IN", noida: "IN", "kuala lumpur": "MY",
  bangkok: "TH", manila: "PH", jakarta: "ID", "ho chi minh city": "VN", hanoi: "VN", sydney: "AU", melbourne: "AU",
  brisbane: "AU", perth: "AU", adelaide: "AU", canberra: "AU", auckland: "NZ", wellington: "NZ", dubai: "AE",
  "abu dhabi": "AE", doha: "QA", riyadh: "SA", "tel aviv": "IL", jerusalem: "IL", cairo: "EG", "cape town": "ZA",
  johannesburg: "ZA", nairobi: "KE", lagos: "NG", casablanca: "MA", accra: "GH", kigali: "RW",
};

const REGION_PATTERNS: [RegExp, Region][] = [
  [/\b(worldwide|anywhere|global|globally|international|mundial|qualquer lugar|weltweit|partout|ovunque|cualquier lugar|all countries)\b/, "WORLDWIDE"],
  [/\b(emea)\b/, "EMEA"],
  [/\b(european union|uniao europeia|union europea|unione europea|eu only|within the eu|in the eu)\b/, "EU"],
  [/\b(europe|europa|european|europeu|europea|europaisch)\b/, "EUROPE"],
  [/\b(latam|latin america|america latina|latinoamerica|south america|america do sul|sudamerica|central america)\b/, "LATAM"],
  [/\b(north america|america do norte|norteamerica)\b/, "NORTH_AMERICA"],
  [/\b(americas)\b/, "AMERICAS"],
  [/\b(apac|asia pacific|asia|oceania)\b/, "APAC"],
];

const REMOTE_PATTERN =
  /\b(remote|remotely|remoto|remota|teletrabalho|home office|homeoffice|anywhere|wfh|work from home|fully distributed|distributed|telearbeit|mobiles arbeiten|teletravail|full remote|100 remote|da remoto|lavoro da remoto|en remoto|trabajo remoto|distans|distansarbete)\b/;
const HYBRID_PATTERN = /\b(hybrid|hibrido|hibrida|hybride|ibrido|hybrid working|flex office|smart working|hybridarbete)\b/;
const ONSITE_PATTERN = /\b(on site|onsite|in office|in person|presencial|vor ort|sur site|in sede|en sitio|pa plats)\b/;

/** Mais de um lugar no mesmo texto: "Berlin; Spain", "London or Germany". */
const SEVERAL_PLACES = /[;|/&+\n]|\b(or|and|ou|oder|und|et|y)\b/i;

type Dictionary = { names: Map<string, string>; maxWords: number };

let dictionary: Dictionary | null = null;

function buildDictionary(): Dictionary {
  const names = new Map<string, string>();
  for (const rows of Object.values(COUNTRY_NAMES))
    for (const [code, name] of rows) {
      const n = normalizeText(name);
      if (n && !names.has(n)) names.set(n, code);
    }
  for (const [alias, code] of Object.entries(ALIASES)) names.set(normalizeText(alias), code);
  // Nomes de países que também são cidades/estados frequentes: o contexto decide.
  names.delete("georgia");
  names.delete("jordan");
  let maxWords = 1;
  for (const key of [...names.keys(), ...Object.keys(CITIES)]) maxWords = Math.max(maxWords, key.split(" ").length);
  return { names, maxWords };
}

function dict(): Dictionary {
  dictionary ??= buildDictionary();
  return dictionary;
}

/**
 * País de um campo que só traz o país ("Brazil", "U.K.", "Deutschland", "pt"), em qualquer idioma do
 * dicionário. Ao contrário de `parseLocation`, "Georgia" e "Jordan" aqui são os países.
 */
export function countryFromName(value: string | null | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^[a-z]{2}$/i.test(raw) && COUNTRY_CODES.includes(raw.toUpperCase())) return raw.toUpperCase();
  const n = normalizeText(raw);
  if (n === "georgia") return "GE";
  if (n === "jordan") return "JO";
  // "Bosnia and Herzegovina" e "Bosnia & Herzegovina" são o mesmo nome.
  return dict().names.get(n) ?? dict().names.get(n.replace(/ (and|e|y|et|und) /g, " ")) ?? null;
}

/** Região do mundo citada num texto já normalizado ("na europa" → EUROPE). */
export function regionFromText(normalized: string): Region | null {
  return REGION_PATTERNS.find(([re]) => re.test(normalized))?.[1] ?? null;
}

export interface ParsedLocation {
  countryCodes: string[];
  regions: Region[];
  workMode: WorkModeGuess | null;
  /** Restrições ligadas só ao fuso horário ("USA timezones") são ignoradas como localização. */
  timezoneOnly: boolean;
}

/**
 * Identifica países, regiões e modalidade num texto de local.
 * `hintCountry` é o país que a fonte informa: decide as siglas de estado ("Cuiabá, MT" não é Montana) e, no Brasil,
 * também os nomes de cidade que parecem de outro lugar ("Nova Lima, MG" não é o Peru). Num texto com uma cidade só, o
 * país escrito ou informado vale mais do que o nome dela: "San José, Costa Rica" não fica nos Estados Unidos.
 * Com `assumed`, o país é só o provável, e não desmente uma cidade de outro.
 */
export function parseLocation(raw: string | null | undefined, hintCountry?: string | null, { assumed = false } = {}): ParsedLocation {
  const result: ParsedLocation = { countryCodes: [], regions: [], workMode: null, timezoneOnly: false };
  if (!raw) return result;
  const original = raw.trim();
  if (!original) return result;

  const countries = new Set<string>();
  const regions = new Set<Region>();

  // Trechos de fuso horário não são restrições de país ("USA timezones", "CET +/- 2h").
  const withoutTimezones = original.replace(/[^,;|/()]*\b(time ?zones?|timezones?|fuso|fusos|utc|gmt|cet|est|pst)\b[^,;|/()]*/gi, " ");
  if (withoutTimezones.trim().length < original.length && !withoutTimezones.replace(/[\s,;|/()-]+/g, "")) result.timezoneOnly = true;

  const norm = normalizeText(withoutTimezones);

  if (REMOTE_PATTERN.test(norm)) result.workMode = "REMOTE";
  else if (HYBRID_PATTERN.test(norm)) result.workMode = "HYBRID";
  else if (ONSITE_PATTERN.test(norm)) result.workMode = "ONSITE";
  if (HYBRID_PATTERN.test(norm) && result.workMode === "REMOTE" && !/\b(fully|100) remote\b/.test(norm)) result.workMode = "HYBRID";

  for (const [re, region] of REGION_PATTERNS) if (re.test(norm)) regions.add(region);

  // Nomes de países, estados e cidades (janela de até N palavras).
  const { names, maxWords } = dict();
  const state = hintCountry === "BR" ? /(?:,|\s-|\/)\s*([A-Z]{2})$/.exec(withoutTimezones.trim())?.[1] : undefined;
  const brazilian = Boolean(state && state in BR_STATES);
  if (brazilian) countries.add("BR");
  const words = brazilian ? [] : norm.split(" ").filter(Boolean);
  const named = new Set<string>();
  const cities: string[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let len = Math.min(maxWords, words.length - i); len >= 1; len--) {
      const phrase = words.slice(i, i + len).join(" ");
      const country = names.get(phrase);
      if (country) {
        countries.add(country);
        named.add(country);
        i += len - 1;
        break;
      }
      const city = CITIES[phrase];
      if (city) {
        countries.add(city);
        cities.push(city);
        i += len - 1;
        break;
      }
      if (len >= 1 && phrase.length > 3) {
        const stateUs = Object.entries(US_STATES).find(([, n]) => n === phrase);
        if (stateUs && phrase !== "georgia") {
          countries.add("US");
          i += len - 1;
          break;
        }
        const stateBr = Object.entries(BR_STATES).find(([, n]) => n === phrase);
        if (stateBr && len > 1) {
          countries.add("BR");
          i += len - 1;
          break;
        }
        const province = Object.entries(CA_PROVINCES).find(([, n]) => n === phrase);
        if (province && len > 1) {
          countries.add("CA");
          i += len - 1;
          break;
        }
      }
    }
  }

  const country = named.size ? (named.size === 1 ? [...named][0] : null) : assumed ? null : hintCountry;
  if (country && cities.length === 1 && cities[0] !== country && !SEVERAL_PLACES.test(withoutTimezones)) countries.delete(cities[0]!);

  // Siglas de estado depois de vírgula, hífen ou barra: "Austin, TX", "São Paulo - SP", "Curitiba/PR".
  // Só decidem quando nenhum nome de cidade ou país foi reconhecido ("Maceió, AL" fica no Brasil).
  if (countries.size === 0) {
    const stateMatches = [...withoutTimezones.matchAll(/(?:,|\s-\s|\/)\s*([A-Z]{2})\b(?!\s*[a-z])/g)].map((m) => m[1]!);
    for (const code of stateMatches) {
      const br = code in BR_STATES;
      const us = code in US_STATES;
      const ca = code in CA_PROVINCES;
      const brFormat = new RegExp(`(\\s-\\s|/)\\s*${code}\\b`).test(withoutTimezones);
      if (br && (brFormat || hintCountry === "BR" || !us)) countries.add("BR");
      else if (us && hintCountry !== "CA") countries.add("US");
      else if (ca) countries.add("CA");
    }
  }

  // Siglas de país sem ambiguidade ("USA", "UK", "UAE").
  for (const m of withoutTimezones.matchAll(/\b([A-Z]{2,3})\b/g)) {
    const token = m[1]!;
    if (!UNAMBIGUOUS_CODES.has(token)) continue;
    countries.add(token === "UK" ? "GB" : token === "UAE" ? "AE" : "US");
  }
  // Código ISO isolado no fim ("Berlin, DE", "Lisbon, PT") quando o texto é "cidade, XX" e XX não é estado.
  const tail = withoutTimezones.match(/,\s*([A-Z]{2})\s*$/);
  if (tail && COUNTRY_CODES.includes(tail[1]!) && !(tail[1]! in US_STATES) && !(tail[1]! in BR_STATES) && !(tail[1]! in CA_PROVINCES))
    countries.add(tail[1]!);

  // "Remote - US" → país; "Remote" puro → modalidade, sem país.
  result.countryCodes = [...countries].sort();
  result.regions = [...regions];
  if (result.regions.includes("WORLDWIDE")) result.regions = ["WORLDWIDE"];
  return result;
}

/** Países + regiões numa só lista (para remoteScope). */
export function scopeOf(parsed: ParsedLocation): string[] {
  return [...parsed.regions, ...parsed.countryCodes];
}
