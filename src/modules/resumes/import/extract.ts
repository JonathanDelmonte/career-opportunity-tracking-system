import "server-only";
import { inspectZip, sniffFile } from "@/modules/documents/sniff";
import { htmlToText } from "./html";

export class ExtractError extends Error {}

const MAX_PDF_PAGES = 30;
const TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new ExtractError("O arquivo demorou demais para ser lido.")), ms);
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

async function fromPdf(buf: Buffer): Promise<{ text: string; pages: number }> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  // Só extração de texto: o PDF.js não executa JavaScript embutido no PDF (scripting fica desligado).
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  try {
    if (pdf.numPages > MAX_PDF_PAGES) throw new ExtractError(`O PDF tem ${pdf.numPages} páginas; o limite para currículos é ${MAX_PDF_PAGES}.`);
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    return { text, pages: totalPages };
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
  if (type !== "pdf" && type !== "docx") throw new ExtractError("Envie um arquivo PDF ou DOCX (Word).");
  try {
    if (type === "pdf") {
      const { text, pages } = await withTimeout(fromPdf(buf), TIMEOUT_MS);
      if (text.replace(/\s+/g, "").length < 40)
        throw new ExtractError(
          "Este PDF não tem texto selecionável (provavelmente é uma digitalização ou imagem). OCR não está disponível nesta fase: envie o DOCX ou um PDF exportado de um editor de texto.",
        );
      return { type, text, pages };
    }
    const text = await withTimeout(fromDocx(buf), TIMEOUT_MS);
    if (!text.trim()) throw new ExtractError("Nenhum texto foi encontrado no documento.");
    return { type, text, pages: null };
  } catch (err) {
    if (err instanceof ExtractError) throw err;
    throw new ExtractError("Não foi possível ler o arquivo. Ele pode estar corrompido ou protegido por senha.");
  }
}
