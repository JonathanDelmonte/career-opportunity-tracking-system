/**
 * Proteção extra antes de qualquer envio: os textos livres do perfil (descrições, destaques,
 * instruções) passam por esta limpeza, que troca dados de identificação por marcadores. O resumo
 * enviado já não inclui os campos pessoais; isto cobre o que a pessoa tiver escrito dentro dos
 * textos. Na volta, os marcadores nunca chegam ao documento: o nome é posto pelo código.
 */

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
  if (id.birthDate) for (const re of datePatterns(id.birthDate)) replacements.push([re, "[data]"]);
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

/** Tira da resposta qualquer marcador que tenha escapado (e põe o nome onde a carta pedir). */
export function restoreMarkers(text: string, name: string | null): string {
  let out = text.replace(/\[nome\]/gi, name ?? "");
  out = out.replace(/\[(?:e-mail|telefone|endereço|documento|link|data|contato)\]/gi, "");
  return out.replace(/[ \t]{2,}/g, " ").replace(/\s+([,.;:!?])/g, "$1").trim();
}
