/**
 * Ordem de leitura de um PDF com colunas lado a lado, como o exportado pelo LinkedIn e os modelos do Canva.
 * O texto está gravado na ordem em que foi desenhado: sem separar as colunas, a lateral se mistura com a
 * principal. Cada coluna vira um texto só, página a página: primeiro a principal, depois as laterais.
 */
import { cleanText } from "./glyphs";
import { headingKey } from "./headings";
import { PAGE_NUMBER, layoutPage, type PdfLinkArea, type PdfTextItem } from "./pdf-layout";

export interface PdfPage {
  items: PdfTextItem[];
  links: PdfLinkArea[];
}

interface Column {
  /** Onde a coluna começa: é por aqui que ela é reconhecida na página seguinte. */
  x: number;
  width: number;
  items: PdfTextItem[];
}

interface Split {
  /** O que fica acima das colunas, na largura da página. */
  above: PdfTextItem[];
  columns: Column[];
  /** Onde começa a coluna da direita. */
  gutter: number;
}

interface Segment {
  text: string;
  x: number;
  end: number;
  y: number;
}

const endOf = (i: PdfTextItem) => i.x + i.width;
const isNear = (a: number, b: number) => Math.abs(a - b) <= 12;

/** As linhas da página, de cima para baixo, cada uma da esquerda para a direita. */
function rowsOf(items: PdfTextItem[]): PdfTextItem[][] {
  const rows: PdfTextItem[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && row[0]!.y - it.y <= Math.max(1.5, 0.4 * Math.min(it.fontSize, row[0]!.fontSize))) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => row.sort((a, b) => a.x - b.x));
}

/** Trechos de texto contínuo: um grande espaço na mesma linha separa dois deles. */
function segmentsOf(items: PdfTextItem[]): Segment[] {
  return rowsOf(items.filter((i) => i.str.trim())).flatMap((row) => {
    const found: Segment[] = [];
    for (const i of row) {
      const last = found.at(-1);
      const gap = last ? i.x - last.end : Infinity;
      if (last && gap <= Math.max(2.2 * i.fontSize, 16)) {
        last.text += `${gap > 0.2 * i.fontSize ? " " : ""}${i.str}`;
        last.end = endOf(i);
      } else found.push({ text: i.str, x: i.x, end: endOf(i), y: i.y });
    }
    return found.map((s) => ({ ...s, text: cleanText(s.text).trim() })).filter((s) => !PAGE_NUMBER.test(s.text));
  });
}

/**
 * Separa a página em colunas. Só vale quando cada lado tem os seus próprios títulos de seção, com texto
 * embaixo: "EXPERIÊNCIA" à esquerda com o emprego à direita é uma coluna só. `known` é o começo da
 * coluna da direita na página anterior, para quando ela continua sem título.
 */
function splitColumns(items: PdfTextItem[], known: number | null = null): Split | null {
  const segments = segmentsOf(items);
  const headings = segments.filter((s) => headingKey({ text: s.text }));
  const written = items.filter((i) => i.str.trim() && !PAGE_NUMBER.test(i.str.trim()));
  const crosses = (i: PdfTextItem, x: number) => i.x < x - 2 && endOf(i) > x + 2;

  const starts = headings.filter((h, i) => headings.findIndex((other) => Math.abs(other.x - h.x) <= 2) === i);
  for (const start of starts.sort((a, b) => a.x - b.x)) {
    // A coluna da direita começa no título ou um pouco antes, se o texto dela for mais largo.
    let x = start.x;
    for (let wider = [x]; wider.length; x = Math.min(x, ...wider)) wider = written.filter((i) => i.y <= start.y + 2 && crosses(i, x)).map((i) => i.x);
    // O que atravessa a página inteira, em cima, não é de nenhuma coluna.
    const top = Math.min(...written.filter((i) => crosses(i, x)).map((i) => i.y)) - 1;
    const sides = [segments.filter((s) => s.y < top && s.end <= x - 4), segments.filter((s) => s.y < top && s.x >= x - 2)];
    if (sides.every((side) => side.some((s) => headings.includes(s)) && side.filter((s) => !headings.includes(s)).length >= 2)) return cut(items, x, top);
  }
  if (known === null || written.some((i) => crosses(i, known))) return null;
  // Datas alinhadas à direita não são uma coluna: ela começa sempre no mesmo lugar.
  const right = segments.filter((s) => s.x >= known - 2);
  return right.length < segments.length && right.length > 0 && !right.some((s) => isNear(s.x, known)) ? null : cut(items, known, Infinity);
}

