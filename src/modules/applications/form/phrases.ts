import { baseLang } from "@/lib/languages";
import { toDateInput } from "@/lib/dates";

/** Respostas curtas nos idiomas em que os formulários costumam estar. */

export type FormLang = "pt" | "en" | "es" | "it" | "fr" | "de";
export const FORM_LANGS: readonly FormLang[] = ["pt", "en", "es", "it", "fr", "de"];

/** Idioma de resposta: o do formulário, se for um dos suportados; senão, inglês. */
export function formLang(code: string | null | undefined): FormLang {
  const base = code ? baseLang(code) : "en";
  return (FORM_LANGS as readonly string[]).includes(base) ? (base as FormLang) : "en";
}

/** Locale para nomes de países e idiomas. */
export const nameLocaleOf = (lang: FormLang) => (lang === "pt" ? "pt-BR" : lang);

interface Phrases {
  yes: string;
  no: string;
  immediately: string;
  native: string;
  years: (n: number) => string;
  months: (n: number) => string;
  careersPage: string;
  per: Record<"HOUR" | "MONTH" | "YEAR", string>;
  from: string;
  upTo: string;
}

export const PHRASES: Record<FormLang, Phrases> = {
  pt: {
    yes: "Sim",
    no: "Não",
    immediately: "Imediata",
    native: "Nativo",
    years: (n) => `${n} ${n === 1 ? "ano" : "anos"}`,
    months: (n) => `${n} ${n === 1 ? "mês" : "meses"}`,
    careersPage: "Página de carreiras da empresa",
    per: { HOUR: "por hora", MONTH: "por mês", YEAR: "por ano" },
    from: "A partir de",
    upTo: "Até",
  },
  en: {
    yes: "Yes",
    no: "No",
    immediately: "Immediately",
    native: "Native",
    years: (n) => `${n} ${n === 1 ? "year" : "years"}`,
    months: (n) => `${n} ${n === 1 ? "month" : "months"}`,
    careersPage: "Company careers page",
    per: { HOUR: "per hour", MONTH: "per month", YEAR: "per year" },
    from: "From",
    upTo: "Up to",
  },
  es: {
    yes: "Sí",
    no: "No",
    immediately: "Inmediata",
    native: "Nativo",
    years: (n) => `${n} ${n === 1 ? "año" : "años"}`,
    months: (n) => `${n} ${n === 1 ? "mes" : "meses"}`,
    careersPage: "Página de empleo de la empresa",
    per: { HOUR: "por hora", MONTH: "al mes", YEAR: "al año" },
    from: "Desde",
    upTo: "Hasta",
  },
  it: {
    yes: "Sì",
    no: "No",
    immediately: "Immediata",
    native: "Madrelingua",
    years: (n) => `${n} ${n === 1 ? "anno" : "anni"}`,
    months: (n) => `${n} ${n === 1 ? "mese" : "mesi"}`,
    careersPage: "Pagina carriere dell'azienda",
    per: { HOUR: "all'ora", MONTH: "al mese", YEAR: "all'anno" },
    from: "Da",
    upTo: "Fino a",
  },
  fr: {
    yes: "Oui",
    no: "Non",
    immediately: "Immédiate",
    native: "Langue maternelle",
    years: (n) => `${n} ${n === 1 ? "an" : "ans"}`,
    months: (n) => `${n} mois`,
    careersPage: "Page carrières de l'entreprise",
    per: { HOUR: "par heure", MONTH: "par mois", YEAR: "par an" },
    from: "À partir de",
    upTo: "Jusqu'à",
  },
  de: {
    yes: "Ja",
    no: "Nein",
    immediately: "Sofort",
    native: "Muttersprache",
    years: (n) => `${n} ${n === 1 ? "Jahr" : "Jahre"}`,
    months: (n) => `${n} ${n === 1 ? "Monat" : "Monate"}`,
    careersPage: "Karriereseite des Unternehmens",
    per: { HOUR: "pro Stunde", MONTH: "pro Monat", YEAR: "pro Jahr" },
    from: "Ab",
    upTo: "Bis",
  },
};

const NUMBER_LOCALE: Record<FormLang, string> = { pt: "pt-BR", en: "en-US", es: "es-ES", it: "it-IT", fr: "fr-FR", de: "de-DE" };

/** Data por extenso numérico no formato do idioma (campos de texto). Em inglês, ISO evita a troca de dia e mês. */
export function dateText(date: Date, lang: FormLang): string {
  if (lang === "en") return toDateInput(date);
  return new Intl.DateTimeFormat(NUMBER_LOCALE[lang], { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(date);
}

/** "BRL 5.000 – 7.000 por mês". */
export function salaryText(s: { min: number | null; max: number | null; currency: string; period: "HOUR" | "MONTH" | "YEAR" }, lang: FormLang): string {
  const n = (v: number) => v.toLocaleString(NUMBER_LOCALE[lang], { maximumFractionDigits: 0 });
  const p = PHRASES[lang];
  const range =
    s.min !== null && s.max !== null && s.min !== s.max
      ? `${s.currency} ${n(s.min)} – ${n(s.max)}`
      : s.min !== null && s.max === null
        ? `${p.from} ${s.currency} ${n(s.min)}`
        : s.min === null && s.max !== null
          ? `${p.upTo} ${s.currency} ${n(s.max)}`
          : `${s.currency} ${n((s.min ?? s.max)!)}`;
  return `${range} ${p.per[s.period]}`;
}

/** Tempo de experiência em texto curto: "2 anos", "8 meses". */
export function durationText(months: number, lang: FormLang): string {
  const p = PHRASES[lang];
  return months >= 12 ? p.years(Math.floor(months / 12)) : p.months(months);
}
