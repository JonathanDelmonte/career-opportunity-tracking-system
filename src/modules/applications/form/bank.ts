import { normalizeText } from "@/modules/sources/text";
import { formLang, type FormLang } from "./phrases";
import { questionKey } from "./rules";
import type { FieldAnswer, FormField } from "./types";
import { textToValues } from "./values";

/**
 * Reaproveitamento do banco de respostas: a pergunta que a pessoa já respondeu uma vez volta pronta.
 * Pergunta igual e resposta revisada entram direto; pergunta parecida, rascunho não revisado ou texto
 * longo (que costuma falar de uma empresa específica) pedem conferência.
 */

export interface BankEntry {
  id: string;
  question: string;
  answer: string;
  language: string;
  reviewed: boolean;
}

/** Chave da pergunta com o nome da empresa trocado: "Why Acme?" e "Why Globex?" são a mesma pergunta. */
export function bankKey(question: string, company: string | null): string {
  const key = questionKey(question);
  const name = normalizeText(company);
  return name.length >= 3 ? ` ${key} `.replaceAll(` ${name} `, " empresa ").trim() : key;
}

const STOP = new Set(
  "a o as os um uma de da do das dos em no na nos nas para por que qual quais e ou se com sua seu suas seus voce vc nos nossa nosso esta este essa esse aqui the an of to in on for at and or is are was you your our us we this that with do does what which how me my i el la los las un una del y su sus te tu usted en il lo gli le di".split(" "),
);
/** Palavras que invertem ou mudam o sentido: precisam ser iguais nas duas perguntas. */
const CRITICAL = /^(nao|not|no|sem|without|never|nunca|except|exceto|\d+)$/;

const tokensOf = (key: string) => new Set(key.split(" ").filter((t) => t && !STOP.has(t)));

/** Semelhança de 0 a 1 entre duas perguntas já normalizadas. Zero se um "não" ou um número mudar. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  const [ta, tb] = [tokensOf(a), tokensOf(b)];
  if (ta.size < 3 || tb.size < 3) return 0;
  const critical = (s: Set<string>) => [...s].filter((t) => CRITICAL.test(t)).sort().join(" ");
  if (critical(ta) !== critical(tb)) return 0;
  const shared = [...ta].filter((t) => tb.has(t)).length;
  return shared / (ta.size + tb.size - shared);
}

const SIMILAR_MIN = 0.75;

export interface BankMatch {
  entry: BankEntry;
  exact: boolean;
}

/** Melhor resposta do banco para a pergunta: igual antes de parecida, revisada antes de rascunho. */
export function findInBank(question: string, entries: readonly BankEntry[], ctx: { company: string | null; lang: FormLang }): BankMatch | null {
  const key = bankKey(question, ctx.company);
  if (!key) return null;
  let best: { match: BankMatch; score: number } | null = null;
  for (const entry of entries) {
    if (!entry.answer.trim()) continue;
    const sim = similarity(key, bankKey(entry.question, null));
    if (sim < SIMILAR_MIN) continue;
    const score = sim + (entry.reviewed ? 0.2 : 0) + (formLang(entry.language) === ctx.lang ? 0.1 : 0);
    if (!best || score > best.score) best = { match: { entry, exact: sim === 1 }, score };
  }
  return best?.match ?? null;
}

const words = (s: string) => s.trim().split(/\s+/).length;

/** Resposta do banco no formato do campo. Nulo quando não serve (outro idioma, opção que não existe). */
export function answerFromBank(field: FormField, match: BankMatch, lang: FormLang): FieldAnswer | null {
  const { entry, exact } = match;
  const free = !field.options.length && (field.type === "TEXT" || field.type === "LONG_TEXT");
  // Frase em outro idioma não vai para o formulário; número, endereço ou uma palavra, sim.
  if (free && formLang(entry.language) !== lang && words(entry.answer) > 3) return null;
  const values = textToValues(field, entry.answer);
  if (!values) return null;
  const note = !entry.reviewed
    ? "Rascunho do banco de respostas que você ainda não revisou."
    : !exact
      ? `Sua resposta para uma pergunta parecida: “${entry.question.slice(0, 160)}”.`
      : field.type === "LONG_TEXT"
        ? "Do banco de respostas. Confira se serve para esta vaga."
        : null;
  return { status: note ? "REVIEW" : "READY", values, origin: "BANK", note };
}
