import { countryName } from "@/lib/countries";
import { stateName } from "@/modules/events/places";
import type { OutboundSearch } from "@/modules/events/outbound";
import { placesOf, wantedCountries } from "@/modules/search/places";
import { termLanguage } from "@/modules/search/vocabulary";
import { expandScope } from "@/modules/sources/location";
import type { WorkMode } from "@/generated/prisma/enums";
import { sourceWords, type JobSearch } from "./criteria";

/**
 * Sites de vagas que não abrem a busca deles a outros programas (ou proíbem a leitura automática). O Farol não os
 * consulta: só monta o endereço da busca de cada um com as mesmas palavras, para a pessoa abrir.
 */

/** O Indeed tem um site por país. */
const INDEED: Record<string, string> = { BR: "br", PT: "pt", ES: "es", IT: "it", FR: "fr", DE: "de", GB: "uk", IE: "ie", NL: "nl", BE: "be", CH: "ch", AT: "at", SE: "se", CA: "ca", US: "www", AU: "au" };
const LINKEDIN_MODE: Record<WorkMode, string> = { ONSITE: "1", REMOTE: "2", HYBRID: "3" };
const GUPY_MODE: Record<WorkMode, string> = { ONSITE: "on-site", HYBRID: "hybrid", REMOTE: "remote" };

const link = (base: string, params: Record<string, string | null>) => `${base}?${new URLSearchParams(Object.entries(params).filter((p): p is [string, string] => Boolean(p[1])))}`;

export function outboundJobSearches(s: JobSearch, home: string | null): OutboundSearch[] {
  const words = sourceWords(s);
  if (!words.length) return [];
  const countries = wantedCountries(s, home && !expandScope(s.excludedCountries).has(home) ? [home] : []);
  const country = countries.length === 1 ? countries[0]! : null;
  const places = placesOf(s.cities);
  const place = places.length === 1 ? places[0]! : null;
  const remoteOnly = s.workModes.length === 1 && s.workModes[0] === "REMOTE";
  // Fora do Brasil e de Portugal, um termo em inglês acha mais.
  const local = words[0]!;
  const abroad = words.find((w) => termLanguage(w) !== "pt") ?? local;
  const lusophone = countries.length > 0 && countries.every((c) => c === "BR" || c === "PT");
  const what = lusophone ? local : abroad;
  const where = place ? (place.state ? `${place.name}, ${place.kind === "state" ? "Brasil" : place.state}` : place.name) : country ? countryName(country) : null;

  const out: OutboundSearch[] = [
    {
      label: "LinkedIn",
      href: link("https://www.linkedin.com/jobs/search/", {
        keywords: what,
        location: where,
        f_WT: s.workModes.map((m) => LINKEDIN_MODE[m]).join(","),
        f_TPR: s.maxAgeDays ? `r${s.maxAgeDays * 86_400}` : null,
      }),
    },
  ];
  if (country && INDEED[country])
    out.push({ label: "Indeed", href: link(`https://${INDEED[country]}.indeed.com/jobs`, { q: remoteOnly && lusophone ? `${what} remoto` : what, l: place ? where : null, fromage: s.maxAgeDays ? String(s.maxAgeDays) : null }) });
  if (countries.includes("BR")) {
    const state = place?.state ? `&state=${encodeURIComponent(stateName(place.state))}` : "";
    out.push({ label: "Gupy", href: `https://portal.gupy.io/job-search/term=${encodeURIComponent(local)}${state}${s.workModes.map((m) => `&workplaceTypes[]=${GUPY_MODE[m]}`).join("")}` });
  }
  if (countries.some((c) => c !== "GB" && expandScope(["EUROPE"]).has(c)))
    out.push({ label: "EURES, da União Europeia", href: link("https://europa.eu/eures/portal/jv-se/search", { page: "1", resultsPerPage: "10", orderBy: "BEST_MATCH", keywordsEverywhere: abroad, lang: "en" }) });
  out.push({ label: "Google", href: link("https://www.google.com/search", { q: [lusophone ? "vaga" : "jobs", what, remoteOnly ? (lusophone ? "remoto" : "remote") : null, where].filter(Boolean).join(" ") }) });
  return out;
}
