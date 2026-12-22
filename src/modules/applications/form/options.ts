import { COUNTRY_NAMES } from "@/lib/locale-names";
import { parseLocation } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";

/** Escolha da opção de um campo de seleção que diz a mesma coisa que a resposta. */

const YES = /^(yes|yeah|y|sim|si|s|ja|oui|true|verdadeiro|i do|i am|i have|eu tenho|eu sou|tenho|possuo|concordo)( |$)/;
const NO = /^(no|nope|n|nao|non|nein|nee|false|falso|i do not|i don t|i am not|i have not|nao tenho|nao possuo|none|nenhum[a]?)( |$)/;

export type YesNo = "yes" | "no";

export function yesNoOf(option: string): YesNo | null {
  const n = normalizeText(option);
  if (NO.test(n)) return "no";
  if (YES.test(n)) return "yes";
  return null;
}

/** O campo é uma pergunta de sim ou não? (Opções "Yes"/"No" e, às vezes, uma terceira de recusa.) */
export function isYesNo(options: readonly string[]): boolean {
  if (options.length < 2 || options.length > 4) return false;
  const kinds = options.map(yesNoOf);
  return kinds.includes("yes") && kinds.includes("no");
}

/** Opção que responde "sim" ou "não". Nula se houver mais de uma (ex.: "Yes, with a visa" e "Yes, citizen"). */
export function pickYesNo(options: readonly string[], answer: YesNo): string | null {
  const matching = options.filter((o) => yesNoOf(o) === answer);
  if (matching.length === 1) return matching[0]!;
  // "Yes" sozinho vence as variações com explicação.
  return matching.find((o) => normalizeText(o).split(" ").length === 1) ?? null;
}

/** Primeira opção igual a um dos textos; depois, a única que o contém como palavra(s) inteira(s). */
export function pickOption(options: readonly string[], wanted: readonly (string | null | undefined)[]): string | null {
  const list = options.map((o) => ({ option: o, norm: normalizeText(o) }));
  const targets = wanted.map((w) => normalizeText(w)).filter(Boolean);
  for (const t of targets) {
    const exact = list.find((o) => o.norm === t);
    if (exact) return exact.option;
  }
  for (const t of targets) {
    const containing = list.filter((o) => ` ${o.norm} `.includes(` ${t} `));
    if (containing.length === 1) return containing[0]!.option;
  }
  return null;
}

/** Opção que cita o país (nome em qualquer idioma da interface ou sigla). */
export function pickCountry(options: readonly string[], country: string): string | null {
  const names = new Set<string>();
  for (const rows of Object.values(COUNTRY_NAMES)) for (const [code, name] of rows) if (code === country) names.add(normalizeText(name));
  const exact = options.find((o) => names.has(normalizeText(o)) || normalizeText(o) === country.toLowerCase());
  if (exact) return exact;
  const byName = options.filter((o) => {
    const parsed = parseLocation(o);
    return parsed.countryCodes.length === 1 && parsed.countryCodes[0] === country;
  });
  return byName.length === 1 ? byName[0]! : null;
}

export interface NumericRange {
  min: number;
  max: number;
}

/** "1-3 years" → 1 a 3; "5+" → 5 ou mais; "Less than 1 year" → 0 a 1; "None" → 0. */
export function rangeOf(option: string): NumericRange | null {
  const raw = option.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/(\d),(\d)/g, "$1.$2");
  const nums = [...raw.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (/(^|\b)(none|nenhum|nenhuma|sem experiencia|no experience|zero)\b/.test(raw) && !nums.length) return { min: 0, max: 0 };
  if (!nums.length) return null;
  const [a, b] = nums as [number, number | undefined];
  if (/(less than|under|below|menos de|ate|up to|fewer than|inferior a|<)\s*\d/.test(raw)) return { min: 0, max: a };
  if (b !== undefined) return { min: Math.min(a, b), max: Math.max(a, b) };
  if (/\d\s*(\+|or more|ou mais|and above|and over|anos ou mais|years or more|plus)|(more than|over|above|mais de|acima de|at least|pelo menos|>)\s*\d/.test(raw)) return { min: a, max: Infinity };
  return { min: a, max: a };
}

/** Opção cuja faixa contém o valor. Em faixas que se encostam ("1-3", "3-5"), vale a que começa nele. */
export function pickRange(options: readonly string[], value: number): string | null {
  const ranges = options.map((o) => ({ option: o, range: rangeOf(o) })).filter((r): r is { option: string; range: NumericRange } => r.range !== null);
  if (ranges.length < 2) return null;
  const hits = ranges.filter(({ range }) => (range.min === range.max ? Math.floor(value) === range.min : value >= range.min && value <= range.max));
  if (!hits.length) return null;
  return hits.sort((a, b) => b.range.min - a.range.min)[0]!.option;
}
