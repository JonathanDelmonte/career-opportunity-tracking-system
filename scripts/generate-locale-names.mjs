// Gera tabelas estáticas de nomes de países, idiomas e meses (pt-BR, en, es, it, fr, de).
// Motivo: Intl.DisplayNames / DateTimeFormat dependem da versão do ICU de cada ambiente
// (Node × navegador). Textos diferentes entre servidor e cliente quebram a hidratação do React
// e tornam currículos não determinísticos. As tabelas são geradas uma vez e versionadas.
// Uso: node scripts/generate-locale-names.mjs > src/lib/locale-names.ts
import { readFileSync } from "node:fs";

const countriesSrc = readFileSync(new URL("../src/lib/countries.ts", import.meta.url), "utf8");
const isoBlock = countriesSrc.match(/const ISO_CODES =([\s\S]*?);/)[1];
const codes = [...isoBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]).join(" ").trim().split(/\s+/);

const languagesSrc = readFileSync(new URL("../src/lib/languages.ts", import.meta.url), "utf8");
const langBlock = languagesSrc.match(/LANGUAGE_CODES: readonly string\[\] = \[([\s\S]*?)\];/)[1];
const langs = [...langBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((c) => c !== "libras");

const LOCALES = ["pt-BR", "en", "es", "it", "fr", "de"];
const OVERRIDES = {
  "pt-BR": { HK: "Hong Kong", MO: "Macau" },
  en: { HK: "Hong Kong", MO: "Macao" },
  es: { HK: "Hong Kong", MO: "Macao" },
  it: { HK: "Hong Kong", MO: "Macao" },
  fr: { HK: "Hong Kong", MO: "Macao" },
  de: { HK: "Hongkong", MO: "Macau" },
};
const LIBRAS = {
  "pt-BR": "Libras",
  en: "Brazilian Sign Language (Libras)",
  es: "Lengua de señas brasileña (Libras)",
  it: "Lingua dei segni brasiliana (Libras)",
  fr: "Langue des signes brésilienne (Libras)",
  de: "Brasilianische Gebärdensprache (Libras)",
};
const cap = (s, l) => s.charAt(0).toLocaleUpperCase(l) + s.slice(1);
const q = (s) => JSON.stringify(s);

const countries = {};
const languages = {};
const months = {};
for (const l of LOCALES) {
  const region = new Intl.DisplayNames([l], { type: "region" });
  const language = new Intl.DisplayNames([l], { type: "language" });
  const collator = new Intl.Collator(l);
  countries[l] = codes.map((c) => [c, OVERRIDES[l][c] ?? region.of(c)]).sort((a, b) => collator.compare(a[1], b[1]));
  languages[l] = [...langs, "pt-BR"].map((c) => [c, cap(language.of(c), l)]);
  languages[l].push(["libras", LIBRAS[l]]);
  languages[l].sort((a, b) => collator.compare(a[1], b[1]));
  const fmt = new Intl.DateTimeFormat(l, { month: "short", year: "numeric", timeZone: "UTC" });
  months[l.slice(0, 2)] = Array.from({ length: 12 }, (_, m) =>
    fmt.format(new Date(Date.UTC(2024, m, 15))).replace("2024", "").replace(/ de $/, "").trim(),
  );
}

let out = "// Arquivo gerado por scripts/generate-locale-names.mjs — não edite manualmente.\n";
out += "// Nomes estáticos garantem o mesmo texto no servidor e no navegador (hidratação estável)\n";
out += "// e currículos idênticos em qualquer ambiente.\n\n";
out += "export type NameLocale = " + LOCALES.map(q).join(" | ") + ";\n\n";
out += "/** Países por idioma, já ordenados alfabeticamente nesse idioma. */\n";
out += "export const COUNTRY_NAMES: Record<NameLocale, readonly (readonly [string, string])[]> = {\n";
for (const l of LOCALES) {
  out += `  ${q(l)}: [\n`;
  for (const [c, n] of countries[l]) out += `    [${q(c)}, ${q(n)}],\n`;
  out += "  ],\n";
}
out += "};\n\n/** Idiomas por idioma, já ordenados alfabeticamente nesse idioma. */\n";
out += "export const LANGUAGE_NAMES: Record<NameLocale, readonly (readonly [string, string])[]> = {\n";
for (const l of LOCALES) {
  out += `  ${q(l)}: [\n`;
  for (const [c, n] of languages[l]) out += `    [${q(c)}, ${q(n)}],\n`;
  out += "  ],\n";
}
out += "};\n\n/** Meses abreviados (formato \"mês ano\"). */\n";
out += "export const MONTHS_SHORT: Record<string, readonly string[]> = {\n";
for (const [k, v] of Object.entries(months)) out += `  ${q(k)}: [${v.map(q).join(", ")}],\n`;
out += "};\n";
process.stdout.write(out);
