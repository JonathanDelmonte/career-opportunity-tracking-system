import { normalizeText, oneLine } from "@/modules/sources/text";

/**
 * Fatos que os anúncios de eventos trazem no meio do texto: gratuidade, preço, idade mínima, público e
 * requisitos. Só vale o que está escrito: sem menção, o campo fica vazio ("não informado").
 */

const NUMBER = "(\\d{1,2})";

/** Normaliza sem perder "+", para "18+" e "+18". */
const plain = (text: string) => ` ${normalizeText(text)} `;

const MIN_AGE_PATTERNS: RegExp[] = [
  // "maiores de 18", "maior de 16 anos", "para maiores de 18 anos", "maggiori di 18", "mayores de 18"
  new RegExp(` (?:maior(?:es)?|mayor(?:es)?|maggiori?|maggiorenni) (?:de|di|que|a) ${NUMBER} `),
  // "a partir de 16 anos", "a partir dos 14 anos", "a partir de los 16 anos", "a partire dai 16 anni", "a partir de 14 ans"
  new RegExp(` (?:a partir|a partire) (?:de|dos|do|da|dai|dagli|de los) (?:la |los )?${NUMBER} (?:anos|ans|anni) `),
  // "idade mínima: 16", "idade mínima de 18 anos", "edad minima 16", "eta minima 18", "age minimum 16", "minimum age 18"
  new RegExp(` (?:idade minima|edad minima|eta minima|age minimum|minimum age|min age|mindestalter)(?: (?:de|di|is|of|para participar|permitida|e|eh|required|para entrar|exigida)){0,3} ${NUMBER} `),
  // "classificação indicativa: 16 anos", "classificação 14 anos", "classificação etária: 18"
  new RegExp(` classificacao (?:indicativa |etaria |livre para )?(?:e |de |para )?(?:maiores de )?${NUMBER} (?:anos )?`),
  // "ages 18 and over", "18 and over", "18 or older", "18 years or older", "18 years and older", "over 18s"
  new RegExp(` ${NUMBER} (?:years? )?(?:of age )?(?:and|or) (?:over|older|above|up) `),
  new RegExp(` (?:over|overs) ${NUMBER}s `),
  new RegExp(` (?:must be|be at least|at least|aged) (?:at least )?${NUMBER} (?:years? old|years of age|or older|and over|or over) `),
  // "des 12 ans", "ab 16 jahren", "ab 18"
  new RegExp(` des ${NUMBER} ans `),
  new RegExp(` ab ${NUMBER} jahren? `),
];

/** Idade mínima escrita no anúncio; null quando não há. */
export function detectMinAge(text: string | null | undefined): number | null {
  if (!text) return null;
  const valid = (n: number) => (n >= 3 && n <= 60 ? n : null);
  // "18+", "+18", "(18 +)": precisa do texto original, porque a normalização junta os sinais.
  const sign = /(?:^|[\s(\[])\+\s?(\d{2})(?=$|[\s)\].,;:!])|(?:^|[\s(\[])(\d{2})\s?\+(?=$|[\s)\].,;:!])/.exec(text);
  if (sign) {
    const n = Number(sign[1] ?? sign[2]);
    // "+50 palestrantes", "40+ speakers": só 12 a 21 fazem sentido como idade num sinal solto.
    const after = plain(text.slice(sign.index + sign[0].length, sign.index + sign[0].length + 24));
    if (n >= 12 && n <= 21 && !/^ (?:speakers?|palestrantes?|sessions?|talks?|palestras?|empresas|companies|paises|countries|horas|hours|expositores|startups|workshops|eventos|events|dias|days|min|minutos|minutes|cidades|cities|experts?|especialistas|marcas|brands|stands|tracks|trilhas) /.test(after)) return n;
  }
  const t = plain(text);
  for (const re of MIN_AGE_PATTERNS) {
    const m = re.exec(t);
    const n = m ? valid(Number(m[1])) : null;
    if (n) return n;
  }
  return null;
}

