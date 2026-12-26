import { countryName, isCountryCode } from "@/lib/countries";
import { inPlace, ofPlace } from "@/lib/place-text";
import { many, one, pageNumber, withParams, type SearchParams } from "@/lib/search-params";
import type { ContractType } from "@/modules/job-search/criteria";
import type { EligibilityStatus } from "@/modules/eligibility/minors";
import { AREA_SLUGS, AREAS, areaLabel, UNKNOWN_AREA, type Area } from "@/modules/sources/areas";
import { ELIGIBILITY_LABELS } from "./labels";

/** Os filtros da lista de oportunidades. Moram no endereço da página, com nomes em português. */

export const OPPORTUNITIES_PATH = "/oportunidades";
/** O nome da lista inteira, no menu e no título dela. */
export const ALL_TITLE = "Todas as oportunidades";

export type StatusTab = "new" | "saved" | "discarded" | "all";
export const STATUS_TABS: { value: StatusTab; label: string }[] = [
  { value: "new", label: "Novas" },
  { value: "saved", label: "Salvas" },
  { value: "all", label: "Todas" },
  { value: "discarded", label: "Descartadas" },
];

/** Tipos de vaga, pela categoria que o Farol tira do anúncio. "Empregos" fica com o resto, para nenhuma vaga sumir das contas. */
const KIND_INFO = {
  empregos: { label: "Empregos", categories: [], contracts: [] },
  estagios: { label: "Estágios", categories: ["INTERNSHIP"], contracts: ["INTERNSHIP"] },
  "programas-de-formacao": { label: "Programas de formação", categories: ["TRAINEE", "APPRENTICESHIP"], contracts: ["TRAINEE", "APPRENTICESHIP"] },
  freelance: { label: "Freelance e PJ", categories: ["FREELANCE_PJ"], contracts: ["FREELANCE", "PJ"] },
  voluntariado: { label: "Voluntariado", categories: ["VOLUNTEER"], contracts: ["VOLUNTEER"] },
} as const satisfies Record<string, { label: string; categories: readonly string[]; contracts: readonly ContractType[] }>;
export type JobKind = keyof typeof KIND_INFO;
export const JOB_KINDS = Object.keys(KIND_INFO) as JobKind[];
export const kindLabel = (kind: JobKind): string => KIND_INFO[kind].label;
export const kindCategories = (kind: JobKind): readonly string[] => KIND_INFO[kind].categories;
/** Contratos que uma pesquisa avulsa pede para achar vagas deste tipo. */
export const kindContracts = (kind: JobKind): readonly ContractType[] => KIND_INFO[kind].contracts;
/** Categorias que têm um tipo só delas: as outras são empregos. */
export const OTHER_CATEGORIES: readonly string[] = JOB_KINDS.flatMap(kindCategories);
export const kindOf = (category: string | null): JobKind => JOB_KINDS.find((k) => kindCategories(k).includes(category ?? "")) ?? "empregos";

/** Onde fica a vaga: remota, fora do país da pessoa, sem lugar no anúncio ou, com o código dele, num país. */
export const REMOTE = "remoto";
export const ABROAD = "exterior";
export const NO_PLACE = "nao-informado";
/** País de quem não disse onde mora. */
export const homeCountry = (residence: string | null): string => residence ?? "BR";

const capital = (text: string) => text.replace(/^./, (x) => x.toUpperCase());
export function placeFilterLabel(place: string, home: string): string {
  if (place === REMOTE) return "Remotas";
  if (place === ABROAD) return `Fora ${ofPlace(home)}`;
  if (place === NO_PLACE) return "Lugar não informado";
  return place === home ? capital(inPlace(place)) : countryName(place);
}

const NO_AREA = "nao-identificada";

export interface OpportunityFilters {
  tab: StatusTab;
  kinds: JobKind[];
  /** Áreas, inclusive `UNKNOWN_AREA`. */
  areas: string[];
  place: string | null;
  eligibility: EligibilityStatus | null;
  operationId: string | null;
  source: string | null;
  q: string | null;
  /** "recent" (padrão) ou "score": maior nota da análise de IA primeiro (sem nota no fim). */
  sort: "recent" | "score";
  page: number;
}

/** Uma página do menu: a lista com um filtro que não sai do lugar. Em Internacionais, dá para escolher um dos países. */
export interface OpportunityPage {
  slug: string;
  title: string;
  fixed: Partial<Pick<OpportunityFilters, "kinds" | "place">>;
}

