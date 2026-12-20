/**
 * O que está no arquivo mas não é texto: marcadores de lista, ícones, emojis e caracteres invisíveis.
 * No PDF do Word, o "•" é a letra de uma fonte de símbolos; nos modelos com ícones, o telefone também.
 */
import { isContact } from "./contacts";

// ───────────────────────── Caracteres que atrapalham ─────────────────────────

/** Não aparecem na tela, mas quebram as palavras. O nulo ainda impede de salvar no banco. */
const INVISIBLE = /(?!\s)\p{Cc}|[\p{Cf}\ufe00-\ufe0f\ufffc]/gu;

/** O LaTeX desenha o acento solto, antes da letra: "Forma¸c˜ao", "Per´ıodo". */
const LOOSE_ACCENT = /´[aeiouyı]|`[aeiou]|ˆ[aeiouı]|˜[aon]|¨[aeiouı]|¸c/giu;
const COMBINING: Record<string, string> = { "´": "\u0301", "`": "\u0300", "ˆ": "\u0302", "˜": "\u0303", "¨": "\u0308", "¸": "\u0327" };

/** O mesmo texto, sem caracteres invisíveis, letras coladas ("ﬁ") nem acentos soltos. */
export function cleanText(text: string): string {
  return text
    .replace(/\ufe0f?\u20e3/gu, ".") // "1️⃣" é "1."
    .replace(INVISIBLE, "")
    .replace(/[\ufb00-\ufb06]/gu, (c) => c.normalize("NFKC"))
    .replace(/(\p{L}) (?=[¸˜]\p{L})/gu, "$1") // nenhuma palavra começa com "ç" ou "ã"
    .replace(LOOSE_ACCENT, ([accent = "", letter = ""]) => `${letter === "ı" ? "i" : letter}${COMBINING[accent]}`)
    .normalize("NFC");
}

// ───────────────────────── Marcadores ─────────────────────────

const MARKS =
  "•·∙⁃‣▪▫◦●○◉◎■□▢◆◇◈❖▶►▸▹▻➔➘-➯➱-➾→⇒⇨✓✔✗✘✦✧✪✱★☆⭐✅☑☐∗*»›❯🔹🔸🔷🔶🔵🔴⚫⚪🟢🟠🟡⬛⬜◾◽◼◻👉🔘\ufffd" +
  // Os mesmos desenhos nas fontes de símbolos do Word e nas de ícones, que usam códigos próprios.
  "\uf06c\uf06e\uf071\uf075\uf076\uf0a7\uf0a8\uf0b7\uf0d8\uf0fc\uf0fe\uf00c\uf046\uf04b\uf054\uf058\uf061\uf0c8\uf0da\uf105\uf111\uf138";
/** Também aparecem em textos: só marcam a linha com um espaço depois. "Ø", "ü" e "§" são a seta, o visto e o quadrado do Word. */
const SPACED_MARKS = "–—>Øü§-";

const LEADING_MARK = new RegExp(`^\\s*([${MARKS}]|[${SPACED_MARKS}](?=\\s))\\s*`, "u");
const LONE_MARK = new RegExp(`^\\s*[${MARKS}${SPACED_MARKS}]\\s*$`, "u");

/** "• Excel" → ["•", "Excel"]. Sem marcador, o primeiro vem vazio. */
export function splitMark(text: string): [mark: string, rest: string] {
  const m = text.match(LEADING_MARK);
  return m ? [m[1]!, text.slice(m[0].length)] : ["", text];
}

/** Só um marcador, sem texto. */
export const isMark = (text: string): boolean => LONE_MARK.test(text);

// ───────────────────────── Ícones ─────────────────────────

/** Ícones, emojis e notas em bolinhas. Ficam as setas e os símbolos que fazem parte do texto, como "®" e "°". */
const ICON = "(?![©®™℠°№℃\\u2794-\\u27be])[\\p{So}\\p{Co}\\u{1f3fb}-\\u{1f3ff}]";
const HAS_ICON = new RegExp(ICON, "u");
const STARTS_WITH_ICON = new RegExp(`^\\s*${ICON}`, "u");
const ICON_RUN = new RegExp(` *(?:${ICON} *)+`, "gu");

/**
 * Tira os ícones. No meio da linha, eles podem ser o que separa uma coisa da outra: nos contatos, quando
 * cada trecho tem o seu e nas notas ("Excel ●●●○○ Word ●●○○○").
 */
export function dropIcons(text: string, mark = ""): string {
  if (!HAS_ICON.test(text)) return text;
  const isList = STARTS_WITH_ICON.test(text) || isContact(text.replace(/<[^>]*>/g, ""));
  return text
    .replace(ICON_RUN, (run) => (isList || (mark && run.includes(mark)) || [...run.replaceAll(" ", "")].length >= 3 ? " | " : " "))
    .replace(/(?: *\| *){2,}/g, " | ")
    .replace(/ *\t */g, "\t")
    .replace(/^[\s|]+|[\s|]+$/g, "");
}
