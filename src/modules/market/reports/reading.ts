import { z } from "zod";
import { COUNTRY_CODES, countryName } from "@/lib/countries";
import { LANGUAGE_CODES, languageName } from "@/lib/languages";
import { DICTIONARY, mentions, splitSentences } from "@/modules/ai/lexicon";
import { containsPhrase, normalizeText, oneLine } from "@/modules/sources/text";
import { MARKET_COUNTRIES } from "../countries";
import { formatMoney } from "../format";
import { EU } from "../types";
import type { ReportData } from "./model";

/**
 * Leitura do relatório por IA. A IA recebe só os quadros que não falam do perfil, e o código confere cada
 * frase: número que não está no relatório (ou com outra unidade, moeda ou período), número de outro país,
 * sinal trocado, conta feita por ela e país, idioma ou tecnologia de fora tiram o trecho do texto. O que sai
 * fica registrado com o motivo.
 */

export const POINTS_MAX = 5;
export const CAUTIONS_MAX = 3;

export const ReadingOutput = z.object({
  summary: z.string().describe("Resumo do relatório em até 4 frases."),
  points: z
    .array(
      z.object({
        title: z.string().describe("O achado em até 8 palavras, sem número."),
        text: z.string().describe("De 1 a 3 frases que mostram o achado com os números do relatório. Toda frase com número cita o país dele."),
      }),
    )
    .describe(`De 3 a ${POINTS_MAX} achados que juntam dados de linhas ou quadros diferentes.`),
  cautions: z.array(z.string()).describe(`Até ${CAUTIONS_MAX} cuidados com os dados deste relatório, uma frase cada.`),
});
export type RawReading = z.infer<typeof ReadingOutput>;

export interface Reading {
  summary: string;
  points: { title: string; text: string }[];
  cautions: string[];
  /** Trechos que a conferência tirou. */
  removed: { text: string; reason: string }[];
  model: string;
}

// ───────────────────────────── Países e quantias ─────────────────────────────

/** Sem acento, mas com as maiúsculas: "irá" não é o Irã. */
const unaccented = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const PLACES: ReadonlyMap<string, string> = new Map([
  ...COUNTRY_CODES.map((code) => [unaccented(countryName(code)), code] as const),
  ...([["Uniao Europeia", EU], ["UE", EU], ["EUA", "US"], ["Inglaterra", "GB"], ["Gra-Bretanha", "GB"], ["Holanda", "NL"]] as const),
  ...(["o", "a", "os", "as"].flatMap((end) => [[`american${end}`, "US"], [`britanic${end}`, "GB"], [`brasileir${end}`, "BR"]] as const)),
  ["canadense", "CA"],
  ["canadenses", "CA"],
]);
/** O nome mais longo primeiro: "Sudão do Sul" não é o Sudão. */
const PLACE = new RegExp(`(?<![\\p{L}\\d])(?:${[...PLACES.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.()]/g, "\\$&")).join("|")})(?![\\p{L}\\d])`, "gu");

/** Países citados em um texto em português, na ordem em que aparecem. */
const mentionsOf = (text: string): string[] => [...unaccented(text).matchAll(PLACE)].map((m) => PLACES.get(m[0])!);
export const placesIn = (text: string): Set<string> => new Set(mentionsOf(text));

const SCALE: Record<string, number> = { mil: 1e3, milhão: 1e6, milhões: 1e6, bilhão: 1e9, bilhões: 1e9 };
/** As moedas como o relatório as escreve: "US$", "£", "CHF". */
const CURRENCIES = [...new Set(MARKET_COUNTRIES.map((c) => formatMoney(1, c.currency).replace(/[\s\d]+$/u, "")))].sort((a, b) => b.length - a.length);
const AMOUNT = new RegExp(
  `(?<![\\p{L}\\d.,])(?:(${CURRENCIES.map((c) => c.replace(/[$.]/g, "\\$&")).join("|")})\\s?)?([+−-])?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:,\\d+)?)` +
    "(?:\\s?(%|por cento)|\\s(mil|milhão|milhões|bilhão|bilhões)(?!\\p{L}))?(?:\\s(?:por|ao)\\s(ano|mês|hora)(?!\\p{L}))?",
  "gu",
);

