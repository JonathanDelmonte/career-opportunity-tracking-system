import { inflateRawSync } from "node:zlib";

/** Leitura mínima de ZIP e de planilhas XLSX, para as tabelas publicadas só nesses formatos. */

/** Arquivos de um ZIP. O tamanho vem do diretório central, no fim do arquivo. */
export function unzip(zip: Buffer): Map<string, () => Buffer> {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("O arquivo baixado não é um ZIP.");
  const files = new Map<string, () => Buffer>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    files.set(name, () => {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      return method === 0 ? data : inflateRawSync(data);
    });
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

const text = (xml: string): string =>
  [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)]
    .map((m) => m[1]!)
    .join("")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/** Linhas de uma aba, cada uma como coluna ("A", "B"…) → conteúdo. */
export function readSheet(xlsx: Buffer, sheet: string): Record<string, string>[] {
  const files = unzip(xlsx);
  const read = (path: string) => files.get(path)?.().toString("utf8") ?? "";
  const tag = [...read("xl/workbook.xml").matchAll(/<sheet [^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`name="${sheet}"`));
  const relation = tag && /r:id="([^"]+)"/.exec(tag)?.[1];
  const target = [...read("xl/_rels/workbook.xml.rels").matchAll(/<Relationship [^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`Id="${relation}"`));
  const path = target && /Target="\/?(?:xl\/)?([^"]+)"/.exec(target)?.[1];
  if (!path) throw new Error(`A planilha não tem a aba "${sheet}".`);
  const shared = [...read("xl/sharedStrings.xml").matchAll(/<si>(.*?)<\/si>/gs)].map((m) => text(m[1]!));
  return [...read(`xl/${path}`).matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((row) => {
    const cells: Record<string, string> = {};
    for (const [, attributes, body] of row[1]!.matchAll(/<c ([^>]*?)(?:\/>|>(.*?)<\/c>)/gs)) {
      const column = /r="([A-Z]+)\d+"/.exec(attributes!)?.[1];
      const type = /t="(\w+)"/.exec(attributes!)?.[1];
      const value = /<v>([^<]*)<\/v>/.exec(body ?? "")?.[1];
      if (column) cells[column] = type === "inlineStr" ? text(body ?? "") : type === "s" ? (shared[Number(value)] ?? "") : (value ?? "");
    }
    return cells;
  });
}
