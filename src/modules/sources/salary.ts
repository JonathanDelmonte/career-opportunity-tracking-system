import type { SalaryPeriod } from "@/generated/prisma/enums";

export interface SalaryInfo {
  min: number | null;
  max: number | null;
  currency: string | null;
  period: SalaryPeriod | null;
  text: string | null;
}

export const EMPTY_SALARY: SalaryInfo = { min: null, max: null, currency: null, period: null, text: null };

const CURRENCY_SYMBOLS: [RegExp, string][] = [
  [/R\$/, "BRL"],
  [/US\$|USD/i, "USD"],
  [/CA\$|CAD/i, "CAD"],
  [/A\$|AUD/i, "AUD"],
  [/€|EUR/i, "EUR"],
  [/£|GBP/i, "GBP"],
  [/CHF/i, "CHF"],
  [/₹|INR/i, "INR"],
  [/\$/, "USD"],
];

/** Converte "k"/"mil" e separadores de milhar em número. */
function toNumber(raw: string, suffix: string | undefined): number | null {
  let s = raw.trim();
  // "35,3k" → 35.3k; "120,000" → 120000; "3.5k" → 3500; "5.000" (pt/de) → 5000
  if (suffix) s = s.replace(",", ".");
  else if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, "");
  else s = s.replace(",", ".");
  const n = Number.parseFloat(s);
  if (!Number.isFinite(n)) return null;
  const mult = suffix && /^(k|mil)$/i.test(suffix) ? 1000 : suffix && /^m$/i.test(suffix) ? 1_000_000 : 1;
  return Math.round(n * mult);
}

/**
 * Lê faixas salariais escritas livremente ("$75k - $95k", "$14 - $20/hour", "R$ 3.000 a R$ 4.000 por mês").
 * Quando não entende o texto, guarda só o texto original — nunca inventa valores.
 */
export function parseSalaryText(text: string | null | undefined, defaultCurrency?: string | null): SalaryInfo {
  if (!text) return EMPTY_SALARY;
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return EMPTY_SALARY;
  const result: SalaryInfo = { ...EMPTY_SALARY, text: clean.slice(0, 120) };

  let currency: string | null = null;
  for (const [re, code] of CURRENCY_SYMBOLS)
    if (re.test(clean)) {
      currency = code;
      break;
    }
  result.currency = currency ?? defaultCurrency ?? null;

  const numbers = [...clean.matchAll(/(\d+(?:[.,]\d+)*)\s*(k|mil|m)?\b/gi)]
    .map((m) => toNumber(m[1]!, m[2]))
    .filter((n): n is number => n !== null && n > 0);
  if (!numbers.length) return result;

  const lower = clean.toLowerCase();
  let period: SalaryPeriod | null = null;
  if (/(\/|per |por |a |an |pro )\s*(hour|hr|h|hora|stunde)\b|hourly|\/h\b|por hora/.test(lower)) period = "HOUR";
  else if (/(\/|per |por |a |pro )\s*(month|mo|m[eê]s|monat)\b|monthly|mensal/.test(lower)) period = "MONTH";
  else if (/(\/|per |por |a |pro )\s*(year|yr|ano|jahr)\b|annual|yearly|anual|p\.a\.|brutto/.test(lower)) period = "YEAR";

  const [a, b] = numbers;
  const min = a!;
  const max = b !== undefined && b >= min ? b : null;
  // Sem período explícito: valores altos são anuais; baixos ficam indefinidos.
  if (!period) period = min >= 10_000 ? "YEAR" : null;
  result.min = min;
  result.max = max;
  result.period = period;
  return result;
}

/** Normaliza o período informado pelas APIs ("annual", "1 YEAR", "monthly", "hour"). */
export function periodFrom(value: string | null | undefined): SalaryPeriod | null {
  if (!value) return null;
  const v = value.toLowerCase();
  if (/hour|hora|stunde/.test(v)) return "HOUR";
  if (/month|mes|monat/.test(v)) return "MONTH";
  if (/year|annual|ano|jahr/.test(v)) return "YEAR";
  return null;
}

/** Valor mensal aproximado (para comparar com o mínimo da operação). */
export function monthlyValue(amount: number, period: SalaryPeriod | null): number | null {
  if (period === "MONTH") return amount;
  if (period === "YEAR") return amount / 12;
  if (period === "HOUR") return amount * 160;
  return null;
}
