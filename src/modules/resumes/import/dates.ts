/**
 * Reconhecimento de datas e períodos em currículos (pt, en, es, it, fr, de).
 * Exemplos aceitos: "03/2022 – 05/2023", "mar. 2022 – atual", "março de 2022 a dezembro de 2023",
 * "Jan 2020 - Present", "2019 – 2021", "desde 2021", "2022-03 – 2023-05", "Feb 2025 – Dec 2027 (expected)".
 */

export interface PartialDate {
  year: number;
  /** null quando só o ano é conhecido (data aproximada). */
  month: number | null;
}

export interface ParsedPeriod {
  start: PartialDate | null;
  end: PartialDate | null;
  current: boolean;
  expected: boolean;
  /** Trecho exato reconhecido no texto. */
  raw: string;
}

/** Remove acentos e baixa a caixa — usado em todas as comparações. */
export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const MONTHS: Record<string, number> = {};
function addMonths(names: string[][]) {
  names.forEach((variants, i) => variants.forEach((v) => (MONTHS[fold(v)] = i + 1)));
}
// pt
addMonths([
  ["janeiro", "jan"], ["fevereiro", "fev"], ["março", "marco", "mar"], ["abril", "abr"], ["maio", "mai"], ["junho", "jun"],
  ["julho", "jul"], ["agosto", "ago"], ["setembro", "set"], ["outubro", "out"], ["novembro", "nov"], ["dezembro", "dez"],
]);
// en
addMonths([
  ["january", "jan"], ["february", "feb"], ["march", "mar"], ["april", "apr"], ["may"], ["june", "jun"],
  ["july", "jul"], ["august", "aug"], ["september", "sep", "sept"], ["october", "oct"], ["november", "nov"], ["december", "dec"],
]);
// es
addMonths([
  ["enero", "ene"], ["febrero", "feb"], ["marzo", "mar"], ["abril", "abr"], ["mayo", "may"], ["junio", "jun"],
  ["julio", "jul"], ["agosto", "ago"], ["septiembre", "setiembre", "sept", "sep"], ["octubre", "oct"], ["noviembre", "nov"], ["diciembre", "dic"],
]);
// it
addMonths([
  ["gennaio", "gen"], ["febbraio", "feb"], ["marzo", "mar"], ["aprile", "apr"], ["maggio", "mag"], ["giugno", "giu"],
  ["luglio", "lug"], ["agosto", "ago"], ["settembre", "set"], ["ottobre", "ott"], ["novembre", "nov"], ["dicembre", "dic"],
]);
// fr
addMonths([
  ["janvier", "janv"], ["fevrier", "févr", "fevr"], ["mars"], ["avril", "avr"], ["mai"], ["juin"],
  ["juillet", "juil"], ["aout", "août"], ["septembre", "sept"], ["octobre", "oct"], ["novembre", "nov"], ["decembre", "déc", "dec"],
]);
// de
addMonths([
  ["januar", "jan", "jän", "jaenner"], ["februar", "feb"], ["märz", "maerz", "mrz"], ["april", "apr"], ["mai"], ["juni", "jun"],
  ["juli", "jul"], ["august", "aug"], ["september", "sep", "sept"], ["oktober", "okt"], ["november", "nov"], ["dezember", "dez"],
]);

const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const YEAR = "(?:19[5-9]\\d|20\\d\\d)";
/** Uma data, no texto sem acentos: "março de 2022", "03/2022", "2022". */
export const DATE_TOKEN =
  `(?:\\b(?:${MONTH_ALT})\\.?\\s*(?:de\\s+|of\\s+|del\\s+|di\\s+)?${YEAR}` + // "março de 2022", "mar. 2022"
  `|(?:0?[1-9]|1[0-2])\\s*[/.\\-]\\s*${YEAR}` + // "03/2022"
  `|${YEAR}\\s*[/.\\-]\\s*(?:0?[1-9]|1[0-2])(?!\\d)` + // "2022-03"
  `|${YEAR})`; // "2022"
