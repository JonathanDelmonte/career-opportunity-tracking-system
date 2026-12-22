import { oneLine } from "@/modules/sources/text";
import { isYesNo } from "./options";
import type { FormField } from "./types";

export const QUESTIONS_MAX = 150;
const LABEL_MAX = 600;
const OPTION_MAX = 300;
const OPTIONS_MAX = 400;

/** Só o que o Farol usa, em tamanho limitado: os campos vêm da página de um site qualquer. */
export function cleanFields(fields: readonly FormField[]): FormField[] {
  return fields.slice(0, QUESTIONS_MAX).map((f) => {
    const options = f.options.slice(0, OPTIONS_MAX).map((o) => oneLine(o, OPTION_MAX) ?? "").filter(Boolean);
    return {
      id: f.id.slice(0, 200),
      label: oneLine(f.label, LABEL_MAX) ?? "",
      // Na página, "Sim" e "Não" são uma lista como outra qualquer; na API do Greenhouse, já vêm assim.
      type: f.type === "SELECT" && isYesNo(options) ? "YES_NO" : f.type,
      options,
      required: f.required,
      name: f.name?.slice(0, 200) ?? null,
      autocomplete: f.autocomplete?.slice(0, 100) ?? null,
      section: f.section ? oneLine(f.section, 200) : null,
    };
  });
}
