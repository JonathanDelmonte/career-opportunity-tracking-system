/** Buscas que moram no endereço da página: dá para guardar, compartilhar e voltar. */

export type SearchParams = Record<string, string | string[] | undefined>;

export const one = (sp: SearchParams, key: string): string => {
  const v = sp[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
};

/** Repetido no endereço, ou numa linha só separado por ";" (vírgula faz parte de "Juiz de Fora, MG"). */
export const many = (sp: SearchParams, key: string, max: number, length = 80): string[] => {
  const v = sp[key];
  const all = (Array.isArray(v) ? v : [v ?? ""]).flatMap((x) => x.split(/[;\n]/)).map((x) => x.replace(/\s+/g, " ").trim().slice(0, length));
  return [...new Set(all.filter(Boolean))].slice(0, max);
};

/** "1" no endereço; "on" quando o formulário é enviado sem JavaScript. */
export const flag = (sp: SearchParams, key: string) => ["1", "on"].includes(one(sp, key));

export const pageNumber = (sp: SearchParams, key = "p") => {
  const page = Number(one(sp, key));
  return Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1;
};

/** Monta o endereço. O ";" fica codificado (%3B): solto, o Next corta o endereço ali quando uma ação redireciona. */
export function withParams(path: string, params: URLSearchParams): string {
  const qs = params.toString().replace(/%2C/g, ",");
  return qs ? `${path}?${qs}` : path;
}

/** Os parâmetros de um endereço, no formato que as páginas recebem. */
export function paramsOf(href: string): SearchParams {
  const out: Record<string, string[]> = {};
  for (const [key, value] of new URL(href.slice(0, 6000), "http://farol").searchParams) (out[key] ??= []).push(value);
  return out;
}

/** Nomes curtos, em português, para os valores de uma lista: `INTERNSHIP` ↔ "estagio". */
export function slugsFor<K extends string>(slugs: Record<K, string>) {
  const back = new Map(Object.entries(slugs).map(([key, slug]) => [slug as string, key as K]));
  return { slug: (key: K): string => slugs[key], fromSlug: (slug: string): K | undefined => back.get(slug) };
}