const PRESENT =
  "(?:atualmente|atual|presente|o\\s+momento|hoje|em\\s+andamento|cursando|present|current|now|today|ongoing|" +
  "la\\s+actualidad|actualidad|actual|en\\s+curso|oggi|attuale|in\\s+corso|aujourd'hui|aujourd’hui|present|actuel|en\\s+cours|" +
  "heute|aktuell|jetzt|laufend)";
const SEPARATOR = "(?:–|—|-|‒|―|~|→|>|a|ate|até|to|until|till|bis|au|à|a|al|hasta|fino\\s+a|ao)";
const EXPECTED = /\(?(?<!\p{L})(previs[aã]o|expected|anticipated|esperad[oa]|previst[oa]|pr[eé]vue?|voraussichtlich(?:er)?)(?!\p{L})\)?/iu;

// Trabalhamos sobre o texto "dobrado" (sem acentos, minúsculo), que preserva os índices para
// os caracteres latinos comuns em currículos.
const RANGE_RE = new RegExp(`(${DATE_TOKEN})\\s*${SEPARATOR}\\s*(${DATE_TOKEN}|${PRESENT})`, "i");
const SINCE_RE = new RegExp(`\\b(?:desde|since|seit|depuis|dal|dall'|from)\\s+(${DATE_TOKEN})`, "i");
const SINGLE_RE = new RegExp(`(?<![\\d/.-])(${DATE_TOKEN})(?![\\d/])`, "i");
const PRESENT_RE = new RegExp(`^${PRESENT}$`, "i");

function foldKeepLength(s: string): string {
  // Remove diacríticos caractere a caractere para manter os índices alinhados com o original.
  return Array.from(s)
    .map((ch) => {
      const f = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return f.length === 1 ? f.toLowerCase() : ch.toLowerCase();
    })
    .join("");
}

export function parseDateToken(token: string): PartialDate | null {
  const t = fold(token).replace(/\s+/g, " ").trim();
  let m = t.match(new RegExp(`^(${MONTH_ALT})\\.?\\s*(?:de |of |del |di )?(${YEAR})$`));
  if (m) return { year: Number(m[2]), month: MONTHS[m[1]!] ?? null };
  m = t.match(new RegExp(`^(0?[1-9]|1[0-2])\\s*[/.\\-]\\s*(${YEAR})$`));
  if (m) return { year: Number(m[2]), month: Number(m[1]) };
  m = t.match(new RegExp(`^(${YEAR})\\s*[/.\\-]\\s*(0?[1-9]|1[0-2])$`));
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  m = t.match(new RegExp(`^(${YEAR})$`));
  if (m) return { year: Number(m[1]), month: null };
  return null;
}

/** Procura um período (intervalo, "desde X" ou data única) em uma linha. */
export function findPeriod(line: string): ParsedPeriod | null {
  const folded = foldKeepLength(line);
  const expected = EXPECTED.test(line);
  let m = folded.match(RANGE_RE);
  if (m && m.index !== undefined) {
    const start = parseDateToken(m[1]!);
    const endRaw = m[2]!;
    const current = PRESENT_RE.test(endRaw.trim());
    const end = current ? null : parseDateToken(endRaw);
    if (start && (end || current)) {
      return { start, end, current, expected, raw: line.slice(m.index, m.index + m[0].length) };
    }
  }
  m = folded.match(SINCE_RE);
  if (m && m.index !== undefined) {
    const start = parseDateToken(m[1]!);
    if (start) return { start, end: null, current: true, expected, raw: line.slice(m.index, m.index + m[0].length) };
  }
  m = folded.match(SINGLE_RE);
  if (m && m.index !== undefined) {
    const d = parseDateToken(m[1]!);
    if (d) return { start: d, end: null, current: false, expected, raw: line.slice(m.index, m.index + m[0].length) };
  }
  return null;
}

