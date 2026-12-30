/**
 * Remontagem das linhas de um PDF a partir das posições do texto (PDF.js `getTextContent`).
 *
 * O texto corrido das bibliotecas perde informação que importa num currículo:
 * - geradores como WeasyPrint e navegadores desenham os marcadores de lista no fim do fluxo;
 * - rótulos alinhados à direita ("Site · Repositório", datas) ficam colados ao título;
 * - os endereços dos links ficam em anotações, fora do texto;
 * - letras espaçadas ("E S T U D A N T E") perdem os limites das palavras.
 *
 * Aqui as linhas são remontadas pelas coordenadas: marcadores voltam para a linha da mesma altura,
 * grandes espaços horizontais viram tabulação, linhas quebradas de um mesmo parágrafo são reunidas,
 * e links viram "rótulo <https://…>" quando o endereço não está escrito no próprio texto.
 * Nada é inventado: só se reorganiza o que está no arquivo. Funções puras, testáveis sem PDF.js.
 */

import { isContact } from "./contacts";
import { isBrokenPeriod } from "./dates";
import { isMark, splitMark } from "./glyphs";

export interface PdfTextItem {
  str: string;
  x: number;
  /** Linha de base, em coordenadas do PDF (cresce para cima). */
  y: number;
  width: number;
  fontSize: number;
  /** O nome interno da fonte: negrito, itálico e normal são fontes diferentes. */
  font?: string;
}

