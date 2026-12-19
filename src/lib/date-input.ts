/**
 * Regras do campo de data (digitação com máscara + calendário). Funções puras: valores no formato
 * ISO que o servidor lê ("2006-03-02" para dia, "2024-03" para mês) e texto no formato brasileiro.
 */
import { calculateAge, isValidDateParts, parseDateInput } from "./dates";

export type DatePrecision = "day" | "month";

/** Dia 0 = ainda não escolhido (ou precisão de mês). */
export type PartialDate = { year: number; month: number; day: number };

export const MONTHS_LONG = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
] as const;

/** Domingo a sábado, como nos calendários brasileiros. */
export const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"] as const;

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

const pad = (n: number, size = 2) => String(n).padStart(size, "0");

export function toIso(d: PartialDate, precision: DatePrecision): string {
  return precision === "day" ? `${pad(d.year, 4)}-${pad(d.month)}-${pad(d.day)}` : `${pad(d.year, 4)}-${pad(d.month)}`;
}

export function fromIso(iso: string | null | undefined, precision: DatePrecision): PartialDate | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec((iso ?? "").trim());
  if (!m) return null;
  const d = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3] ?? 0) };
  if (precision === "month") return d.month >= 1 && d.month <= 12 ? { ...d, day: 0 } : null;
  return isValidDateParts(d.year, d.month, d.day) ? d : null;
}

/** "2006-03-02" → "02/03/2006"; "2024-03" → "03/2024". Texto que não é ISO volta como está. */
export function isoToText(iso: string | null | undefined, precision: DatePrecision): string {
  const d = fromIso(iso, precision);
  if (!d) return iso ?? "";
  return precision === "day" ? `${pad(d.day)}/${pad(d.month)}/${pad(d.year, 4)}` : `${pad(d.month)}/${pad(d.year, 4)}`;
}

/**
 * Coloca as barras enquanto a pessoa digita: "02032006" → "02/03/2006", "2/3/2006" → "02/03/2006".
 * A barra só aparece quando o dígito seguinte é digitado; assim dá para apagar normalmente.
 */
export function maskDate(raw: string, precision: DatePrecision): string {
  const iso = /^\s*\d{4}-\d{2}(-\d{2})?\s*$/.test(raw) ? isoToText(raw.trim(), precision) : raw;
  const sizes = precision === "day" ? [2, 2, 4] : [2, 4];
  const parts: string[] = [""];
  let separator = false;
  for (const ch of iso) {
    const i = parts.length - 1;
    const isLast = i === sizes.length - 1;
    if (/\d/.test(ch)) {
      if (parts[i]!.length < sizes[i]!) parts[i] += ch;
      else if (!isLast) parts.push(ch);
      separator = false;
    } else if (/[\s/.-]/.test(ch) && parts[i] && !isLast) {
      parts[i] = parts[i]!.padStart(sizes[i]!, "0");
      separator = true;
      parts.push("");
    }
  }
  // Barra digitada logo após uma parte completa continua visível ("02/").
  if (separator && parts[parts.length - 1] === "") return parts.slice(0, -1).join("/") + "/";
  return parts.filter((p, i) => p || i === 0).join("/");
}

/** Texto digitado → ISO; null enquanto a data estiver incompleta ou não existir (ex.: 31/02). */
export function textToIso(text: string, precision: DatePrecision): string | null {
  const m = precision === "day" ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) : /^()(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const d = { day: Number(m[1] || 0), month: Number(m[2]), year: Number(m[3]) };
  if (d.year < MIN_YEAR || d.year > MAX_YEAR) return null;
  if (precision === "month") return d.month >= 1 && d.month <= 12 ? toIso(d, "month") : null;
  return isValidDateParts(d.year, d.month, d.day) ? toIso(d, "day") : null;
}

/**
 * Completa o ano digitado com dois dígitos: "02/03/06" → "02/03/2006", "02/03/85" → "02/03/1985".
 * `yearsAhead`: até quantos anos no futuro ainda fazem sentido no campo (0 para nascimento).
 */
export function expandYear(text: string, precision: DatePrecision, currentYear: number, yearsAhead = 0): string {
  const m = (precision === "day" ? /^(\d{2}\/\d{2}\/)(\d{2})$/ : /^(\d{2}\/)(\d{2})$/).exec(text);
  if (!m) return text;
  const yy = Number(m[2]);
  const century = yy > (currentYear % 100) + yearsAhead ? 1900 : 2000;
  return `${m[1]}${century + yy}`;
}

/** "2006-03-02" → "2 de março de 2006"; "2024-03" → "março de 2024". */
export function describeDate(iso: string, precision: DatePrecision): string {
  const d = fromIso(iso, precision);
  if (!d) return "";
  const month = `${MONTHS_LONG[d.month - 1]} de ${d.year}`;
  return precision === "day" ? `${d.day === 1 ? "1º" : d.day} de ${month}` : month;
}

/** Idade em anos completos; null para datas inválidas ou futuras. */
export function ageFromIso(iso: string | null | undefined): number | null {
  const date = parseDateInput(iso);
  if (!date) return null;
  const age = calculateAge(date);
  return age >= 0 ? age : null;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Dia da semana (0 = domingo) do primeiro dia do mês: quantas casas ficam vazias no calendário. */
export function leadingBlanks(year: number, month: number): number {
  return new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
}

/** Soma meses atravessando anos: (2025, 12) + 1 → (2026, 1). */
export function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + by;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}
