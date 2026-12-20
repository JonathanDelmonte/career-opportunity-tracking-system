// Tipos de documento e o que cada um aceita. Sem código de servidor: a tela usa as mesmas regras.
import type { DocumentKind } from "@/generated/prisma/client";
import { normalizeText } from "@/lib/utils";
import type { FileKind } from "./sniff";

export const DOCUMENT_NAME_MAX = 100;
export const DOCUMENT_NOTES_MAX = 500;

export const DOCUMENT_KIND_LABELS: Record<DocumentKind, string> = {
  RESUME_IMPORT: "Currículo importado",
  CERTIFICATE: "Certificado",
  TRANSCRIPT: "Histórico escolar",
  ID_DOCUMENT: "Documento pessoal",
  COVER_LETTER: "Carta de apresentação",
  PORTFOLIO: "Portfólio",
  OTHER: "Outro",
};

/** Formatos aceitos por tipo de documento (verificados pela assinatura do arquivo). */
export const ALLOWED_BY_KIND: Record<DocumentKind, FileKind[]> = {
  RESUME_IMPORT: ["pdf", "docx"],
  CERTIFICATE: ["pdf", "png", "jpg"],
  TRANSCRIPT: ["pdf", "png", "jpg"],
  ID_DOCUMENT: ["pdf", "png", "jpg"],
  COVER_LETTER: ["pdf", "docx"],
  PORTFOLIO: ["pdf", "png", "jpg"],
  OTHER: ["pdf", "docx", "png", "jpg"],
};

const FORMAT_OF: Record<string, FileKind> = { pdf: "pdf", docx: "docx", png: "png", jpg: "jpg", jpeg: "jpg" };
const CHOOSABLE = (Object.keys(DOCUMENT_KIND_LABELS) as DocumentKind[]).filter((k) => k !== "RESUME_IMPORT");

/** Tipos que a pessoa pode escolher para um arquivo, pelo formato dele. */
export function kindsFor(fileName: string): DocumentKind[] {
  const format = FORMAT_OF[fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase()];
  return format ? CHOOSABLE.filter((k) => ALLOWED_BY_KIND[k].includes(format)) : CHOOSABLE;
}

/** Nome do arquivo sem a extensão. */
export const withoutExtension = (fileName: string) => fileName.replace(/\.[a-z0-9]{1,5}$/i, "");

/** "RG_frente (1).jpg" → "rg frente 1": palavras soltas, sem acento. */
const words = (fileName: string) => normalizeText(withoutExtension(fileName)).replace(/[^a-z0-9]+/g, " ");

const CLUES: [DocumentKind, RegExp][] = [
  ["CERTIFICATE", /certific|diploma/],
  ["TRANSCRIPT", /historico|boletim|declaracao|matricula/],
  ["ID_DOCUMENT", /\b(rg|cpf|cnh|identidade|passaporte|passport)\b/],
  ["COVER_LETTER", /\b(carta|cover letter)\b/],
  ["PORTFOLIO", /portf?olio/],
];

/** Palpite do tipo pelo nome do arquivo. Sem pista, a pessoa escolhe. */
export function guessKind(fileName: string): DocumentKind | null {
  const name = words(fileName);
  const kind = CLUES.find(([, clue]) => clue.test(name))?.[0];
  return kind && kindsFor(fileName).includes(kind) ? kind : null;
}

/** Parece um currículo: o lugar dele é a importação, que aproveita os dados. */
export const looksLikeResume = (fileName: string) => /\.(pdf|docx)$/i.test(fileName) && /\b(curriculo|curriculum|cv|resume)\b/.test(words(fileName));