function cut(items: PdfTextItem[], x: number, top: number): Split {
  // Marcador ou ícone solto logo antes da coluna é dela.
  const isSymbol = (i: PdfTextItem) => /^\s*[^\p{L}\p{N}\s]{1,2}\s*$/u.test(i.str);
  const isRight = (i: PdfTextItem) => i.x >= x - 2 || (isSymbol(i) && x - endOf(i) <= 2 * i.fontSize);
  const below = items.filter((i) => i.y < top);
  const columns = [below.filter((i) => !isRight(i)), below.filter(isRight)].flatMap((part): Column[] => {
    const written = part.filter((i) => i.str.trim());
    if (!written.length) return [];
    const inner = splitColumns(part);
    const [first, ...others] = inner?.columns ?? [];
    if (first) return [{ ...first, items: [...inner!.above, ...first.items] }, ...others];
    const start = Math.min(...written.map((i) => i.x));
    return [{ x: start, width: Math.max(...written.map(endOf)) - start, items: part }];
  });
  return { above: items.filter((i) => i.y >= top), columns, gutter: x };
}

/** Separa o que vem antes do primeiro título da coluna: é ali que o nome pode estar. */
function splitOpening(items: PdfTextItem[]): { opening: PdfTextItem[]; rest: PdfTextItem[] } {
  const first = segmentsOf(items).find((s) => headingKey({ text: s.text }));
  const isOpening = (i: PdfTextItem) => first !== undefined && i.y > first.y + 2;
  return { opening: items.filter(isOpening), rest: items.filter((i) => !isOpening(i)) };
}

export function readingOrder(pages: PdfPage[]): string[] {
  let known: number | null = null;
  const read = pages.map(({ items, links }, n) => {
    const split = splitColumns(items, known);
    const lines = (part: PdfTextItem[]) => layoutPage(split ? rowsOf(part).flat() : part, links);
    if (!split) return { above: lines(items), columns: [] };
    known = split.gutter;
    const parts = split.columns.map((c) => ({ ...c, ...(n === 0 ? splitOpening(c.items) : { opening: [], rest: c.items }) }));
    const size = (part: PdfTextItem[]) => Math.max(0, ...part.map((i) => i.fontSize));
    // O nome costuma ser a maior letra: ele abre o texto.
    const openings = [split.above, ...parts.map((p) => p.opening)].sort((a, b) => size(b) - size(a));
    return { above: openings.flatMap(lines), columns: parts.map(({ x, width, rest }) => ({ x, width, lines: lines(rest) })) };
  });

  const columns = read.flatMap((page) => page.columns);
  const starts = columns.map((c) => c.x).filter((x, i, all) => all.findIndex((other) => isNear(other, x)) === i);
  const widthAt = (x: number) => Math.max(...columns.filter((c) => isNear(c.x, x)).map((c) => c.width));
  const main = [...starts].sort((a, b) => widthAt(b) - widthAt(a))[0] ?? 0;
  // A principal é a mais larga. Página sem colunas é continuação dela.
  return [
    ...read.flatMap((page) => [...page.above, ...page.columns.filter((c) => isNear(c.x, main)).flatMap((c) => c.lines)]),
    ...starts.filter((x) => x !== main).flatMap((x) => columns.filter((c) => isNear(c.x, x)).flatMap((c) => c.lines)),
  ];
}