const FREE =
  / (?:evento |entrada |inscricao |inscricoes |ingresso |ingressos |participacao |acesso |curso |oficina |workshop |totalmente |100 )(?:e |sao |totalmente |100 )*(?:gratuit[oa]s?|gratis|franca|livre e gratuita) | (?:gratuit[oa]s? e aberto|entrada franca|sem custo|sem nenhum custo|de graca|gratis) | (?:entree|participation|inscription|acces|evenement|seance|atelier) (?:libre et |est |totalement |entierement )?gratuite?s? | gratuit (?:sur|pour|et|ouvert|sans|dans|avec) | (?:entrada|inscripcion|acceso|evento|actividad) (?:libre y |es |totalmente )?gratuit[oa] | (?:ingresso|partecipazione|evento|iscrizione) (?:libero e |e |e del tutto )?gratuit[oa] | ingresso libero | (?:eintritt|teilnahme|veranstaltung) (?:ist |frei und )?(?:frei|kostenlos|kostenfrei) | kostenlos(?:e|er|es)? | (?:free (?:entry|admission|event|registration|to attend|ticket|tickets|workshop|webinar|and open)|(?:admission|attendance|registration|entry|entrance|event|participation) is (?:completely |totally )?free|totally free|completely free|no cost to attend|free for (?:everyone|all)) /;
const NOT_FREE = / (?:nao (?:e|sera|ha) gratuit[oa]|not free|gratuit[oa]s? (?:para|pour|per|fur) (?:criancas|membros|associados|assinantes|enfants|moins|les moins|bambini)|free for (?:members|children|kids|under|subscribers|students)|gratuit pour|free (?:drink|drinks|parking|coffee|pizza|food|lunch|t shirt|swag|wifi|trial|gift)) /;

/**
 * O texto afirma que a participação é gratuita? `true` só com a afirmação; ausência de preço é `null`.
 * "Free parking" e "gratuito para membros" não contam.
 */
export function detectFree(text: string | null | undefined): boolean | null {
  if (!text) return null;
  const t = plain(text);
  // Um campo que só diz "Gratuit" ou "Free" também vale.
  if (/^ (?:gratuit[oae]?s?|gratis|free|kostenlos|entree libre|entrada franca|entrada livre) $/.test(t)) return true;
  if (!FREE.test(t)) return null;
  const noExceptions = t.replace(NOT_FREE, " ");
  return FREE.test(noExceptions) ? true : null;
}

const CURRENCY: [RegExp, string][] = [
  [/R\$/i, "BRL"],
  [/US\$/i, "USD"],
  [/€|\bEUR\b|\beuros?\b/i, "EUR"],
  [/£|\bGBP\b/i, "GBP"],
  [/\bCHF\b/i, "CHF"],
  [/\bBRL\b|\breais\b/i, "BRL"],
  [/\bUSD\b|\$/i, "USD"],
];

/** "R$ 1.250,00" → 1250; "1,250.00" → 1250; "12,50" → 12.5. */
export function parseAmount(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  const m = /\d[\d.,\s]*/.exec(value ?? "");
  if (!m) return null;
  let s = m[0].replace(/\s/g, "").replace(/[.,]+$/, "");
  const [dot, comma] = [s.lastIndexOf("."), s.lastIndexOf(",")];
  const decimal = Math.max(dot, comma);
  if (decimal >= 0) {
    const decimals = s.length - decimal - 1;
    const sameSeparator = s.split(s[decimal]!).length - 1;
    // Três casas depois do último separador (ou o separador repetido) são milhar, não centavos.
    if (decimals === 3 || sameSeparator > 1) s = s.replace(/[.,]/g, "");
    else s = `${s.slice(0, decimal).replace(/[.,]/g, "")}.${s.slice(decimal + 1)}`;
  }
  const n = Number(s);
  return Number.isFinite(n) && n < 1_000_000 ? n : null;
}

