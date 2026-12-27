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

/** Como as telas escrevem: "05/01/2027", "05 de jan. de 2027" e "14:00". */
export const shortDate = inZone({ day: "2-digit", month: "2-digit", year: "numeric" });
export const longDate = inZone({ day: "2-digit", month: "short", year: "numeric" });
export const clock = inZone({ hour: "2-digit", minute: "2-digit" });
/** Na agenda, o ano só aparece quando não é o de hoje: "5 de mai." ou "5 de jan. de 2027". */
export const agendaDate = (date: Date): string => inZone({ day: "numeric", month: "short", ...(shortDate(date).endsWith(day().slice(0, 4)) ? {} : { year: "numeric" }) })(date);

/** Idade, hoje, de quem nasceu em AAAA-MM-DD. */
export const ageOf = (birth: string): number => Number(day().slice(0, 4)) - Number(birth.slice(0, 4)) - (day().slice(5) < birth.slice(5) ? 1 : 0);
