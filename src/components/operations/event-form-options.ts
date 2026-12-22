import { CATEGORY_OPTIONS } from "@/modules/events/categories";
import { HORIZON_OPTIONS } from "@/modules/events/criteria";
import { EVENT_SOURCE_INFO } from "@/modules/events/registry";
import { EVENT_INTERVALS, EVENT_SEARCH_SOURCES } from "@/modules/events/types";

/** Opções do formulário de operação de eventos, montadas no servidor para não levar as regras ao navegador. */
export const EVENT_FORM_OPTIONS = {
  themes: CATEGORY_OPTIONS.themes.map(({ value, label }) => ({ value, label })),
  types: CATEGORY_OPTIONS.types.map(({ value, label }) => ({ value, label })),
  sources: EVENT_SEARCH_SOURCES.map((value) => {
    const info = EVENT_SOURCE_INFO[value];
    return { value, label: info.label, description: info.coverage, needsKey: info.apiKey === "required" };
  }),
  horizons: HORIZON_OPTIONS,
  intervals: EVENT_INTERVALS,
};
