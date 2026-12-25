/**
 * Proteção extra antes de qualquer envio: os textos livres do perfil (descrições, destaques,
 * instruções) passam por esta limpeza, que troca dados de identificação por marcadores. O resumo
 * enviado já não inclui os campos pessoais; isto cobre o que a pessoa tiver escrito dentro dos
 * textos. Na volta, os marcadores nunca chegam ao documento: o nome é posto pelo código.
 */

import { findBrazilState } from "@/lib/brazil";
import { calculateAge } from "@/lib/dates";

export interface PersonIdentifiers {
  fullName?: string | null;
  preferredName?: string | null;
  guardianName?: string | null;
  contactEmail?: string | null;
  phone?: string | null;
  address?: string | null;
  guardianContact?: string | null;
  birthDate?: Date | null;
  urls?: (string | null | undefined)[];
}

export const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Telefones com 10 a 13 dígitos e separadores comuns (não pega anos, porcentagens nem períodos).
export const PHONE = /(?<![\d/])(?:\+?\d{1,3}[\s.-]?)?\(?\d{2}\)?[\s.-]?\d{4,5}[\s.-]?\d{4}(?![\d/])/g;
export const CPF = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g;
const PROFILE_URL = /\b(?:https?:\/\/)?(?:www\.)?(?:linkedin\.com\/in|github\.com|gitlab\.com|behance\.net|instagram\.com|facebook\.com|x\.com|twitter\.com)\/[^\s)]+/gi;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordPattern(value: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(value.trim()).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "giu");
}

function datePatterns(d: Date): RegExp[] {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(d.getUTCFullYear());
  return [new RegExp(`(?<!\\d)${dd}[/.-]${mm}[/.-]${yyyy}(?!\\d)`, "g"), new RegExp(`(?<!\\d)${yyyy}-${mm}-${dd}(?!\\d)`, "g")];
}

/** "16 anos", "16 years old", "idade: 16". No texto de um adulto, "30 anos de mercado" e "há 30 anos" são tempo de trabalho, e ficam. */
function agePatterns(age: number): RegExp[] {
  const [since, during] = age < 18 ? ["", ""] : ["(?<!(?:há|ha|por|durante|últimos|mais de)\\s+)", "(?!\\s+(?:ou\\s+mais|d[eioa]s?|n[oa]s?|e[mn]|in)(?![\\p{L}]))"];
  return [
    new RegExp(`(?<![\\d.,])${since}${age}\\s*(?:anos|años|anni|ans|jahre)(?:\\s+(?:de\\s+(?:idade|edad)|di\\s+età|alt))?(?![\\p{L}])${during}`, "giu"),
    new RegExp(`(?<![\\d.,])${age}(?:[\\s-]*(?:years?|yrs?)[\\s-]*old|\\s*y/?o)(?![\\p{L}])`, "giu"),
    new RegExp(`(?<![\\p{L}])(?:idade|age)\\s*(?:de|:|=)?\\s*${age}(?![\\d%])`, "giu"),
  ];
}

export type Redactor = (text: string) => string;

export function makeRedactor(id: PersonIdentifiers): Redactor {
  const replacements: [RegExp, string][] = [];
  const names = [id.fullName, id.preferredName, id.guardianName].filter((n): n is string => Boolean(n && n.trim().length >= 3));
  // Nomes mais longos primeiro ("Ana Beatriz Souza" antes de "Ana Beatriz").
  for (const n of [...new Set(names)].sort((a, b) => b.length - a.length)) replacements.push([wordPattern(n), "[nome]"]);
  if (id.address && id.address.trim().length >= 6) replacements.push([wordPattern(id.address), "[endereço]"]);
  for (const contact of [id.guardianContact]) if (contact && contact.trim().length >= 6) replacements.push([wordPattern(contact), "[contato]"]);
  for (const url of id.urls ?? []) {
    if (!url) continue;
    const bare = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
    if (bare.length >= 6) replacements.push([new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${escapeRegExp(bare)}\\/?`, "gi"), "[link]"]);
  }
  if (id.birthDate) {
    for (const re of datePatterns(id.birthDate)) replacements.push([re, "[data]"]);
    for (const re of agePatterns(calculateAge(id.birthDate))) replacements.push([re, "[idade]"]);
  }
  const phoneDigits = id.phone?.replace(/\D/g, "") ?? "";

  return (text: string) => {
    if (!text) return text;
    let out = text;
    for (const [re, mark] of replacements) out = out.replace(re, mark);
    out = out.replace(EMAIL, "[e-mail]").replace(CPF, "[documento]").replace(PROFILE_URL, "[link]");
    out = out.replace(PHONE, (m) => {
      const digits = m.replace(/\D/g, "");
      return digits.length >= 10 || (phoneDigits && digits === phoneDigits) ? "[telefone]" : m;
    });
    return out;
  };
}

/** Cidade e estado da pessoa, que a IA também nunca recebe, quando estão no nome, no objetivo ou nas palavras de uma operação. */
export function hideHome(text: string, home: { city?: string | null; state?: string | null } | null): string {
  const state = findBrazilState(home?.state);
  let out = text;
  for (const name of [home?.city, state?.name ?? home?.state]) if (name && name.trim().length >= 3) out = out.replace(wordPattern(name), "[lugar]");
  // A sigla só depois de vírgula, barra, traço ou parêntese: solta, "GO" e "PR" querem dizer outras coisas.
  return state ? out.replace(new RegExp(`(?<=[,/(–-]\\s*)${state.code}(?![\\p{L}\\p{N}])`, "gu"), "[lugar]") : out;
}

/** Tira da resposta qualquer marcador que tenha escapado (e põe o nome onde a carta pedir). */
export function restoreMarkers(text: string, name: string | null): string {
  let out = text.replace(/\[nome\]/gi, name ?? "").replace(/(?:\s+(?:de|com|aos))?\s*\[idade\]/gi, "");
  out = out.replace(/\[(?:e-mail|telefone|endereço|documento|link|data|contato|lugar)\]/gi, "");
  return out.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}
