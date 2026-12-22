import { normalizeText } from "@/modules/sources/text";
import { isYesNo, pickOption, pickYesNo, yesNoOf } from "./options";
import type { FieldType } from "./types";

/** Formato de cada tipo de campo: o que entra no formulário sempre passa por aqui. */

export const SHORT_TEXT_MAX = 500;
export const LONG_TEXT_MAX = 4_000;

const DECIMAL = /^-?\d{1,12}(?:[.,]\d{1,4})?$/;

/** Aceita "2026-12-22" e "22/12/2026" (dia primeiro). */
export function isoDate(raw: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const local = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(raw);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]].map(Number) : local ? [local[3], local[2], local[1]].map(Number) : [];
  if (!y || !m || !d) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Ajusta a resposta ao campo: opção exatamente como está no formulário, número sem unidade, data em
 * ISO, texto no tamanho certo. Nulo quando a resposta não serve para o campo.
 */
export function coerceValues(field: { type: FieldType; options: readonly string[] }, raw: readonly string[]): string[] | null {
  const values = raw.map((v) => v.trim()).filter(Boolean);
  if (!values.length || field.type === "FILE") return null;
  if (field.options.length) {
    const chosen = values.map((v) => {
      const exact = field.options.find((o) => o === v) ?? field.options.find((o) => normalizeText(o) === normalizeText(v) && normalizeText(v));
      return exact ?? null;
    });
    if (chosen.some((c) => c === null)) return null;
    const unique = [...new Set(chosen as string[])];
    return field.type === "MULTI_SELECT" || field.type === "CHECKBOX" ? unique : unique.length === 1 ? unique : null;
  }
  const text = values.join("\n");
  switch (field.type) {
    case "NUMBER":
      return DECIMAL.test(text) ? [text.replace(",", ".")] : null;
    case "DATE": {
      const date = isoDate(text);
      return date ? [date] : null;
    }
    case "LONG_TEXT":
      return [text.slice(0, LONG_TEXT_MAX)];
    case "TEXT":
      return [text.replace(/\s+/g, " ").slice(0, SHORT_TEXT_MAX)];
    case "YES_NO": {
      const answer = yesNoOf(text);
      return answer ? [text.slice(0, 40)] : null;
    }
    // Sem opções, marcar ou não é uma declaração da pessoa.
    default:
      return null;
  }
}

/** Texto livre (do banco de respostas) para um campo com ou sem opções. */
export function textToValues(field: { type: FieldType; options: readonly string[] }, text: string): string[] | null {
  const direct = coerceValues(field, [text]);
  if (direct || !field.options.length) return direct;
  if (field.type === "MULTI_SELECT") return coerceValues(field, text.split(/[\n;]+/));
  const yn = isYesNo(field.options) ? yesNoOf(text) : null;
  const option = yn ? pickYesNo(field.options, yn) : pickOption(field.options, [text]);
  return option ? [option] : null;
}