export interface Amount {
  /** Por extenso: "5,4 milhões" e "5.400.000" são a mesma quantia. */
  value: number;
  sign: "+" | "-" | null;
  percent: boolean;
  /** Só quando está escrita antes do número. */
  currency: string | null;
  /** "ano", "mês" ou "hora", quando vem logo depois. */
  per: string | null;
  text: string;
}

export function amountsIn(text: string): Amount[] {
  return [...text.matchAll(AMOUNT)].map((m) => ({
    value: Math.round(Number(m[3]!.replace(/\./g, "").replace(",", ".")) * (SCALE[m[5] ?? ""] ?? 1) * 100) / 100,
    sign: m[2] ? (m[2] === "+" ? "+" : "-") : null,
    percent: Boolean(m[4]),
    currency: m[1] ?? null,
    per: m[6] ?? null,
    text: m[0].trim(),
  }));
}

/** O número escrito é este do relatório: mesmo valor e, quando aparecem, a mesma unidade, moeda e período. */
const isSame = (written: Amount, known: Amount) =>
  written.value === known.value && (!written.percent || known.percent) && (!written.currency || written.currency === known.currency) && (!written.per || !known.per || written.per === known.per);

// ───────────────────────────── Conferência ─────────────────────────────

interface Entry {
  /** Países de quem é o número. Vazio: vale para o quadro todo. */
  places: Set<string>;
  amounts: Amount[];
}

export interface Reference {
  text: string;
  places: Set<string>;
  entries: Entry[];
}

/** O que a leitura pode citar. */
export function reportReference(title: string, data: ReportData): Reference {
  const entries: Entry[] = [];
  const texts = [title];
  for (const block of data.blocks.filter((b) => !b.personal)) {
    const { columns, sections } = block.table;
    texts.push(block.title, block.description ?? "");
    const rows = sections.flatMap((s) => s.rows);
    // Quantos países ou itens há no quadro também dá para dizer.
    entries.push({ places: new Set(), amounts: amountsIn(`${columns.length} e ${rows.length}`) });
    for (const c of columns) entries.push({ places: new Set(), amounts: amountsIn(c.name) });
    for (const row of rows) {
      const head = `${row.label} ${row.about ?? ""}`;
      texts.push(head);
      row.cells.forEach((cell, i) => {
        if (!cell) return;
        const body = [cell.text, cell.detail, cell.link?.label].filter(Boolean).join(" ");
        const own = [columns[i]!.code, row.code].filter((c): c is string => Boolean(c));
        entries.push({ places: new Set([...own, ...placesIn(row.label), ...placesIn(body)]), amounts: amountsIn(`${head} ${body}`) });
        texts.push(columns[i]!.name, body);
      });
    }
  }
  const text = texts.join("\n");
  return { text, places: new Set([...placesIn(text), ...entries.flatMap((e) => [...e.places])]), entries };
}

const wordsOf = (...stems: string[]) => new RegExp(`(?<![\\p{L}])(?:${stems.join("|")})`, "iu");
const FALL = wordsOf("cai", "caem", "caiu", "caíram", "queda", "recu", "diminu", "encolh", "redu", "retra", "perd", "negativ", "menos", "baix");
const RISE = wordsOf("cresc", "aument", "sub", "alta", "avanç", "expan", "ganh", "mais", "positiv", "acelera");
/** Contas que a IA não pode fazer: ninguém conferiu o resultado. */
const DERIVED = wordsOf("o dobro", "o triplo", "o quádruplo", "metade d", "a metade", "um terço", "dois terços", "um quarto d", "vezes (?:mais|maior|menos|menor)");

/** "Compra R$ 16.324 por mês no Brasil": o Brasil é a medida da compra, e o número é do país já citado. */
const BUYS = wordsOf("compr", "equival", "o mesmo que");

const LANGUAGES = LANGUAGE_CODES.map((code) => normalizeText(languageName(code)));

const isYear = (a: Amount) => !a.sign && Number.isInteger(a.value) && a.value >= 1990 && a.value < 2100 && /^\d{4}$/.test(a.text);

