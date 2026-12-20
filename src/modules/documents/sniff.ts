/**
 * Identificação de arquivos pelo conteúdo (assinatura binária), nunca pela extensão ou pelo
 * Content-Type informado pelo navegador — ambos são controlados pelo usuário.
 */

export type FileKind = "pdf" | "docx" | "png" | "jpg";

export const FILE_KIND_INFO: Record<FileKind, { mime: string; ext: string; label: string }> = {
  pdf: { mime: "application/pdf", ext: "pdf", label: "PDF" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx", label: "Word (.docx)" },
  png: { mime: "image/png", ext: "png", label: "PNG" },
  jpg: { mime: "image/jpeg", ext: "jpg", label: "JPG" },
};

export function sniffFile(buf: Buffer): FileKind | null {
  if (buf.length < 8) return null;
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const zip = inspectZip(buf);
    if (zip.ok && zip.names.includes("word/document.xml") && zip.names.includes("[Content_Types].xml")) return "docx";
  }
  return null;
}

export type ZipInspection = { ok: true; names: string[]; totalUncompressed: number } | { ok: false; reason: string };

/**
 * Lê o diretório central de um ZIP (DOCX) sem descompactar nada, para recusar "bombas de
 * compressão" antes que qualquer biblioteca expanda o arquivo em memória.
 */
export function inspectZip(
  buf: Buffer,
  limits = { maxEntries: 2_000, maxTotalUncompressed: 80 * 1024 * 1024, maxEntryRatio: 250 },
): ZipInspection {
  const EOCD = 0x06054b50;
  const CEN = 0x02014b50;
  const minEocd = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { ok: false, reason: "Arquivo ZIP inválido." };
  const entries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (entries === 0xffff || cdOffset === 0xffffffff) return { ok: false, reason: "Formato ZIP64 não é aceito." };
  if (entries > limits.maxEntries) return { ok: false, reason: "O arquivo contém partes demais." };
  if (cdOffset + cdSize > buf.length) return { ok: false, reason: "Arquivo ZIP corrompido." };

  const names: string[] = [];
  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < entries; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN) return { ok: false, reason: "Arquivo ZIP corrompido." };
    const compressed = buf.readUInt32LE(p + 20);
    const uncompressed = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) return { ok: false, reason: "Formato ZIP64 não é aceito." };
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    if (name.includes("..") || name.startsWith("/")) return { ok: false, reason: "Arquivo ZIP com caminhos inválidos." };
    total += uncompressed;
    if (total > limits.maxTotalUncompressed) return { ok: false, reason: "O conteúdo descompactado do arquivo é grande demais." };
    if (uncompressed > 1024 * 1024 && compressed > 0 && uncompressed / compressed > limits.maxEntryRatio)
      return { ok: false, reason: "Taxa de compressão suspeita — o arquivo foi recusado por segurança." };
    names.push(name);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { ok: true, names, totalUncompressed: total };
}

/** Nome seguro para exibição e para o cabeçalho Content-Disposition. */
export function sanitizeFileName(name: string, fallback = "arquivo"): string {
  const base = name
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return base || fallback;
}
