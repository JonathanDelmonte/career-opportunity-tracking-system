import { SENIORITIES, SENIORITY_LABELS } from "@/modules/sources/classify";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { SEARCHABLE_SOURCES, type SearchableSource } from "@/modules/sources/types";

/** Opções do formulário de operação (usadas no cliente e na validação do servidor). */

export const OPERATION_NAME_MAX = 80;
export const OBJECTIVE_MAX = 500;
export const KEYWORDS_MAX = 15;
export const EXCLUDED_MAX = 20;
export const CITIES_MAX = 10;
export const BOARDS_MAX = 30;
/** Cabem todas as regiões que uma pesquisa pode escolher, abertas em países. */
export const COUNTRIES_MAX = 130;
/** Operações por perfil: cada uma custa execuções do agendador e consultas às fontes. */
export const OPERATIONS_PER_PROFILE_MAX = 12;

/** De quanto em quanto tempo uma operação de vagas pode rodar, em minutos. A primeira é o ritmo do agendador, e a padrão. */
export const JOB_INTERVALS = [30, 120, 360, 720, 1440] as const;
export const JOB_INTERVAL_DEFAULT = JOB_INTERVALS[0];

/** "A cada 30 min", "A cada 12 h", "Uma vez por dia". */
export function frequencyLabel(minutes: number): string {
  if (minutes >= 10_080) return "Uma vez por semana";
  if (minutes === 1440) return "Uma vez por dia";
  return minutes >= 60 ? `A cada ${minutes / 60} h` : `A cada ${minutes} min`;
}

const COUNT_WORDS = {
  EVENTS: { fetched: ["lido", "lidos"], matched: ["combina", "combinam"], created: ["novo", "novos"], found: ["evento encontrado", "eventos encontrados"], none: "Nenhum evento novo", fresh: ["evento novo", "eventos novos"] },
  JOBS: { fetched: ["lida", "lidas"], matched: ["compatível", "compatíveis"], created: ["nova", "novas"], found: ["vaga compatível", "vagas compatíveis"], none: "Nenhuma vaga nova", fresh: ["vaga nova", "vagas novas"] },
} as const;

type RunKind = keyof typeof COUNT_WORDS;

const counted = (n: number, [one, many]: readonly [string, string]) => `${n.toLocaleString("pt-BR")} ${n === 1 ? one : many}`;

interface SourceResult {
  status: string;
  matched: number;
  created: number;
  /** Quando vem, entra na conta: "120 lidos". */
  fetched?: number;
  /** Quando vem, a rodada olhou só o que mudou na fonte: "3 com mudança". */
  evaluated?: number;
  message?: string | null;
}

/** "120 lidos · 1 combina · 1 novo · Lida em 22/12". Uma fonte que não foi consultada mostra só o motivo. */
export function sourceDetail(kind: RunKind, s: SourceResult): string {
  const words = COUNT_WORDS[kind];
  const consulted = s.matched > 0 || !s.message || ["ok", "partial", "up_to_date"].includes(s.status);
  const parts = !consulted
    ? []
    : [
        s.fetched !== undefined && counted(s.fetched, words.fetched),
        ...(s.evaluated === 0 ? ["sem mudança desde a última busca"] : [s.evaluated && `${s.evaluated.toLocaleString("pt-BR")} com mudança`, counted(s.matched, words.matched), counted(s.created, words.created)]),
      ];
  return [...parts, s.message].filter(Boolean).join(" · ");
}

/** "128 vagas compatíveis, 3 novas". Quando a rodada olhou só o que mudou nas fontes, o total não diz nada: "3 vagas novas". */
export function runSummary(kind: RunKind, run: { matched: number; created: number; sources: SourceResult[] }): string {
  const words = COUNT_WORDS[kind];
  if (run.sources.some((s) => s.evaluated !== undefined)) return run.created ? counted(run.created, words.fresh) : words.none;
  return `${counted(run.matched, words.found)}, ${counted(run.created, words.created)}`;
}

export const SENIORITY_OPTIONS = SENIORITIES.map((value) => ({ value, label: SENIORITY_LABELS[value] }));

/** Idiomas que o Farol reconhece no texto dos anúncios. */
export const AD_LANGUAGES = [
  { value: "pt", label: "Português" },
  { value: "en", label: "Inglês" },
  { value: "es", label: "Espanhol" },
  { value: "it", label: "Italiano" },
  { value: "fr", label: "Francês" },
  { value: "de", label: "Alemão" },
  { value: "nl", label: "Holandês" },
  { value: "sv", label: "Sueco" },
] as const;
export const AD_LANGUAGE_CODES = AD_LANGUAGES.map((l) => l.value) as [string, ...string[]];

export const CURRENCY_OPTIONS = [
  { value: "BRL", label: "R$ Real" },
  { value: "EUR", label: "€ Euro" },
  { value: "USD", label: "US$ Dólar" },
  { value: "GBP", label: "£ Libra" },
  { value: "CHF", label: "CHF Franco" },
] as const;
export const CURRENCY_CODES = CURRENCY_OPTIONS.map((c) => c.value) as [string, ...string[]];

export const MAX_AGE_OPTIONS = [
  { value: "3", label: "3 dias" },
  { value: "7", label: "1 semana" },
  { value: "14", label: "2 semanas" },
  { value: "30", label: "1 mês" },
  { value: "60", label: "2 meses" },
  { value: "any", label: "Qualquer data" },
] as const;

export interface SourceOption {
  value: SearchableSource;
  label: string;
  description: string;
  needsKey: boolean;
}

export const SOURCE_OPTIONS: SourceOption[] = SEARCHABLE_SOURCES.map((key) => {
  const info = SOURCE_INFO[key];
  return { value: key, label: info.label, description: info.coverage, needsKey: info.apiKey === "required" };
});

/** A fonte de um país só serve a buscas que o incluem. As do Brasil também entram quando nenhum país foi escolhido. */
function serves(source: SearchableSource, countries: readonly string[]): boolean {
  const { onlyIn } = SOURCE_INFO[source];
  return !onlyIn || countries.includes(onlyIn) || (onlyIn === "BR" && !countries.length);
}

/**
 * Fontes marcadas numa operação nova: as que servem aos países dela, e as que pedem chave só com a chave cadastrada.
 * O IEL publica quase só estágios e entra para quem estuda ou procura um.
 */
export function defaultSources({ countries, keyed, internships }: { countries: readonly string[]; keyed: readonly string[]; internships: boolean }): SearchableSource[] {
  return SOURCE_OPTIONS.filter((o) => serves(o.value, countries) && (!o.needsKey || keyed.includes(o.value)) && (o.value !== "iel" || internships)).map((o) => o.value);
}

/** Fontes que servem a esta operação e que ela ainda não usa: as que chegaram depois de ela ser criada, por exemplo. */
export function unusedSources(op: { sources: readonly string[]; countries: readonly string[] }, keyed: readonly string[]): SourceOption[] {
  return SOURCE_OPTIONS.filter((o) => !op.sources.includes(o.value) && (!o.needsKey || keyed.includes(o.value)) && serves(o.value, op.countries));
}
