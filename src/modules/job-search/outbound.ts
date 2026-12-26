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
const google = (words: (string | null | undefined)[], tbs: string | null = null) => link("https://www.google.com/search", { q: words.filter(Boolean).join(" "), tbs });

/** As palavras e o lugar da pesquisa, prontos para outros sites. Nulo quando não há palavra nenhuma. */
function asked(s: JobSearch, home: string | null) {
  const words = sourceWords(s);
  if (!words.length) return null;
  const countries = wantedCountries(s, home && !expandScope(s.excludedCountries).has(home) ? [home] : []);
  const places = placesOf(s.cities);
  // Fora do Brasil e de Portugal, um termo em inglês acha mais.
  const local = words[0]!;
  return {
    countries,
    country: countries.length === 1 ? countries[0]! : null,
    place: places.length === 1 ? places[0]! : null,
    remoteOnly: s.workModes.length === 1 && s.workModes[0] === "REMOTE",
    local,
    abroad: words.find((w) => termLanguage(w) !== "pt") ?? local,
    lusophone: countries.length > 0 && countries.every((c) => c === "BR" || c === "PT"),
  };
}
type Asked = NonNullable<ReturnType<typeof asked>>;

export function outboundJobSearches(s: JobSearch, home: string | null): OutboundSearch[] {
  const search = asked(s, home);
  if (!search) return [];
  const { countries, country, place, remoteOnly, local, abroad, lusophone } = search;
  const what = lusophone ? local : abroad;
  const where = place ? (place.state ? `${place.name}, ${place.kind === "state" ? "Brasil" : place.state}` : place.name) : country ? countryName(country, lusophone ? "pt" : "en") : null;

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
  out.push({ label: "Google", href: google([lusophone ? "vaga" : "jobs", what, remoteOnly ? (lusophone ? "remoto" : "remote") : null, where]) });
  return out;
}

// ───────────────────────────── Pesquisa indexada ─────────────────────────────

/** Contratos e níveis que o CIEE e o Nube publicam. */
const STUDENT = new Set(["INTERNSHIP", "INTERN", "APPRENTICESHIP", "APPRENTICE"]);
/** Sem prazo escolhido: o Google guarda por anos a página de uma vaga encerrada. */
const INDEXED_DAYS = 30;
/** Uma vaga de voluntariado costuma ficar aberta por muito mais tempo. */
const VOLUNTEER_DAYS = 365;

interface IndexedGroup {
  label: string;
  sites: string[];
  /** Os sites do Brasil recebem as palavras em português e dispensam o nome do país. */
  brazil: boolean;
  volunteer?: boolean;
  student?: boolean;
}

/**
 * Sites sem atalho próprio. O Google já leu as páginas das vagas deles, e a pesquisa fica só nesses endereços.
 * O Welcome to the Jungle fica de fora: os termos pedem autorização até para links.
 */
const INDEXED: IndexedGroup[] = [
  { label: "CIEE e Nube", sites: ["portal.ciee.org.br", "nube.com.br"], brazil: true, student: true },
  { label: "Vagas.com, InfoJobs e Catho", sites: ["vagas.com.br", "infojobs.com.br", "catho.com.br"], brazil: true },
  { label: "ProgramaThor e Trabalha Brasil", sites: ["programathor.com.br", "trabalhabrasil.com.br"], brazil: true },
  { label: "Glassdoor, Wellfound e Eurojobs", sites: ["glassdoor.com", "wellfound.com", "eurojobs.com"], brazil: false },
  { label: "Atados", sites: ["atados.com.br"], brazil: true, volunteer: true },
  { label: "Idealist", sites: ["idealist.org"], brazil: false, volunteer: true },
];

function indexedSearch({ label, sites, brazil, volunteer }: IndexedGroup, { place, country, remoteOnly, local, abroad }: Asked, maxAgeDays: number | null): OutboundSearch {
  const where = place?.name ?? (!brazil && country ? countryName(country, "en") : null);
  const days = maxAgeDays ?? (volunteer ? VOLUNTEER_DAYS : INDEXED_DAYS);
  return { label, href: google([brazil ? local : abroad, remoteOnly ? (brazil ? "remoto" : "remote") : null, where, sites.map((site) => `site:${site}`).join(" OR ")], `qdr:d${days}`) };
}

/** A mesma busca no Google, só nas páginas de sites que não têm outro caminho. */
export function indexedJobSearches(s: JobSearch, home: string | null): OutboundSearch[] {
  const search = asked(s, home);
  if (!search) return [];
  const inBrazil = search.countries.includes("BR");
  const abroad = !search.countries.length || search.countries.some((c) => c !== "BR");
  const volunteer = s.contractTypes.includes("VOLUNTEER");
  const jobs = !volunteer || s.contractTypes.length > 1;
  const student = [...s.contractTypes, ...s.seniorities].some((kind) => STUDENT.has(kind));
  return INDEXED.filter((g) => {
    if (g.volunteer) return volunteer && (!g.brazil || inBrazil);
    return jobs && (g.brazil ? inBrazil : abroad) && (!g.student || student);
  }).map((g) => indexedSearch(g, search, s.maxAgeDays));
}