export interface PdfLinkArea {
  url: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Frag {
  text: string;
  x: number;
  end: number;
  y: number;
  fs: number;
  font: string;
}

interface PLine {
  y: number;
  text: string;
  /** O marcador de lista, se houver. */
  mark: string;
  x: number;
  /** Onde o texto começa (depois do marcador). */
  textX: number;
  end: number;
  firstFs: number;
  lastFs: number;
  /** Tem uma coluna alinhada à direita (grande espaço horizontal). */
  tab: boolean;
  fonts: Set<string>;
}

/** Letras que o Word desenha como marcador: "o" no segundo nível e as das fontes de símbolos. Ficam bem afastadas do texto. */
const LETTER_MARK = /^[oØü§vqnlàð¨]$/u;
const SAFE_URL = /^(?:https?:\/\/|mailto:)[^\s<>"]{3,500}$/i;

export const MAX_PDF_PAGES = 30;
const PAGE_NUMBER = /^(p[áa]g(?:ina)?\.?|page|seite)?\s*(\d{1,3})(?:\s*(\/|de|of|von|di|sur)\s*\d{1,3})?$/i;

/** "Página 2", "2/3" ou só "2". Sozinho, um número acima do limite de páginas é outra coisa: "99" é uma empresa. */
export function isPageNumber(text: string): boolean {
  const [, word, number, of] = text.match(PAGE_NUMBER) ?? [];
  return number !== undefined && (Boolean(word ?? of) || Number(number) <= MAX_PDF_PAGES);
}

/** Por página. Passar disto só acontece num arquivo feito para travar a leitura. */
const MAX_LINKS = 400;
export const MAX_ITEMS = 12_000;

/** Endereço comparável: sem esquema, "www.", "mailto:" e barra final. */
export function comparableUrl(u: string): string {
  return u
    .trim()
    .replace(/^mailto:/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[/#?]+$/, "")
    .toLowerCase();
}

function compactText(s: string): string {
  return comparableUrl(s.replace(/\s+/g, ""));
}

function vOverlap(f: Frag, a: PdfLinkArea): number {
  const top = f.y + 0.8 * f.fs;
  const bottom = f.y - 0.2 * f.fs;
  const ov = Math.min(top, a.y2) - Math.max(bottom, a.y1);
  return ov / Math.max(1, top - bottom);
}

/** Quanto a letra ocupa, mais ou menos: "i" é metade de "n", e "M", uma vez e meia. */
const breadth = (char: string): number => (/[ijltfr.,;:'’|!()[\] ]/.test(char) ? 0.55 : /[mwMW@%—]/.test(char) ? 1.5 : /\p{Lu}/u.test(char) ? 1.2 : 1);

/** A posição, no texto do trecho, do que está a `ratio` da largura dele. */
function charAt(text: string, ratio: number): number {
  const chars = [...text];
  const total = chars.reduce((sum, c) => sum + breadth(c), 0);
  let sum = 0;
  let at = 0;
  for (const c of chars) {
    if (sum + breadth(c) / 2 >= ratio * total) break;
    sum += breadth(c);
    at += c.length;
  }
  return at;
}

const IN_WORD = /[\p{L}\p{N}@._/%-]/u;

/** O fim de palavra mais próximo: um link termina com a palavra, e a posição calculada pode cair na vizinha. */
function wordEnd(text: string, pos: number): number {
  const p = Math.max(0, Math.min(text.length, pos));
  let next = p;
  while (next < text.length && IN_WORD.test(text[next]!)) next++;
  let prev = p;
  while (prev > 0 && IN_WORD.test(text[prev - 1]!)) prev--;
  while (prev > 0 && !IN_WORD.test(text[prev - 1]!)) prev--;
  return prev > 0 && p - prev < next - p ? prev : next;
}

function wordStart(text: string, pos: number): number {
  const p = Math.max(0, Math.min(text.length, pos));
  let prev = p;
  while (prev > 0 && IN_WORD.test(text[prev - 1]!)) prev--;
  let next = p;
  while (next < text.length && IN_WORD.test(text[next]!)) next++;
  while (next < text.length && !IN_WORD.test(text[next]!)) next++;
  return next < text.length && next - p < p - prev ? next : prev;
}

function buildLine(frags: Frag[], links: PdfLinkArea[]): PLine | null {
  const sorted = [...frags].sort((a, b) => a.x - b.x);
  const placed: { f: Frag; start: number }[] = [];
  let text = "";
  let lastEnd: number | null = null;
  let pendingSpace = false;
  let tab = false;
  for (const f of sorted) {
    if (!f.text.trim()) {
      pendingSpace = true;
      continue;
    }
    if (lastEnd !== null) {
      const gap = f.x - lastEnd;
      if (gap > Math.max(2.2 * f.fs, 16)) {
        text = `${text.trimEnd()}\t`;
        tab = true;
      } else if ((pendingSpace || gap > 0.2 * f.fs) && !/\s$/.test(text) && !/^\s/.test(f.text)) {
        text += " ";
      }
    }
    placed.push({ f, start: text.length });
    text += f.text;
    lastEnd = f.end;
    pendingSpace = false;
  }
  if (!placed.length) return null;

  // Marcador como primeiro fragmento da linha ("•" + texto), ou no começo dele.
  const [head, next] = placed as [(typeof placed)[0], (typeof placed)[0] | undefined];
  const first = head.f.text.trim();
  const isLetter = next !== undefined && LETTER_MARK.test(first) && next.f.x - head.f.x >= 1.2 * next.f.fs;
  const isApart = next !== undefined && (isLetter || isMark(first));
  let [mark, rest] = splitMark(text);
  if (isApart) [mark, rest] = [isLetter ? (first === "o" ? "◦" : "▪") : first, text.slice(next.start)];
  if (!rest.trim()) [mark, rest] = ["", text];
  const cut = text.length - rest.length;

  // Links: insere " <url>" logo depois do trecho coberto pela anotação, se o endereço não estiver escrito ali.
  const inserts: { pos: number; url: string }[] = [];
  for (const a of links) {
    const hit = placed.filter(({ f }) => vOverlap(f, a) >= 0.3 && Math.min(f.end, a.x2) - Math.max(f.x, a.x1) > 0.5);
    if (!hit.length) continue;
    const first = hit[0]!;
    const last = hit[hit.length - 1]!;
    const at = (p: (typeof placed)[0], x: number) => p.start + charAt(p.f.text, (x - p.f.x) / Math.max(1, p.f.end - p.f.x));
    const from = a.x1 <= first.f.x + 1 ? first.start : wordStart(text, at(first, a.x1));
    const to = a.x2 >= last.f.end - 1 ? last.start + last.f.text.length : wordEnd(text, at(last, a.x2));
    const linked = text.slice(from, to);
    const target = comparableUrl(a.url);
    if (!target || to <= cut || compactText(linked).includes(target) || compactText(text).includes(target)) continue;
    if (/^mailto:/i.test(a.url) && linked.includes("@")) continue;
    inserts.push({ pos: to, url: a.url });
  }
  for (const ins of inserts.sort((a, b) => b.pos - a.pos)) text = `${text.slice(0, ins.pos)} <${ins.url}>${text.slice(ins.pos)}`;
  if (cut) text = text.slice(cut);

  return {
    y: placed[0]!.f.y,
    text: text.replace(/[ ]{2,}/g, " ").trim(),
    mark,
    x: head.f.x,
    textX: (isApart ? next : head).f.x,
    end: Math.max(...placed.map((p) => p.f.end)),
    firstFs: (isApart ? next : head).f.fs,
    lastFs: placed[placed.length - 1]!.f.fs,
    tab,
    fonts: new Set((isApart ? placed.slice(1) : placed).map((p) => p.f.font)),
  };
}

const isSameSize = (a: PLine, b: PLine) => Math.abs(b.firstFs - a.lastFs) <= 0.6;

/** As distâncias entre linhas vizinhas do mesmo tamanho: a menor é a de dentro de um parágrafo. */
function pitchesOf(lines: PLine[]): number[] {
  return lines.flatMap((l, i) => {
    const prev = lines[i - 1];
    const ratio = prev && isSameSize(prev, l) ? (prev.y - l.y) / l.firstFs : 0;
    return ratio >= 0.9 && ratio <= 1.75 ? [ratio] : [];
  });
}

const OPEN_ENDED = /(?:[,/&(–—-]|(?:^|\s)(?:a|o|e|de|da|do|das|dos|em|no|na|para|com|por|ao|à|and|of|the|in|for|with|to|y|del|la))$/iu;

/** `l` é a continuação de `prev`, quebrada por falta de espaço, e não outro item. */
function continues(prev: PLine, l: PLine, page: { left: number; right: number; pitches: number[] }): boolean {
  const pitch = (prev.y - l.y) / l.firstFs;
  if (!isSameSize(prev, l) || pitch <= 0 || pitch > 1.75) return false;
  const tight = Math.min(...page.pitches);
  if (pitch > 1.25 * tight) return false;
  // Se a primeira palavra ainda cabia em cima, a quebra foi de propósito.
  const text = l.text.replace(/ <[^>]*>/g, "");
  // Em outra letra, começa outra coisa: a linha da empresa em itálico e, embaixo, o texto normal.
  if (!/^[\p{Ll}(]/u.test(text) && !OPEN_ENDED.test(prev.text) && ![...l.fonts].some((f) => prev.fonts.has(f))) return false;
  const [word = ""] = text.split(/\s/);
  if (prev.end + ((l.end - l.textX) * (word.length + 1)) / text.length < page.right) return false;
  // Numa coluna estreita, quase todo item de lista chega perto da borda: é preciso outro sinal.
  const isNarrow = page.right - page.left < 22 * l.firstFs;
  const isSpaced = page.pitches.some((p) => p > 1.25 * tight);
  return !isNarrow || isSpaced || (/^[\p{Ll}(]/u.test(text) && !isContact(text)) || OPEN_ENDED.test(prev.text) || prev.text.split(/\s+/).length >= 9;
}

/** Remonta as linhas de uma página. Itens na ordem do fluxo do PDF; links com retângulos em coordenadas do PDF. */
export function layoutPage(items: PdfTextItem[], links: PdfLinkArea[] = []): string[] {
  const safeLinks = links
    .slice(0, MAX_LINKS)
    .filter((l) => SAFE_URL.test(l.url.trim()))
    .map((l) => ({ url: l.url.trim(), x1: Math.min(l.x1, l.x2), x2: Math.max(l.x1, l.x2), y1: Math.min(l.y1, l.y2), y2: Math.max(l.y1, l.y2) }));

  // 1. Agrupa por altura, na ordem do fluxo.
  const groups: Frag[][] = [];
  let cur: Frag[] = [];
  let curY = 0;
  let curFs = 0;
  for (const it of items) {
    if (!it.str) continue;
    const fs = it.fontSize > 0 ? it.fontSize : 10;
    const f: Frag = { text: it.str, x: it.x, end: it.x + Math.max(0, it.width), y: it.y, fs, font: it.font ?? "" };
    if (cur.length && Math.abs(it.y - curY) <= Math.max(1.5, 0.4 * Math.min(fs, curFs))) {
      cur.push(f);
      continue;
    }
    if (cur.length) groups.push(cur);
    cur = [f];
    curY = it.y;
    curFs = fs;
  }
  if (cur.length) groups.push(cur);

  let lines = groups.map((g) => buildLine(g, safeLinks)).filter((l): l is PLine => Boolean(l && l.text));

  // 2. Marcadores soltos: voltam para a linha da mesma altura, logo à direita.
  const orphans = lines.filter((l) => isMark(l.text));
  if (orphans.length && orphans.length <= MAX_LINKS) {
    const rest = lines.filter((l) => !orphans.includes(l));
    for (const o of orphans) {
      const target = rest
        .filter((l) => Math.abs(l.y - o.y) <= 0.5 * Math.max(l.firstFs, o.firstFs) && l.textX > o.textX && l.textX - o.end <= 3 * l.firstFs)
        .sort((a, b) => a.textX - b.textX)[0];
      if (target) target.mark ||= o.text;
    }
    lines = rest;
  }

  // 3. Linhas quebradas do mesmo parágrafo ou marcador.
  if (lines.length) {
    const right = Math.max(...lines.map((l) => l.end));
    const left = Math.min(...lines.map((l) => l.textX));
    const pitches = pitchesOf(lines);
    const merged: PLine[] = [];
    for (const l of lines) {
      const prev = merged[merged.length - 1];
      const whole = l.mark ? `${l.mark} ${l.text}` : l.text;
      const isItem = l.mark && !(prev && isBrokenPeriod(prev.text, whole));
      if (prev && !isItem && !prev.tab && !l.tab && Math.abs((l.mark ? l.x : l.textX) - prev.textX) <= 2 && continues(prev, l, { left, right, pitches })) {
        prev.text = /\p{L}-$/u.test(prev.text) ? `${prev.text}${whole}` : `${prev.text} ${whole}`;
        prev.end = l.end;
        prev.y = l.y;
        prev.lastFs = l.lastFs;
        prev.fonts = l.fonts;
        continue;
      }
      merged.push({ ...l });
    }
    lines = merged;
  }

  return lines.filter((l) => !isPageNumber(l.text)).map((l) => (l.mark ? `${l.mark} ${l.text}` : l.text));
}

// ───────────────────────── Letras espaçadas ─────────────────────────

const CONNECTORS = new Set(
  [
    "A", "O", "E", "AS", "OS", "AO", "DE", "DA", "DO", "DAS", "DOS", "EM", "NO", "NA", "NOS", "NAS", "PARA", "COM", "POR", "UM", "UMA",
    "OF", "AND", "IN", "THE", "FOR", "AT", "TO", "ON", "Y", "EN", "DEL", "LA", "EL", "LOS", "LAS", "DI", "IL", "ED", "ET", "DU", "LE",
    "LES", "DES", "UND", "DER", "DIE", "DAS", "FÜR", "VON", "IM", "&",
  ].map((w) => w.normalize("NFC")),
);

/** Uma letra por "palavra". Alguns pares ficam juntos ("LV"), porque o PDF os aproxima. */
function isSpacedOut(text: string): boolean {
  const sizes = text.trim().split(/\s+/).map((t) => [...t].length);
  return sizes.length >= 6 && sizes.every((n) => n <= 2) && sizes.filter((n) => n === 1).length >= 0.75 * sizes.length;
}

/**
 * Remonta linhas com letras espaçadas ("E S T U D A N T E D E …") usando as palavras que aparecem no resto
 * do documento (o título profissional costuma repetir palavras do resumo). Sem vocabulário suficiente, junta
 * as letras de uma palavra só ou mantém a linha como está.
 */
export function repairLetterSpacing(lines: string[]): string[] {
  const candidates = lines.map((l) => isSpacedOut(splitMark(l)[1]));
  if (!candidates.some(Boolean)) return lines;

  const vocab = new Map<string, string>();
  lines.forEach((l, i) => {
    if (candidates[i]) return;
    const allCaps = l === l.toUpperCase();
    for (const w of l.match(/[\p{L}\p{N}]+/gu) ?? []) {
      const key = w.toUpperCase();
      const known = vocab.get(key);
      // Prefere a grafia de uma linha em caixa mista ("Engenharia" em vez de "ENGENHARIA").
      if (!known || (known === known.toUpperCase() && !allCaps)) vocab.set(key, w);
    }
  });

  const repair = (line: string): string => {
    const [mark, body] = splitMark(line);
    const bullet = mark && `${mark} `;
    // Espaços duplos já marcam as palavras.
    if (/\S\s{2,}\S/.test(body)) return bullet + body.split(/\s{2,}/).map((w) => w.replace(/\s+/g, "")).join(" ");
    const letters = [...body.replace(/\s+/g, "")];
    const n = letters.length;
    const upper = letters.map((c) => c.toUpperCase());
    // Programação dinâmica: menos palavras conhecidas; letras desconhecidas custam caro.
    const cost: number[] = new Array(n + 1).fill(Infinity);
    const back: { from: number; known: boolean }[] = new Array(n + 1);
    cost[0] = 0;
    for (let end = 1; end <= n; end++) {
      for (let start = Math.max(0, end - 30); start < end; start++) {
        if (cost[start] === Infinity) continue;
        const w = upper.slice(start, end).join("");
        const known = (w.length >= 2 && vocab.has(w)) || CONNECTORS.has(w);
        const c = cost[start]! + (known ? 1 : end - start === 1 ? 6 : Infinity);
        if (c < cost[end]!) {
          cost[end] = c;
          back[end] = { from: start, known };
        }
      }
    }
    const words: { text: string; known: boolean }[] = [];
    for (let end = n; end > 0; ) {
      const b = back[end]!;
      const chunk = letters.slice(b.from, end).join("");
      const prev = words[0];
      if (!b.known && prev && !prev.known) prev.text = chunk + prev.text;
      else words.unshift({ text: chunk, known: b.known });
      end = b.from;
    }
    const unknown = words.filter((w) => !w.known).reduce((s, w) => s + w.text.length, 0);
    if (unknown > n * 0.25) return n <= 16 ? bullet + letters.join("") : line;
    const mixed = words.some((w) => w.known && vocab.get(w.text.toUpperCase()) !== w.text.toUpperCase() && w.text.length > 2);
    const out = words.map((w, k) => {
      if (!w.known || !mixed) return w.text;
      const pref = vocab.get(w.text.toUpperCase()) ?? w.text.toLowerCase();
      if (CONNECTORS.has(w.text.toUpperCase()) && k > 0) return pref.toLowerCase();
      return k === 0 ? pref.charAt(0).toUpperCase() + pref.slice(1) : pref;
    });
    return bullet + out.join(" ").replace(/ ?- ?/g, "-");
  };
  return lines.map((line, i) => (candidates[i] ? line.split(/\s*([|·])\s*/).map((part) => (/^[|·]$/.test(part) ? part : repair(part))).join(" ") : line));
}
