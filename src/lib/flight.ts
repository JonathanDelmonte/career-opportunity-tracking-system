/**
 * Dados que um site em Next.js entrega prontos dentro da página (o formato "Flight" do React): linhas `id:JSON` e
 * `id:T<tamanho>,<texto>`, partidas em chamadas `self.__next_f.push([1,"…"])`. Aqui elas são só lidas como texto:
 * nenhum código da página é executado.
 */

const PUSH = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
const [COLON, COMMA, LINE_BREAK, TEXT] = [0x3a, 0x2c, 0x0a, 0x54];

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    // Referências a módulos e a estilos ("I[…]", "HL[…]") não são dados.
    return undefined;
  }
}

/** Linhas da página, por id. */
function flightRows(html: string): Map<string, unknown> {
  const stream = [...html.matchAll(PUSH)].map((m) => parsed(m[1]!)).filter((part) => typeof part === "string");
  // O tamanho de uma linha de texto vem em bytes, não em letras.
  const bytes = Buffer.from(stream.join(""), "utf8");
  const rows = new Map<string, unknown>();
  let at = 0;
  while (at < bytes.length) {
    const colon = bytes.indexOf(COLON, at);
    if (colon < 0) break;
    const id = bytes.toString("utf8", at, colon).trim();
    if (bytes[colon + 1] === TEXT) {
      const comma = bytes.indexOf(COMMA, colon);
      const size = Number.parseInt(bytes.toString("latin1", colon + 2, comma), 16);
      if (comma < 0 || !(size >= 0)) break;
      at = comma + 1 + size;
      rows.set(id, bytes.toString("utf8", comma + 1, at));
    } else {
      const end = bytes.indexOf(LINE_BREAK, colon);
      at = end < 0 ? bytes.length : end + 1;
      rows.set(id, parsed(bytes.toString("utf8", colon + 1, end < 0 ? bytes.length : end)));
    }
  }
  return rows;
}

/** Os objetos da página que têm o campo pedido, com os textos longos, que ficam em outra linha, já no lugar. */
export function flightObjects(html: string, field: string): Record<string, unknown>[] {
  const rows = flightRows(html);
  const valueOf = (value: unknown): unknown => {
    if (typeof value !== "string" || value[0] !== "$") return value;
    if (value[1] === "$") return value.slice(1);
    return /^\$[0-9a-f]+$/.test(value) ? rows.get(value.slice(1)) : undefined;
  };
  const found: Record<string, unknown>[] = [];
  const pending: unknown[] = [...rows.values()].reverse();
  while (pending.length) {
    const node = pending.pop();
    if (typeof node !== "object" || node === null) continue;
    if (!Array.isArray(node) && field in node) found.push(Object.fromEntries(Object.entries(node).map(([key, value]) => [key, valueOf(value)])));
    else for (const child of Object.values(node).reverse()) pending.push(child);
  }
  return found;
}
