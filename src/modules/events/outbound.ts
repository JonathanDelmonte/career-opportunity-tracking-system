import { countryName } from "@/lib/countries";
import { normalizeText } from "@/lib/utils";
import { categoryGroup, categoryLabel } from "./categories";
import { countriesOf, hasPlace, type EventCriteria } from "./criteria";
import { parseCityFilter } from "./places";

/**
 * Sites que não oferecem a busca deles a outros programas (ou proíbem a leitura automática). O Farol não
 * os consulta: só monta o endereço da busca de cada um com as mesmas palavras, para a pessoa abrir.
 */

export interface OutboundSearch {
  label: string;
  href: string;
}

const slug = (text: string) => normalizeText(text).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function outboundSearches(c: EventCriteria): OutboundSearch[] {
  const theme = c.categories.find((x) => categoryGroup(x) === "theme") ?? c.categories[0];
  const words = c.keywords[0] ?? (theme ? categoryLabel(theme) : "");
  const city = c.cities.length === 1 ? parseCityFilter(c.cities[0]!) : null;
  const countries = countriesOf(c);
  const inBrazil = !hasPlace(c) ? !c.excludedCountries.includes("BR") : countries.includes("BR");
  const online = c.formats.length === 1 && c.formats[0] === "ONLINE";

  const out: OutboundSearch[] = [];
  if (inBrazil) {
    const sympla = new URLSearchParams({ ...(words ? { s: words } : {}), ...(city?.country === "BR" && city.region ? { city: `${slug(city.name)}-${city.region.toLowerCase()}` } : {}) });
    out.push({ label: "Sympla", href: `https://www.sympla.com.br/eventos${sympla.size ? `?${sympla}` : ""}` });
    out.push({ label: "Even3", href: `https://www.even3.com.br/eventos/${words ? `?${new URLSearchParams({ q: words })}` : ""}` });
  }
  const country = countries.length === 1 ? countries[0]! : !hasPlace(c) && inBrazil ? "BR" : null;
  if (country || online) {
    const where = online && !country ? "online" : `${slug(countryName(country!, "en"))}${city ? `--${slug(city.name)}` : ""}`;
    out.push({ label: "Eventbrite", href: `https://www.eventbrite.com.br/d/${where}/${words ? `${slug(words)}/` : "events/"}` });
  }
  const meetup = new URLSearchParams({ keywords: words, source: "EVENTS" });
  if (city?.country) meetup.set("location", `${city.country.toLowerCase()}--${city.name}`);
  out.push({ label: "Meetup", href: `https://www.meetup.com/pt-BR/find/?${meetup}` });
  const google = [c.categories.some((x) => categoryGroup(x) === "type") ? categoryLabel(c.categories.find((x) => categoryGroup(x) === "type")!) : "eventos", words, city?.name ?? (country ? countryName(country, "pt") : ""), online ? "online" : ""];
  out.push({ label: "Google", href: `https://www.google.com/search?${new URLSearchParams({ q: [...new Set(google.filter(Boolean))].join(" ") })}` });
  return out;
}
