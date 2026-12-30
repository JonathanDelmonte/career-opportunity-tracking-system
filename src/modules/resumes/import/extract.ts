import "server-only";
import { inspectZip, sniffFile } from "@/modules/documents/sniff";
import { cleanText } from "./glyphs";
import { htmlToText } from "./html";
import { readingOrder, type PdfPage } from "./pdf-columns";
import { MAX_ITEMS, MAX_PDF_PAGES, repairLetterSpacing, type PdfLinkArea, type PdfTextItem } from "./pdf-layout";

export class ExtractError extends Error {}

const TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new ExtractError("A leitura demorou demais. Tente de novo ou envie um arquivo menor.")), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

interface PdfJsTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
}

interface PdfJsAnnotation {
  subtype?: string;
  url?: string;
  rect?: number[];
}

/** Textos e links de uma página, com as posições. */
async function readPage(page: {
  getTextContent: () => Promise<{ items: unknown[] }>;
  getAnnotations: (o?: { intent?: string }) => Promise<unknown[]>;
}): Promise<PdfPage & { rotated: string[] }> {
  const content = await page.getTextContent();
  const items: PdfTextItem[] = [];
  const rotated: string[] = [];
  for (const raw of content.items.slice(0, MAX_ITEMS)) {
    const it = raw as Partial<PdfJsTextItem>;
    if (typeof it.str !== "string" || !Array.isArray(it.transform)) continue;
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = it.transform;
    // Texto girado (rótulos verticais em barras laterais) não entra na remontagem por linhas.
    if (Math.abs(b) > 0.2 * Math.abs(a) || Math.abs(c) > 0.2 * Math.abs(d)) {
      if (it.str.trim()) rotated.push(cleanText(it.str).trim());
      continue;
    }
    items.push({ str: cleanText(it.str), x: e, y: f, width: it.width ?? 0, fontSize: Math.hypot(a, b) || it.height || 10, font: it.fontName });
  }
  let links: PdfLinkArea[] = [];
  try {
    links = ((await page.getAnnotations({ intent: "display" })) as PdfJsAnnotation[])
      .filter((x) => x.subtype === "Link" && typeof x.url === "string" && Array.isArray(x.rect) && x.rect.length === 4)
      .map((x) => ({ url: x.url!, x1: x.rect![0]!, y1: x.rect![1]!, x2: x.rect![2]!, y2: x.rect![3]! }));
  } catch {
    // Sem anotações legíveis: segue só com o texto.
  }
  return { items, links, rotated };
}

async function fromPdf(buf: Buffer): Promise<{ text: string; pages: number }> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  // Só extração de texto: o PDF.js não executa JavaScript embutido no PDF (scripting fica desligado).
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  try {
    if (pdf.numPages > MAX_PDF_PAGES) throw new ExtractError(`O PDF tem ${pdf.numPages} páginas; o limite para currículos é ${MAX_PDF_PAGES}.`);
    try {
      const read: Awaited<ReturnType<typeof readPage>>[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        read.push(await readPage(page));
        page.cleanup();
      }
      const lines = [...readingOrder(read), ...read.flatMap((page) => page.rotated)];
      return { text: repairLetterSpacing(lines).join("\n"), pages: pdf.numPages };
    } catch (err) {
      if (err instanceof ExtractError) throw err;
      // Remontagem por posições falhou: usa o texto corrido da biblioteca.
      const { text, totalPages } = await extractText(pdf, { mergePages: true });
      return { text, pages: totalPages };
    }
  } finally {
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

async function fromDocx(buf: Buffer): Promise<string> {
  const zip = inspectZip(buf);
  if (!zip.ok) throw new ExtractError(zip.reason);
  const mammoth = await import("mammoth");
  const { value } = await mammoth.convertToHtml({ buffer: buf });
  return htmlToText(value);
}

/** Extrai o texto de um currículo em PDF (com texto selecionável) ou DOCX. */
export async function extractResumeText(buf: Buffer): Promise<{ type: "pdf" | "docx"; text: string; pages: number | null }> {
  const type = sniffFile(buf);
  if (type !== "pdf" && type !== "docx") throw new ExtractError(`${type ? "" : "O arquivo está com defeito ou é de outro formato. "}Envie um PDF ou um Word (.docx).`);
  try {
    if (type === "pdf") {
      const { text, pages } = await withTimeout(fromPdf(buf), TIMEOUT_MS);
      if (text.replace(/\s+/g, "").length < 40)
        throw new ExtractError(
          "Este PDF é uma imagem (foto ou página escaneada), e o Farol ainda não lê imagens. Envie o arquivo do Word ou um PDF salvo pelo editor de texto.",
        );
      return { type, text, pages };
    }
    const text = await withTimeout(fromDocx(buf), TIMEOUT_MS);
    if (!text.trim()) throw new ExtractError("Não há texto neste documento.");
    return { type, text, pages: null };
  } catch (err) {
    if (err instanceof ExtractError) throw err;
    throw new ExtractError("Não deu para ler o arquivo. Ele pode estar com defeito ou protegido por senha.");
  }
}
