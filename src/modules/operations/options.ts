import { SENIORITIES, SENIORITY_LABELS } from "@/modules/sources/classify";
import { SOURCE_INFO } from "@/modules/sources/registry";
import { SEARCHABLE_SOURCES, type SearchableSource } from "@/modules/sources/types";

/** Opções do formulário de operação (usadas no cliente e na validação do servidor). */

export const OPERATION_NAME_MAX = 80;
export const KEYWORDS_MAX = 15;
export const EXCLUDED_MAX = 20;
export const CITIES_MAX = 10;
export const BOARDS_MAX = 30;
/** Operações por perfil: cada uma custa execuções do agendador e consultas às fontes. */
export const OPERATIONS_PER_PROFILE_MAX = 12;

/** "A cada 30 min", "A cada 12 h", "Uma vez por dia". */
export function frequencyLabel(minutes: number): string {
  if (minutes >= 10_080) return "Uma vez por semana";
  if (minutes === 1440) return "Uma vez por dia";
  return minutes >= 60 ? `A cada ${minutes / 60} h` : `A cada ${minutes} min`;
}

const COUNT_WORDS = {
  EVENTS: { fetched: ["lido", "lidos"], matched: ["combina", "combinam"], created: ["novo", "novos"] },
  JOBS: { fetched: ["lida", "lidas"], matched: ["compatível", "compatíveis"], created: ["nova", "novas"] },
} as const;

interface SourceResult {
  status: string;
  matched: number;
  created: number;
  /** Quando vem, entra na conta: "120 lidos". */
  fetched?: number;
  message?: string | null;
}

/** "120 lidos · 1 combina · 1 novo · Lida em 22/12". Uma fonte que não foi consultada mostra só o motivo. */
export function sourceDetail(kind: keyof typeof COUNT_WORDS, s: SourceResult): string {
  const count = (key: "fetched" | "matched" | "created") => {
    const n = s[key];
    return n === undefined ? "" : `${n.toLocaleString("pt-BR")} ${COUNT_WORDS[kind][key][n === 1 ? 0 : 1]}`;
  };
  const consulted = s.matched > 0 || !s.message || ["ok", "partial", "up_to_date"].includes(s.status);
  return [...(consulted ? [count("fetched"), count("matched"), count("created")] : []), s.message].filter(Boolean).join(" · ");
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

/** Fontes marcadas numa operação nova. Adzuna e Jooble entram sozinhas quando a chave estiver cadastrada, e a Suécia, quando está nos países. */
export const DEFAULT_SOURCES: SearchableSource[] = ["remotive", "arbeitnow", "himalayas", "remoteok", "jobicy", "github"];

/** Fontes que servem a esta operação e que ela ainda não usa: as que chegaram depois de ela ser criada, por exemplo. */
export function unusedSources(op: { sources: readonly string[]; countries: readonly string[] }, keyed: readonly string[]): SourceOption[] {
  return SOURCE_OPTIONS.filter((o) => !op.sources.includes(o.value) && (!o.needsKey || keyed.includes(o.value)) && (o.value !== "jobtech" || op.countries.includes("SE")));
}
