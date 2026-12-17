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

export interface PdfTextItem {
  str: string;
  x: number;
  /** Linha de base, em coordenadas do PDF (cresce para cima). */
  y: number;
  width: number;
  fontSize: number;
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
}

interface PLine {
  y: number;
  text: string;
  bullet: boolean;
  /** Onde o texto começa (depois do marcador). */
  textX: number;
  end: number;
  firstFs: number;
  lastFs: number;
  /** Tem uma coluna alinhada à direita (grande espaço horizontal). */
  tab: boolean;
}

const BULLET_GLYPH = /^[•·▪◦●○■□➢➤►▶✓✔‣⁃∙*–-]$/u;
const SAFE_URL = /^(?:https?:\/\/|mailto:)[^\s<>"]{3,500}$/i;
const PAGE_NUMBER = /^(?:(?:p[áa]g(?:ina)?\.?|page|seite|pagina)\s*)?\d{1,3}(?:\s*(?:\/|de|of|von|di|sur)\s*\d{1,3})?$/i;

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

function wordEnd(text: string, pos: number): number {
  let p = Math.max(0, Math.min(text.length, pos));
  while (p < text.length && /[\p{L}\p{N}@._/%-]/u.test(text[p]!)) p++;
  return p;
}

function wordStart(text: string, pos: number): number {
  let p = Math.max(0, Math.min(text.length, pos));
  while (p > 0 && /[\p{L}\p{N}@._/%-]/u.test(text[p - 1]!)) p--;
  return p;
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

  // Marcador como primeiro fragmento da linha ("•" + texto).
  let bullet = false;
  let cut = 0;
  let textX = placed[0]!.f.x;
  if (BULLET_GLYPH.test(placed[0]!.f.text.trim()) && placed.length > 1) {
    bullet = true;
    textX = placed[1]!.f.x;
    cut = placed[1]!.start;
  } else if (/^\s*[•▪◦●■➢➤►▶✓✔‣⁃∙]\s/u.test(text)) {
    bullet = true;
    cut = text.search(/[•▪◦●■➢➤►▶✓✔‣⁃∙]/u) + 1;
  }

  // Links: insere " <url>" logo depois do trecho coberto pela anotação, se o endereço não estiver escrito ali.
  const inserts: { pos: number; url: string }[] = [];
  for (const a of links) {
    const hit = placed.filter(({ f }) => vOverlap(f, a) >= 0.3 && Math.min(f.end, a.x2) - Math.max(f.x, a.x1) > 0.5);
    if (!hit.length) continue;
    const first = hit[0]!;
    const last = hit[hit.length - 1]!;
    const len = (p: { f: Frag }) => p.f.text.length;
    const span = (p: { f: Frag }) => Math.max(1, p.f.end - p.f.x);
    const from =
      a.x1 <= first.f.x + 1 ? first.start : wordStart(text, first.start + Math.floor(((a.x1 - first.f.x) / span(first)) * len(first)));
    const to = a.x2 >= last.f.end - 1 ? last.start + len(last) : wordEnd(text, last.start + Math.round(((a.x2 - last.f.x) / span(last)) * len(last)));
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
    bullet,
    textX,
    end: Math.max(...placed.map((p) => p.f.end)),
    firstFs: placed[bullet && placed.length > 1 ? 1 : 0]!.f.fs,
    lastFs: placed[placed.length - 1]!.f.fs,
    tab,
  };
}

/** Remonta as linhas de uma página. Itens na ordem do fluxo do PDF; links com retângulos em coordenadas do PDF. */
export function layoutPage(items: PdfTextItem[], links: PdfLinkArea[] = []): string[] {
  const safeLinks = links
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
    const f: Frag = { text: it.str, x: it.x, end: it.x + Math.max(0, it.width), y: it.y, fs };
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
  const orphans = lines.filter((l) => BULLET_GLYPH.test(l.text) && !l.bullet);
  if (orphans.length) {
    const rest = lines.filter((l) => !orphans.includes(l));
    for (const o of orphans) {
      const target = rest
        .filter((l) => Math.abs(l.y - o.y) <= 0.5 * Math.max(l.firstFs, o.firstFs) && l.textX > o.textX && l.textX - o.end <= 3 * l.firstFs)
        .sort((a, b) => a.textX - b.textX)[0];
      if (target && !target.bullet) target.bullet = true;
    }
    lines = rest;
  }

  // 3. Linhas quebradas do mesmo parágrafo ou marcador.
  if (lines.length) {
    const right = Math.max(...lines.map((l) => l.end));
    const left = Math.min(...lines.map((l) => l.textX));
    const width = Math.max(1, right - left);
    const merged: PLine[] = [];
    for (const l of lines) {
      const prev = merged[merged.length - 1];
      const dy = prev ? prev.y - l.y : 0;
      if (
        prev &&
        !l.bullet &&
        !prev.tab &&
        !l.tab &&
        Math.abs(l.textX - prev.textX) <= 2 &&
        Math.abs(l.firstFs - prev.lastFs) <= 0.6 &&
        dy > 0 &&
        dy <= 1.75 * l.firstFs &&
        prev.end >= right - Math.max(3 * l.firstFs, 0.08 * width)
      ) {
        prev.text = /\p{L}-$/u.test(prev.text) ? `${prev.text}${l.text}` : `${prev.text} ${l.text}`;
        prev.end = l.end;
        prev.y = l.y;
        prev.lastFs = l.lastFs;
        continue;
      }
      merged.push({ ...l });
    }
    lines = merged;
  }

  return lines.filter((l) => !PAGE_NUMBER.test(l.text)).map((l) => (l.bullet ? `• ${l.text}` : l.text));
}

// ───────────────────────── Letras espaçadas ─────────────────────────

const CONNECTORS = new Set(
  [
    "A", "O", "E", "AS", "OS", "AO", "DE", "DA", "DO", "DAS", "DOS", "EM", "NO", "NA", "NOS", "NAS", "PARA", "COM", "POR", "UM", "UMA",
    "OF", "AND", "IN", "THE", "FOR", "AT", "TO", "ON", "Y", "EN", "DEL", "LA", "EL", "LOS", "LAS", "DI", "IL", "ED", "ET", "DU", "LE",
    "LES", "DES", "UND", "DER", "DIE", "DAS", "FÜR", "VON", "IM", "&",
  ].map((w) => w.normalize("NFC")),
);

function isSpacedOut(text: string): boolean {
  const tokens = text.trim().split(/\s+/);
  return tokens.length >= 6 && tokens.every((t) => [...t].length === 1);
}

/**
 * Remonta linhas com letras espaçadas ("E S T U D A N T E D E …") usando as palavras que aparecem no resto
 * do documento (o título profissional costuma repetir palavras do resumo). Sem vocabulário suficiente, junta
 * as letras de uma palavra só ou mantém a linha como está.
 */
export function repairLetterSpacing(lines: string[]): string[] {
  const candidates = lines.map((l) => isSpacedOut(l.replace(/^•\s*/, "")));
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

  return lines.map((line, i) => {
    if (!candidates[i]) return line;
    const bullet = /^•\s*/.test(line) ? "• " : "";
    const body = line.replace(/^•\s*/, "");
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
    return bullet + out.join(" ");
  });
}