const EVERY_DATE = new RegExp(`(?<!\\d)${DATE_TOKEN}(?!\\d)`, "gi");
const PRESENT_WORD = new RegExp(`(?<![\\p{L}])${PRESENT}(?![\\p{L}])`, "iu");

/** Todas as datas escritas no trecho, com o mês nulo quando só há o ano. */
export function datesIn(text: string): PartialDate[] {
  return (foldKeepLength(text).match(EVERY_DATE) ?? []).flatMap((token) => parseDateToken(token) ?? []);
}

/** Diz que continua até hoje: "atual", "em andamento", "present". */
export const saysPresent = (text: string): boolean => PRESENT_WORD.test(foldKeepLength(text)) || SINCE_RE.test(foldKeepLength(text));

/** A quebra de linha cortou o período no traço: "(2022" e, embaixo, "- 2026)". */
export function isBrokenPeriod(above: string, below: string): boolean {
  if (!/\d{4}$/.test(above) || !/^[–—-]/.test(below)) return false;
  const joined = `${above} ${below}`;
  const p = findPeriod(joined);
  const at = p ? joined.indexOf(p.raw) : -1;
  return Boolean(p?.end || p?.current) && at < above.length && at + p!.raw.length > above.length;
}

/** "(2 anos 3 meses)", "1 yr 4 mos": a duração que acompanha o período, como no PDF do LinkedIn. */
const DURATION_PART = "(?:1\\s*(?:ano|m[eê]s|year|yr|month|mo|año|anno|mese|an|jahr|monat)|\\d{1,2}\\s*(?:anos|meses|years|yrs|months|mos|años|anni|mesi|ans|mois|jahre|monate))";
const DURATION = new RegExp(`\\(?\\s*${DURATION_PART}(?:\\s*(?:e|and|y|et|und|,)?\\s*${DURATION_PART})?(?![\\p{L}])\\s*\\)?`, "iu");

/** Só a duração, sem datas: "2 anos 2 meses". */
export const isDuration = (text: string): boolean => text.length > 0 && text.replace(DURATION, "").trim() === "";

/** A duração ao lado da data: longe dela, "por 6 meses" faz parte da frase. */
const DATE_PLACE = "\ufffc";
const DURATION_BESIDE = new RegExp(`${DATE_PLACE}\\)?[\\s·,|–—-]*${DURATION.source}|(?:^|[·,|(–—-])\\s*${DURATION.source}[\\s·,|–—-]*\\(?${DATE_PLACE}\\)?`, "iu");

/** Remove o período (e marcas como "(previsão)" e a duração) de uma linha, limpando separadores soltos. */
export function stripPeriod(line: string, period: ParsedPeriod | null): string {
  let out = period ? line.replace(period.raw, DATE_PLACE).replace(DURATION_BESIDE, " ").replace(DATE_PLACE, " ") : line;
  out = out.replace(EXPECTED, " ");
  return out
    .replace(/\(\s*\)/g, " ")
    .replace(/[\t ]+/g, " ")
    .replace(/^[\s|·•,;:–—-]+|(?:[\s|·•,;:–—(-]|\s\.)+$/g, "")
    .trim();
}

/** "YYYY-MM" para inputs type=month; meses desconhecidos viram janeiro (sinalizado como aproximado). */
export function toMonthValue(d: PartialDate | null): string {
  if (!d) return "";
  return `${d.year}-${String(d.month ?? 1).padStart(2, "0")}`;
}

export function isApproximate(p: ParsedPeriod | null): boolean {
  if (!p) return false;
  return Boolean((p.start && p.start.month === null) || (p.end && p.end.month === null));
}

/** Compara com hoje: o fim está no futuro? (ex.: previsão de conclusão) */
export function isFuture(d: PartialDate | null, today = new Date()): boolean {
  if (!d) return false;
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth() + 1;
  return d.year > y || (d.year === y && (d.month ?? 12) > m);
}
