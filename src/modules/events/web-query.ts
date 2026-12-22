import { countryName } from "@/lib/countries";
import { isRegion, type Region } from "@/modules/sources/location";
import { categoryGroup, categoryLabel, type EventCategory } from "./categories";
import { countriesOf, dateWindow, hasPlace, isPlaceCode, placeCodeLabel, type EventCriteria } from "./criteria";
import { englishCityName, parseCityFilter } from "./places";

/**
 * Texto da busca na web. É tudo o que sai do Farol para o serviço de busca: assunto, lugar e período. A
 * tela mostra esse mesmo texto antes de a pessoa buscar.
 */

export interface WebQuery {
  text: string;
  language: "pt" | "en";
  /** País que recebe preferência nos resultados, quando a busca é de um só. */
  country: string | null;
}

const EN_CATEGORY: Record<EventCategory, string> = {
  TECHNOLOGY: "technology",
  AI: "artificial intelligence",
  SOFTWARE: "software development",
  ENTREPRENEURSHIP: "entrepreneurship",
  STARTUPS: "startup",
  INNOVATION: "innovation",
  BUSINESS: "business",
  MARKETING: "marketing",
  FINANCE: "finance",
  DESIGN: "design",
  AUDIOVISUAL: "film and audiovisual",
  ENGINEERING: "engineering",
  SCIENCE: "science",
  EDUCATION: "education",
  CAREER: "career",
  WORKSHOP: "workshops",
  CONFERENCE: "conferences",
  TRADE_FAIR: "trade fairs",
  UNIVERSITY: "university events",
  NETWORKING: "networking events",
};
const PT_TYPE: Partial<Record<EventCategory, string>> = {
  WORKSHOP: "workshops e oficinas",
  CONFERENCE: "congressos",
  TRADE_FAIR: "feiras profissionais",
  UNIVERSITY: "eventos universitários",
  NETWORKING: "encontros de networking",
};
const REGION_NAMES: Record<Region, { pt: string; en: string }> = {
  WORLDWIDE: { pt: "", en: "" },
  EU: { pt: "na União Europeia", en: "in the European Union" },
  EUROPE: { pt: "na Europa", en: "in Europe" },
  EMEA: { pt: "na Europa, no Oriente Médio e na África", en: "in Europe, the Middle East and Africa" },
  LATAM: { pt: "na América Latina", en: "in Latin America" },
  AMERICAS: { pt: "nas Américas", en: "in the Americas" },
  NORTH_AMERICA: { pt: "na América do Norte", en: "in North America" },
  APAC: { pt: "na Ásia e na Oceania", en: "in Asia-Pacific" },
};

const PORTUGUESE = new Set(["BR", "PT", "AO", "MZ", "CV"]);
const ACRONYMS = /^(IA|UX|TI)\b/;
/** Assunto no meio da frase: "Inteligência artificial" → "inteligência artificial". */
const inline = (label: string) => (ACRONYMS.test(label) ? label : label.replace(/^./, (c) => c.toLowerCase()));
const join = (items: string[], and: string) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`);

function placeText(c: EventCriteria, pt: boolean): string {
  const cities = c.cities.slice(0, 2).map((label) => {
    const city = parseCityFilter(label);
    return pt || !city?.country || city.country === "BR" ? label : `${englishCityName(city.name, city.country)}, ${countryName(city.country, "en")}`;
  });
  if (cities.length) return `${pt ? "em" : "in"} ${join(cities, pt ? "e" : "and")}`;
  const region = c.places.find(isRegion);
  if (region) return REGION_NAMES[region][pt ? "pt" : "en"];
  const names = c.places.filter(isPlaceCode).slice(0, 3).map((p) => (pt || p.startsWith("BR-") ? placeCodeLabel(p) : countryName(p, "en")));
  if (!names.length) return pt ? "no Brasil" : "";
  return `${pt ? "em" : "in"} ${join(names, pt ? "e" : "and")}`;
}

/** "janeiro a março de 2027"; períodos longos, só os anos. */
function periodText(c: EventCriteria, pt: boolean, timeZone: string, now: Date): string {
  const { from, until } = dateWindow(c, timeZone, now);
  const months = (until.year - from.year) * 12 + until.month - from.month;
  if (months > 5) return from.year === until.year || from.month >= 11 ? String(until.year) : `${from.year} ${until.year}`;
  const name = (d: { year: number; month: number }) => new Intl.DateTimeFormat(pt ? "pt-BR" : "en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(d.year, d.month - 1, 1)));
  const of = pt ? " de " : " ";
  if (months === 0) return `${name(from)}${of}${from.year}`;
  return from.year === until.year ? `${name(from)} ${pt ? "a" : "to"} ${name(until)}${of}${until.year}` : `${name(from)}${of}${from.year} ${pt ? "a" : "to"} ${name(until)}${of}${until.year}`;
}

/** Monta o texto da busca; null quando não há assunto (a web inteira responderia qualquer coisa). */
export function webQuery(c: EventCriteria, opts: { timeZone: string; now: Date }): WebQuery | null {
  const themes = c.categories.filter((x) => categoryGroup(x) === "theme").slice(0, 2);
  const types = c.categories.filter((x) => categoryGroup(x) === "type").slice(0, 2);
  if (!themes.length && !types.length && !c.keywords.length) return null;
  const countries = countriesOf(c);
  // Uma região inteira ("Europa") inclui Portugal, mas quase todas as páginas estão em inglês.
  const pt = !hasPlace(c) ? !c.excludedCountries.includes("BR") : countries.every((x) => PORTUGUESE.has(x)) || (countries.length <= 3 && countries.some((x) => PORTUGUESE.has(x)));
  const online = c.formats.length === 1 && c.formats[0] === "ONLINE";
  const where = online && !hasPlace(c) ? "" : placeText(c, pt);
  const when = periodText(c, pt, opts.timeZone, opts.now);
  // As outras palavras costumam ser a primeira em mais idiomas.
  const keyword = c.keywords[0] ?? "";
  let text: string;
  if (pt) {
    const subject = join([...themes.map((x) => inline(categoryLabel(x))), ...(keyword ? [keyword] : [])], "e");
    const kind = types.length ? join(types.map((x) => PT_TYPE[x]!), "e") : "eventos";
    text = [`${kind}${online ? " online" : ""}${c.freeOnly ? " gratuitos" : ""}${subject ? ` de ${subject}` : ""}`, where, when, "inscrições"].filter(Boolean).join(", ").replace(/, (em|no|na|nas) /, " $1 ");
  } else {
    const subject = join([...themes.map((x) => EN_CATEGORY[x]), ...(keyword ? [keyword] : [])], "and");
    const kind = types.length ? join(types.map((x) => EN_CATEGORY[x]), "and") : "events";
    text = [`${c.freeOnly ? "free " : ""}${online ? "online " : ""}${subject ? `${subject} ` : ""}${kind}`, where, when, "registration"].filter(Boolean).join(", ").replace(/, (in) /, " $1 ");
  }
  return { text: text.replace(/\s+/g, " ").trim().slice(0, 380), language: pt ? "pt" : "en", country: countries.length === 1 ? countries[0]! : !hasPlace(c) && pt && !online ? "BR" : null };
}