const PRICE = /(?:R\$|US\$|€|£|\$|\b(?:CHF|EUR|USD|GBP|BRL)\b)\s?\d[\d.,]*|\d[\d.,]*\s?(?:€|£|\b(?:CHF|EUR|USD|GBP|BRL|euros?|reais)\b)/gi;

export interface WrittenPrice {
  min: number;
  currency: string;
  text: string;
}

/** Preços escritos com moeda no texto ("R$ 50", "10 €", "CHF 20"), na ordem em que aparecem. */
export function writtenPrices(text: string | null | undefined): WrittenPrice[] {
  return [...(text ?? "").matchAll(PRICE)].flatMap(([match]) => {
    const min = parseAmount(match);
    const currency = CURRENCY.find(([re]) => re.test(match))?.[1];
    return min === null || !currency ? [] : [{ min, currency, text: match.trim() }];
  });
}

/** Primeiro preço escrito no texto. */
export const detectPrice = (text: string | null | undefined): WrittenPrice | null => writtenPrices(text)[0] ?? null;

/** Trecho que segue um rótulo ("Público-alvo: ..."), até o fim da linha ou do parágrafo curto. */
function labelled(text: string, labels: RegExp): string | null {
  const lines = text.split("\n").map((l) => l.trim());
  for (let i = 0; i < lines.length; i++) {
    const m = labels.exec(lines[i]!);
    if (!m) continue;
    let rest = lines[i]!.slice(m.index + m[0].length).replace(/^[\s:*–—-]+/, "").trim();
    // Rótulo sozinho na linha: o conteúdo vem nas seguintes, inclusive em lista.
    if (rest.length < 3) {
      const items: string[] = [];
      for (let j = i + 1; j < lines.length && items.join("; ").length < 280; j++) {
        const line = lines[j]!;
        if (!line) {
          if (items.length) break;
          continue;
        }
        if (/^[^a-z]{0,3}[A-ZÀ-Ý].{0,50}:$/.test(line)) break;
        items.push(line.replace(/^[•*–—-]\s*/, "").replace(/[;.]$/, ""));
        if (!/^[•*–—-]/.test(line)) break;
      }
      rest = items.join("; ");
    }
    const clean = oneLine(rest, 320);
    if (clean && clean.length >= 3) return clean;
  }
  return null;
}

const AUDIENCE_LABEL =
  /^[^\p{L}]{0,4}(?:p[úu]blico[- ]alvo|para quem(?: é| e)?(?: o evento| este evento)?\??|a quem se destina|quem (?:pode|deve) participar\??|destinado a|voltado (?:para|a)|who (?:should attend|is (?:this|it) for|can attend)\??|target audience|for whom|dirigido a|a qui[ée]n va dirigido|para qui[ée]n|[àa] qui s['’]adresse(?:[- ][^:?]{0,30})?\??|public(?: vis[ée]| concern[ée])?|pour qui\s?\??|a chi [èe] rivolto|destinatari|zielgruppe|f[üu]r wen)\s*(?=[:?–—-]|$)/iu;
const REQUIREMENTS_LABEL =
  /^[^\p{L}]{0,4}(?:pr[ée][- ]?requisitos?|requisitos?(?: (?:de|para) (?:participa[çc][ãa]o|participar|inscri[çc][ãa]o))?|o que (?:levar|voc[êe] precisa)|prerequisites?|pre-requisites?|requirements?|what (?:to bring|you(?:'|’)?ll need|you need)|pr[ée]requis|requisiti|voraussetzungen|a (?:apporter|pr[ée]voir))\s*(?=[:?–—-]|$)/iu;

export const detectAudience = (text: string | null | undefined) => (text ? labelled(text, AUDIENCE_LABEL) : null);
export const detectRequirements = (text: string | null | undefined) => (text ? labelled(text, REQUIREMENTS_LABEL) : null);
