import type { RawEvent } from "../types";

/** O que um conector de feed devolve. */
export interface EventFeedData {
  events: RawEvent[];
  /** A leitura trouxe a lista inteira: o que não veio saiu da fonte. */
  complete: boolean;
}

/** "https://www.site.com/2027/?x=1" → "site.com/2027": identifica a página sem depender do endereço exato. */
export function pagePath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/**
 * Identificação de eventos em fontes sem um código próprio. A data fica de fora de propósito: se a fonte
 * muda o dia, é o mesmo evento com a data alterada, e não um evento novo. Duas edições no mesmo ano, com
 * o mesmo nome, site e cidade, ganham um número pela ordem das datas. A numeração considera também as que
 * já passaram; senão, o número da segunda mudaria no dia seguinte ao da primeira.
 */
export function numberRepeated<T extends { externalId: string; day: string }>(items: T[]): T[] {
  const groups = new Map<string, Map<string, T>>();
  for (const item of items) {
    const group = groups.get(item.externalId) ?? new Map<string, T>();
    // A mesma edição repetida em listas diferentes conta uma vez.
    if (!group.has(item.day)) group.set(item.day, item);
    groups.set(item.externalId, group);
  }
  return [...groups.values()].flatMap((group) =>
    [...group.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((item, i) => (i === 0 ? item : { ...item, externalId: `${item.externalId}#${i + 1}` })),
  );
}

/** Executa tarefas com no máximo `size` ao mesmo tempo, na ordem dada. */
export async function mapLimit<T, R>(items: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}
