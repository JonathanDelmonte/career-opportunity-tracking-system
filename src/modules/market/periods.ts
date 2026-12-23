/** Períodos das séries: ano, trimestre, mês ou semana, sempre em ordem alfabética igual à do tempo. */

const YEAR = /^\d{4}$/;
const QUARTER = /^(\d{4})-Q([1-4])$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const WEEK = /^(\d{4})-W(\d{2})$/;

const MONTHS = ["jan.", "fev.", "mar.", "abr.", "mai.", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

/** "2026-Q3" → "3º tri. de 2026"; "2026-11" → "nov. de 2026"; "2026-W51" → "semana 51 de 2026". */
export function periodLabel(period: string): string {
  const quarter = QUARTER.exec(period);
  if (quarter) return `${quarter[2]}º tri. de ${quarter[1]}`;
  const month = MONTH.exec(period);
  if (month) return `${MONTHS[Number(month[2]) - 1] ?? month[2]} de ${month[1]}`;
  const week = WEEK.exec(period);
  if (week) return `semana ${Number(week[2])} de ${week[1]}`;
  return period;
}

export const periodYear = (period: string): number => Number(period.slice(0, 4));

/** Fim do período, para saber a idade do número. */
export function periodEnd(period: string): Date {
  const year = periodYear(period);
  const quarter = QUARTER.exec(period);
  if (quarter) return new Date(Date.UTC(year, Number(quarter[2]) * 3, 0));
  const month = MONTH.exec(period);
  if (month) return new Date(Date.UTC(year, Number(month[2]), 0));
  const week = WEEK.exec(period);
  if (week) return isoWeekEnd(year, Number(week[2]));
  return new Date(Date.UTC(year, 11, 31));
}

/** Domingo que encerra a semana ISO. */
function isoWeekEnd(year: number, week: number): Date {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7);
  return new Date(Date.UTC(year, 0, monday + (week - 1) * 7 + 6));
}

/** Semana ISO de uma data: "2026-W52". */
export function isoWeek(d: Date): string {
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - ((day.getUTCDay() + 6) % 7) - 1);
  const start = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - start) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** O mesmo período de um ano antes. */
export function yearBefore(period: string): string {
  return YEAR.test(period) ? String(Number(period) - 1) : `${periodYear(period) - 1}${period.slice(4)}`;
}
