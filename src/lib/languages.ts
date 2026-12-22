/** Idiomas (ISO 639-1) e locales de documentos. */
import { LANGUAGE_NAMES } from "./locale-names";
import { nameLocale } from "./countries";

export const LANGUAGE_CODES: readonly string[] = [
  "pt", "en", "es", "it", "fr", "de", "nl", "sv", "da", "no", "fi", "pl", "cs", "ro", "hu", "el",
  "ru", "uk", "tr", "ar", "he", "hi", "zh", "ja", "ko", "ca", "gl", "eu", "ga", "et", "lv", "lt",
  "sk", "sl", "hr", "bg", "sr", "is", "mt", "lb", "libras",
];

/** Idiomas suportados para geração de currículos (cabeçalhos traduzidos). */
export const RESUME_LOCALES = [
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "en", label: "Inglês" },
  { value: "es", label: "Espanhol" },
  { value: "it", label: "Italiano" },
  { value: "fr", label: "Francês" },
  { value: "de", label: "Alemão" },
] as const;

export type ResumeLocale = (typeof RESUME_LOCALES)[number]["value"];

export const RESUME_LOCALE_VALUES = RESUME_LOCALES.map((l) => l.value) as [ResumeLocale, ...ResumeLocale[]];

/** Idioma dos documentos de uma vaga: o do anúncio, quando o Farol gera documentos nele. */
export function documentLocale(adLanguage: string | null | undefined): ResumeLocale {
  return RESUME_LOCALE_VALUES.find((l) => l === adLanguage) ?? "pt-BR";
}

/** Idiomas para os quais um item do perfil pode ter tradução (o idioma-base é o do perfil). */
export const TRANSLATION_LANGS = ["en", "es", "it", "fr", "de", "pt-BR"] as const;
export type TranslationLang = (typeof TRANSLATION_LANGS)[number];

const NAME_MAPS = new Map<string, Map<string, string>>(
  Object.entries(LANGUAGE_NAMES).map(([locale, rows]) => [locale, new Map(rows)]),
);
const cache = new Map<string, Intl.DisplayNames>();

/**
 * Nome do idioma, a partir de tabelas estáticas (mesmo texto no servidor e no navegador).
 * Intl.DisplayNames é só o fallback para códigos ou idiomas fora da tabela.
 */
export function languageName(code: string, locale = "pt-BR"): string {
  const known = nameLocale(locale);
  const fromTable = known ? NAME_MAPS.get(known)?.get(code) : undefined;
  if (fromTable) return fromTable;
  if (code === "libras") return "Libras";
  let dn = cache.get(locale);
  try {
    if (!dn) {
      dn = new Intl.DisplayNames([locale], { type: "language", fallback: "code" });
      cache.set(locale, dn);
    }
    const name = dn.of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
  } catch {
    return code;
  }
}

export function languageOptions(locale = "pt-BR") {
  const rows = LANGUAGE_NAMES[nameLocale(locale) ?? "pt-BR"];
  return rows.filter(([c]) => LANGUAGE_CODES.includes(c)).map(([value, label]) => ({ value, label }));
}

/** pt-BR → pt, en → en */
export function baseLang(locale: string): string {
  return locale.slice(0, 2).toLowerCase();
}