/** Dois números com os países trocados: "o Canadá paga [o do Reino Unido] e o Reino Unido, [o do Canadá]". */
function swapped(places: string[], amounts: Amount[], ref: Reference): Amount | null {
  if (places.length < 2 || places.length !== amounts.length) return null;
  const owns = (i: number, j: number) => ref.entries.some((e) => e.places.has(places[i]!) && e.amounts.some((a) => isSame(amounts[j]!, a)));
  for (let i = 0; i < places.length; i += 1) for (let j = i + 1; j < places.length; j += 1) if (!owns(i, i) && !owns(j, j) && owns(i, j) && owns(j, i)) return amounts[i]!;
  return null;
}

/** Motivo para a frase sair, ou null. `about`: países de quem os números da frase podem ser. */
function sentenceProblem(sentence: string, ref: Reference, about: ReadonlySet<string>): string | null {
  const mentioned = mentionsOf(sentence);
  const stranger = mentioned.find((c) => !ref.places.has(c));
  if (stranger) return `cita ${stranger === EU ? "a União Europeia" : countryName(stranger)}, que não está no relatório`;
  if (DERIVED.test(sentence)) return "traz uma conta que não está no relatório";

  const amounts = amountsIn(sentence);
  const pool = about.size ? ref.entries.filter((e) => !e.places.size || [...e.places].some((p) => about.has(p))) : ref.entries;
  for (const amount of amounts) {
    const matches = pool.flatMap((e) => e.amounts.filter((a) => isSame(amount, a)));
    if (!matches.length) return ref.entries.some((e) => e.amounts.some((a) => isSame(amount, a))) ? `o número ${amount.text} é de outro país` : `o número ${amount.text} não está no relatório`;
    const falls = FALL.test(sentence) || amount.sign === "-";
    const rises = RISE.test(sentence) || amount.sign === "+";
    if ((matches.every((a) => a.sign === "-") && !falls) || (matches.every((a) => a.sign === "+") && falls && !rises)) return `troca o sinal de ${amount.text}`;
  }
  const swap = swapped(mentioned, amounts.filter((a) => !isYear(a)), ref);
  if (swap) return `o número ${swap.text} é de outro país`;

  const plain = normalizeText(sentence);
  const known = normalizeText(ref.text);
  if (LANGUAGES.some((l) => containsPhrase(plain, l) && !containsPhrase(known, l))) return "cita um idioma que não está no relatório";
  const tool = DICTIONARY.find((t) => mentions(sentence, t, true) && !mentions(ref.text, t));
  return tool ? `cita ${tool.canonical}, que não está no relatório` : null;
}

/** Cada frase com o seu problema. Frase sem país fala dos países do título ou da frase anterior. */
export function checkSentences(text: string, ref: Reference, title = ""): { sentence: string; problem: string | null }[] {
  let about: ReadonlySet<string> = placesIn(title);
  return splitSentences(text).map((sentence) => {
    const cited = placesIn(sentence);
    if (cited.size) about = BUYS.test(sentence) && cited.has("BR") ? new Set([...about, ...cited]) : cited;
    return { sentence, problem: sentenceProblem(sentence, ref, about) };
  });
}

const tidy = (s: string, max: number) => oneLine(s.replace(/[*_#`]+/g, ""), max) ?? "";

/** Null quando nada do resumo passou na conferência. */
export function checkReading(raw: RawReading, ref: Reference): Omit<Reading, "model"> | null {
  const removed: Reading["removed"] = [];
  const keep = (text: string, problem: string | null | undefined) => {
    if (problem) removed.push({ text, reason: problem });
    return !problem;
  };
  const firstProblem = (text: string, title?: string) => checkSentences(text, ref, title).find((s) => s.problem)?.problem;

  const summary = checkSentences(tidy(raw.summary, 900), ref)
    .filter((s) => keep(s.sentence, s.problem))
    .map((s) => s.sentence)
    .join(" ");
  if (!summary) return null;
  const points = raw.points
    .map((p) => ({ title: tidy(p.title, 120).replace(/[.:]$/, ""), text: tidy(p.text, 700) }))
    .filter((p) => p.title && p.text && keep(`${p.title}: ${p.text}`, firstProblem(p.title) ?? firstProblem(p.text, p.title)))
    .slice(0, POINTS_MAX);
  const cautions = raw.cautions
    .map((c) => tidy(c, 300))
    .filter((c) => c && keep(c, firstProblem(c)))
    .slice(0, CAUTIONS_MAX);
  return { summary, points, cautions, removed };
}
