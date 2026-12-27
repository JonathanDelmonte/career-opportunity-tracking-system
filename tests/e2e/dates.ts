/** Datas do mundo fictício e dos roteiros: sempre em relação a hoje, no fuso dos perfis (Brasília). */

const DAY = 86_400_000;
const ZONE = "America/Sao_Paulo";

const inZone = (options: Intl.DateTimeFormatOptions) => (date: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: ZONE, ...options }).format(date);

/** AAAA-MM-DD, `n` dias depois de hoje. */
export const day = (n = 0): string => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(Date.now() + n * DAY);
/** Um horário de Brasília, `n` dias depois de hoje. */
export const at = (n: number, time: string): Date => new Date(`${day(n)}T${time}:00-03:00`);
/** Há tantos dias e horas. */
export const ago = (days: number, hours = 0): Date => new Date(Date.now() - days * DAY - hours * 3_600_000);

/** Como as telas escrevem: "10/01/2027", "10 de jan. de 2027" e "14:00". */
export const shortDate = inZone({ day: "2-digit", month: "2-digit", year: "numeric" });
export const longDate = inZone({ day: "numeric", month: "short", year: "numeric" });
export const clock = inZone({ hour: "2-digit", minute: "2-digit" });
