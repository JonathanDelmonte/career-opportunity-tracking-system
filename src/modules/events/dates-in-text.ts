import { isValidDateParts, type DateParts } from "@/lib/dates";

/**
 * Datas e horários escritos no meio de um texto, em português, inglês, espanhol, italiano, francês e
 * alemão. Serve para saber se uma página fala de algo que ainda vai acontecer e para conferir cada data
 * que a IA devolve: só vale a que está escrita na página.
 */

export interface FoundDate {
  /** Posição no texto original. */
  index: number;
  length: number;
  day: number;
  month: number;
  /** Nulo quando o texto não diz o ano. */
  year: number | null;
}

/** Minúsculas e sem acento, com o mesmo comprimento do texto original (as posições continuam valendo). */
export function foldText(text: string): string {
  let out = "";
  for (const c of text) {
    const base = c.normalize("NFD")[0]!.toLowerCase();
    // Emojis e letras que mudam de tamanho viram espaços do mesmo tamanho.
    out += base.length === c.length ? base : " ".repeat(c.length);
  }
  return out;
}

const MONTHS: Record<string, number> = {};
const month = (n: number, names: string) => names.split(" ").forEach((name) => (MONTHS[name] = n));
month(1, "janeiro january enero gennaio janvier januar jan ene janv");
month(2, "fevereiro february febrero febbraio fevrier februar fev feb fevr");
month(3, "marco march marzo mars marz mar");
month(4, "abril april aprile avril abr apr avr");
month(5, "maio may mayo maggio mai mag");
month(6, "junho june junio giugno juin juni jun giu");
month(7, "julho july julio luglio juillet juli jul lug juil");
month(8, "agosto august aout ago aug");
month(9, "setembro september septiembre settembre septembre set sep sept");
month(10, "outubro october octubre ottobre octobre oktober out oct ott okt");
month(11, "novembro november noviembre novembre nov");
month(12, "dezembro december diciembre dicembre decembre dezember dez dec dic");

/** Abreviações que também são palavras comuns ("2 out of 3", "mar", "may"): pedem "de", barra ou ano ao lado. */
const AMBIGUOUS = new Set(["set", "out", "mar", "may", "march", "mars", "ago", "dez", "mag", "gen", "lug", "sep", "dic", "mai", "jun", "juin"]);

const NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const DAY = "([0-3]?\\d)(?:\\s?(?:º|°|ª|o|a|st|nd|rd|th|er|\\.))?";
const RANGE = "\\s*(?:a|ao|ate|to|till|until|through|and|al|au|bis|e|et|y|und|-|–|—|&|,)\\s*(?:o\\s+|dia\\s+|the\\s+|le\\s+)?";
const YEAR = "(?:\\s*(?:de|del|di|,|/|-|\\.|')?\\s*(20\\d{2}|(?<=[/'.-])\\d{2}(?!\\d|:)))?";
const DAY_FIRST = new RegExp(`(?<![\\d/.:-])${DAY}(?:${RANGE}${DAY})?(\\s*(?:de|del|di|of)?\\s*[/.-]?\\s*)(${NAMES})(?![a-z])\\.?${YEAR}`, "g");
const MONTH_FIRST = new RegExp(`(?<![a-z])(${NAMES})(?![a-z])\\.?\\s+${DAY}(?:${RANGE}${DAY})?(?![\\d:])(?:,?\\s*(20\\d{2}))?`, "g");
const NUMERIC = /(?<![\d/.:-])(\d{1,2})([/.-])(\d{1,2})\2(20\d{2}|\d{2})(?!\d)/g;
const NUMERIC_RANGE = /(?<![\d/.:-])(\d{1,2})\s*(?:a|e|-|–)\s*(\d{1,2})[/.](\d{1,2})[/.](20\d{2}|\d{2})(?!\d)/g;
const ISO = /(?<![\d/.:-])(20\d{2})-(\d{2})-(\d{2})(?!\d)/g;
const SHORT = /(?<![\d/.:,-])(\d{1,2})\/(\d{1,2})(?![\d/%])/g;

const fullYear = (value: string | undefined) => (value ? (value.length === 2 ? 2000 + Number(value) : Number(value)) : null);

