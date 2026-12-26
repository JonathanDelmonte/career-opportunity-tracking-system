/**
 * Proteção extra antes de qualquer envio: os textos livres do perfil (descrições, destaques,
 * instruções) passam por esta limpeza, que troca dados de identificação por marcadores. O resumo
 * enviado já não inclui os campos pessoais; isto cobre o que a pessoa tiver escrito dentro dos
 * textos. Na volta, os marcadores nunca chegam ao documento: o nome é posto pelo código.
 */

import { findBrazilState } from "@/lib/brazil";
import { calculateAge } from "@/lib/dates";
import { normalizeText } from "@/lib/utils";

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

/** Nomes que também são palavras comuns em português, inglês ou espanhol. */
const WORD_NAMES = new Set(
  (
    "alma amada amado amparo angel angelica april art august aurora bela bento bill branca candida candido celeste chance chase clara clemente consuelo cruz dawn diva domingos " +
    "drew esperanca estrela faith flor franca franco frank gloria graca grace grant guy hope iris jade joy june justa justo leal linda lua luz magno major marco marcos margarida " +
    "mark max may mel miles modesto natal norm page pat paz perola pilar pura real reis remedios rich rico rosa rose ruby salvador santa santo santos serena severo socorro sol star " +
    "sue summer valente violeta vital vitoria will"
  ).split(" "),
);

/** Um nome no texto, escrito de qualquer jeito. Os que também são palavras só contam com maiúscula: "comunicação clara" fica. */
function namePattern(name: string): RegExp {
  const word = name.trim();
  if (!WORD_NAMES.has(normalizeText(word))) return wordPattern(word);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${word[0]!.toUpperCase()}${word.slice(1).toLowerCase()}|${word.toUpperCase()})(?![\\p{L}\\p{N}])`, "gu");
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

/** Nomes, endereço, contato do responsável e links da própria pessoa. */
function ownReplacements(id: PersonIdentifiers): [RegExp, string][] {
  const replacements: [RegExp, string][] = [];
  // "Ana Beatriz Souza" costuma aparecer nos sites como "Ana Souza".
  const firstAndLast = (name: string | null | undefined) => name?.trim().replace(/^(\S+)\s.*\s(\S+)$/, "$1 $2");
  const names = [id.fullName, firstAndLast(id.fullName), id.preferredName, id.guardianName, firstAndLast(id.guardianName)].filter((n): n is string => Boolean(n && n.trim().length >= 3));
  // Nomes mais longos primeiro ("Ana Beatriz Souza" antes de "Ana Beatriz").
  for (const n of [...new Set(names)].sort((a, b) => b.length - a.length)) replacements.push([namePattern(n), "[nome]"]);
  if (id.address && id.address.trim().length >= 6) replacements.push([wordPattern(id.address), "[endereço]"]);
  for (const contact of [id.guardianContact]) if (contact && contact.trim().length >= 6) replacements.push([wordPattern(contact), "[contato]"]);
  for (const url of id.urls ?? []) {
    if (!url) continue;
    const bare = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
    if (bare.length >= 6) replacements.push([new RegExp(`(?:https?:\\/\\/)?(?:www\\.)?${escapeRegExp(bare)}\\/?`, "gi"), "[link]"]);
  }
  return replacements;
}

/**
 * Tira só o que é da própria pessoa. É o que vale para o texto de uma vaga copiado de um site onde ela está conectada:
 * o e-mail da empresa e a idade mínima fazem parte do anúncio, e ficam.
 */
export function hideOwnData(text: string, id: PersonIdentifiers, emails: (string | null | undefined)[] = []): string {
  let out = text;
  for (const [re, mark] of ownReplacements(id)) out = out.replace(re, mark);
  const own = new Set([id.contactEmail, ...emails].flatMap((e) => (e ? [e.trim().toLowerCase()] : [])));
  // Os 8 últimos dígitos: o número pode vir com ou sem o país e o DDD.
  const phone = id.phone?.replace(/\D/g, "").slice(-8);
  out = out.replace(EMAIL, (m) => (own.has(m.toLowerCase()) ? "[e-mail]" : m));
  return phone ? out.replace(PHONE, (m) => (m.replace(/\D/g, "").endsWith(phone) ? "[telefone]" : m)) : out;
}

export function makeRedactor(id: PersonIdentifiers): Redactor {
  const replacements = ownReplacements(id);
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
