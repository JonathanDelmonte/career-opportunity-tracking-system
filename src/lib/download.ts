/** Cabeçalhos de arquivo para baixar: privado, sem cache e sem que o navegador adivinhe o tipo. */
export function fileHeaders(file: { name: string; mimeType: string; size: number }, opts: { inline?: boolean } = {}): Record<string, string> {
  const ascii =
    file.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 100) || "arquivo";
  return {
    "Content-Type": file.mimeType,
    "Content-Length": String(file.size),
    "Content-Disposition": `${opts.inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    // Arquivos vindos de fora do Farol nunca rodam nada na página.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
}
