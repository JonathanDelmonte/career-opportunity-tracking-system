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

/** Fontes marcadas numa operação nova. Adzuna e Jooble entram sozinhas quando a chave estiver cadastrada. */
export const DEFAULT_SOURCES: SearchableSource[] = ["remotive", "arbeitnow", "himalayas"];