const page = (kind: JobKind): OpportunityPage => ({ slug: kind, title: kindLabel(kind), fixed: { kinds: [kind] } });
export const OPPORTUNITY_PAGES: readonly OpportunityPage[] = [
  page("empregos"),
  page("estagios"),
  page("programas-de-formacao"),
  { slug: "internacionais", title: "Oportunidades internacionais", fixed: { place: ABROAD } },
];
export const opportunityPage = (slug: string): OpportunityPage | null => OPPORTUNITY_PAGES.find((p) => p.slug === slug) ?? null;
export const pagePath = (at: OpportunityPage | null): string => (at ? `${OPPORTUNITIES_PATH}/categoria/${at.slug}` : OPPORTUNITIES_PATH);

/** Lê os filtros do endereço, ignorando o que não for válido. */
export function parseFilters(sp: SearchParams, at: OpportunityPage | null = null): OpportunityFilters {
  const tab = one(sp, "aba");
  const eligibility = one(sp, "elegibilidade");
  const kinds = new Set(many(sp, "tipo", 10));
  const areas = new Set(many(sp, "area", 30));
  const asked = one(sp, "lugar");
  const country = isCountryCode(asked.toUpperCase()) ? asked.toUpperCase() : null;
  return {
    tab: STATUS_TABS.find((t) => t.value === tab)?.value ?? "new",
    kinds: JOB_KINDS.filter((k) => kinds.has(k)),
    areas: [...AREAS.filter((a) => areas.has(AREA_SLUGS.slug(a))), ...(areas.has(NO_AREA) ? [UNKNOWN_AREA] : [])],
    place: country ?? (at?.fixed.place || ([REMOTE, ABROAD, NO_PLACE].includes(asked) ? asked : null)),
    eligibility: Object.hasOwn(ELIGIBILITY_LABELS, eligibility) ? (eligibility as EligibilityStatus) : null,
    operationId: one(sp, "operacao") || null,
    source: one(sp, "fonte") || null,
    q: one(sp, "q").slice(0, 80) || null,
    sort: one(sp, "ordem") === "nota" ? "score" : "recent",
    page: pageNumber(sp, "pagina"),
    ...(at?.fixed.kinds ? { kinds: at.fixed.kinds } : {}),
  };
}

export const areaSlug = (area: string): string => (area === UNKNOWN_AREA ? NO_AREA : AREA_SLUGS.slug(area as Area));

/** Endereço da lista com estes filtros. O que é o padrão, ou da própria página, fica de fora. */
export function opportunitiesHref(f: Partial<OpportunityFilters>, at: OpportunityPage | null = null): string {
  const params = new URLSearchParams();
  const put = (key: string, value: string | null | undefined | false) => value && params.set(key, value);
  put("aba", f.tab !== "new" && f.tab);
  put("q", f.q);
  put("tipo", !at?.fixed.kinds && f.kinds?.join(";"));
  put("area", f.areas?.map(areaSlug).join(";"));
  put("lugar", f.place !== at?.fixed.place && f.place);
  put("elegibilidade", f.eligibility);
  put("operacao", f.operationId);
  put("fonte", f.source);
  put("ordem", f.sort === "score" && "nota");
  put("pagina", f.page && f.page > 1 ? String(f.page) : null);
  return withParams(pagePath(at), params);
}

/** A mesma aba e a mesma ordem, só com o filtro da página. */
export const withoutFilters = (f: OpportunityFilters, at: OpportunityPage | null = null): OpportunityFilters => ({
  ...{ kinds: [], areas: [], place: null, eligibility: null, operationId: null, source: null, q: null, page: 1 },
  ...{ tab: f.tab, sort: f.sort },
  ...at?.fixed,
});

/** Um filtro em vigor, com o que muda ao tirá-lo. */
export interface ListFilter {
  label: string;
  without: Partial<OpportunityFilters>;
}

/** Filtros que a pessoa escolheu. O da própria página não conta: o título já o diz. */
export function listFilters(f: OpportunityFilters, names: { home: string; operation: (id: string) => string; source: (key: string) => string }, at: OpportunityPage | null = null): ListFilter[] {
  return [
    ...(f.q ? [{ label: `“${f.q}”`, without: { q: null } }] : []),
    ...(at?.fixed.kinds ? [] : f.kinds.map((k) => ({ label: kindLabel(k), without: { kinds: f.kinds.filter((x) => x !== k) } }))),
    ...f.areas.map((a) => ({ label: areaLabel(a), without: { areas: f.areas.filter((x) => x !== a) } })),
    ...(f.place && f.place !== at?.fixed.place ? [{ label: placeFilterLabel(f.place, names.home), without: { place: at?.fixed.place ?? null } }] : []),
    ...(f.eligibility ? [{ label: ELIGIBILITY_LABELS[f.eligibility], without: { eligibility: null } }] : []),
    ...(f.operationId ? [{ label: names.operation(f.operationId), without: { operationId: null } }] : []),
    ...(f.source ? [{ label: names.source(f.source), without: { source: null } }] : []),
  ];
}
