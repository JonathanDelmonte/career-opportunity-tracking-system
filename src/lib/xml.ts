/** Leitura simples de XML de formato conhecido (listas de vagas em RSS e afins), sem montar a árvore inteira. */

/** Conteúdo de cada `<tag>…</tag>` do primeiro nível de um trecho. Lê uma vez, do começo ao fim. */
export function xmlBlocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const [open, close] = [`<${tag}>`, `</${tag}>`];
  for (let at = 0; ; ) {
    const start = xml.indexOf(open, at);
    const end = start < 0 ? -1 : xml.indexOf(close, start + open.length);
    if (end < 0) return out;
    out.push(xml.slice(start + open.length, end));
    at = end + close.length;
  }
}

/** Conteúdo bruto de um campo, sem a moldura do CDATA. */
export const xmlField = (xml: string, tag: string): string | null => xmlBlocks(xml, tag)[0]?.trim().replace(/^<!\[CDATA\[|\]\]>$/g, "").trim() || null;