/** Todas as datas escritas no texto. Um intervalo dá as duas pontas. */
export function findDates(text: string): FoundDate[] {
  const t = foldText(text);
  const out: FoundDate[] = [];
  const add = (m: RegExpMatchArray, day: number, mon: number, year: number | null) => {
    // Sem ano, confere num ano bissexto: 29 de fevereiro existe.
    if (isValidDateParts(year ?? 2028, mon, day)) out.push({ index: m.index!, length: m[0].length, day, month: mon, year });
  };
  for (const m of t.matchAll(DAY_FIRST)) {
    const [, first, second, joint, name, y] = m;
    const year = fullYear(y);
    if (AMBIGUOUS.has(name!) && year === null && !/\bde\b|\bdel\b|\bdi\b|[/.]/.test(joint!)) continue;
    add(m, Number(first), MONTHS[name!]!, year);
    if (second) add(m, Number(second), MONTHS[name!]!, year);
  }
  for (const m of t.matchAll(MONTH_FIRST)) {
    const [, name, first, second, y] = m;
    const year = fullYear(y);
    if (AMBIGUOUS.has(name!) && year === null && !/^(?:may|march)$/.test(name!)) continue;
    add(m, Number(first), MONTHS[name!]!, year);
    if (second) add(m, Number(second), MONTHS[name!]!, year);
  }
  for (const m of t.matchAll(ISO)) add(m, Number(m[3]), Number(m[2]), Number(m[1]));
  for (const m of t.matchAll(NUMERIC)) {
    const [a, b, year] = [Number(m[1]), Number(m[3]), fullYear(m[4])];
    add(m, a, b, year);
    // "03/16/2027" só faz sentido com o mês na frente; "03/04/2027" vale dos dois jeitos.
    if (a <= 12 && a !== b) add(m, b, a, year);
  }
  for (const m of t.matchAll(NUMERIC_RANGE)) {
    const year = fullYear(m[4]);
    add(m, Number(m[1]), Number(m[3]), year);
    add(m, Number(m[2]), Number(m[3]), year);
  }
  for (const m of t.matchAll(SHORT)) add(m, Number(m[1]), Number(m[2]), null);
  return out.sort((a, b) => a.index - b.index);
}

const value = (d: DateParts) => d.year * 10_000 + d.month * 100 + d.day;

/** O texto cita esse dia? Sem ano na própria data, o ano precisa aparecer em algum lugar do texto. */
export function mentionsDay(found: FoundDate[], text: string, day: DateParts): boolean {
  const same = found.filter((f) => f.day === day.day && f.month === day.month);
  if (same.some((f) => f.year === day.year)) return true;
  return same.some((f) => f.year === null) && new RegExp(`(?<!\\d)${day.year}(?!\\d)`).test(text);
}

/** Datas do texto que caem entre dois dias. As sem ano contam quando o texto cita o ano. */
export function datesWithin(text: string, from: DateParts, until: DateParts): FoundDate[] {
  const years: number[] = [];
  for (let y = from.year; y <= until.year; y++) if (new RegExp(`(?<!\\d)${y}(?!\\d)`).test(text)) years.push(y);
  return findDates(text).filter((f) => (f.year === null ? years : [f.year]).some((year) => value({ year, month: f.month, day: f.day }) >= value(from) && value({ year, month: f.month, day: f.day }) <= value(until)));
}

/** O texto cita esse horário? Entende "19h", "19h30", "19:30", "7 pm" e "7:30 p.m.". */
export function mentionsTime(text: string, time: string): boolean {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!m) return false;
  const [hour, minute] = [Number(m[1]), m[2]!];
  const t = foldText(text);
  const h24 = `0?${hour}`;
  const h12 = `0?${hour % 12 === 0 ? 12 : hour % 12}`;
  const half = hour >= 12 ? "p" : "a";
  const patterns = [
    `(?<!\\d)${h24}\\s?[:.h]\\s?${minute}(?!\\d)`,
    `(?<!\\d)${h12}\\s?[:.]\\s?${minute}\\s?${half}\\.?\\s?m\\b`,
    ...(minute === "00" ? [`(?<!\\d)${h24}\\s?(?:h|hs|hrs|horas?|uhr|heures?|ore)(?![a-z\\d])`, `(?<!\\d)${h12}\\s?${half}\\.?\\s?m\\b`] : []),
  ];
  return patterns.some((p) => new RegExp(p).test(t));
}
