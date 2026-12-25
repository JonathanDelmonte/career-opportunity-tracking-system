/**
 * JSON grande escrito aos poucos, com o mesmo texto de `JSON.stringify(valor, null, 2)`. Quem monta o documento
 * marca o que é calculado na hora de escrever (uma função) e as listas lidas em páginas: na memória fica só o
 * pedaço que está saindo, e a resposta não esbarra no limite de tamanho da hospedagem (4,5 MB na Vercel).
 */

/** Objeto cujos campos podem ser funções, outros `JsonObject` ou `JsonList`. */
export class JsonObject {
  constructor(readonly fields: Record<string, unknown>) {}
}

/** Lista lida em páginas: a página seguinte só é pedida depois que a anterior saiu. */
export class JsonList {
  constructor(readonly pages: () => AsyncIterable<readonly unknown[]>) {}
}

async function* write(value: unknown, pad: string): AsyncGenerator<string> {
  const inner = `${pad}  `;
  let empty = true;
  if (typeof value === "function") yield* write(await value(), pad);
  else if (value instanceof JsonObject) {
    for (const [key, field] of Object.entries(value.fields)) {
      const parts = write(field, inner);
      const first = await parts.next();
      if (first.done) continue; // Sem valor: o campo fica de fora, como no JSON.stringify.
      yield `${empty ? "{" : ","}\n${inner}${JSON.stringify(key)}: ${first.value}`;
      yield* parts;
      empty = false;
    }
    yield empty ? "{}" : `\n${pad}}`;
  } else if (value instanceof JsonList) {
    for await (const page of value.pages())
      for (const item of page) {
        yield `${empty ? "[" : ","}\n${inner}`;
        yield* write(item, inner);
        empty = false;
      }
    yield empty ? "[]" : `\n${pad}]`;
  } else {
    // Quebra de linha dentro de um texto sai escapada; as que sobram são da formatação e ganham o recuo.
    const text = JSON.stringify(value, null, 2);
    if (text !== undefined) yield pad ? text.replaceAll("\n", `\n${pad}`) : text;
  }
}

const CHUNK = 64 * 1024;

/** O documento em pedaços. Uma falha no meio interrompe a resposta: o navegador mostra o erro em vez de guardar um arquivo cortado. */
export function jsonStream(value: unknown, onError?: (err: unknown) => void): ReadableStream<Uint8Array> {
  const parts = write(value, "");
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      let text = "";
      try {
        while (text.length < CHUNK) {
          const next = await parts.next();
          if (next.done) {
            if (text) controller.enqueue(encoder.encode(text));
            return controller.close();
          }
          text += next.value;
        }
      } catch (err) {
        onError?.(err);
        throw err;
      }
      controller.enqueue(encoder.encode(text));
    },
    async cancel() {
      await parts.return(undefined);
    },
  });
}

/** Lista do banco em páginas: primeiro os ids, na ordem da lista, depois as linhas de cada página. O que for apagado no caminho só some. */
export function jsonRows<T extends { id: string }>(ids: () => Promise<{ id: string }[]>, load: (ids: string[]) => Promise<T[]>, size: number): JsonList {
  return new JsonList(async function* () {
    const all = (await ids()).map((r) => r.id);
    for (let i = 0; i < all.length; i += size) {
      const page = all.slice(i, i + size);
      const rows = new Map((await load(page)).map((r) => [r.id, r]));
      yield page.flatMap((id) => rows.get(id) ?? []);
    }
  });
}
