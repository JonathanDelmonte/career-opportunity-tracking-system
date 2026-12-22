import { decodeEntities } from "@/modules/sources/text";

/**
 * Leitura de dados estruturados (schema.org em JSON-LD) e de metadados de uma página. É a forma mais
 * confiável de ler um anúncio sem depender do layout do site.
 */

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Obj = { [key: string]: Json };

export const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const list = (v: Json | undefined): Json[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
export const text = (v: Json | undefined): string | null => {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  if (isObj(v)) return text(v.name) ?? text(v["@value"]);
  return null;
};

export function typesOf(o: Obj): string[] {
  return list(o["@type"]).map((t) => (typeof t === "string" ? t.replace(/^.*[/#]/, "") : "")).filter(Boolean);
}

/** Todos os objetos de um bloco JSON-LD (inclui @graph e listas). */
export function walk(node: Json, out: Obj[] = [], depth = 0): Obj[] {
  if (depth > 6) return out;
  if (Array.isArray(node)) for (const n of node) walk(n, out, depth + 1);
  else if (isObj(node)) {
    out.push(node);
    if (node["@graph"]) walk(node["@graph"], out, depth + 1);
  }
  return out;
}

export function jsonLdBlocks(html: string): Json[] {
  const blocks: Json[] = [];
  const re = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    const body = (m[1] ?? "").trim().replace(/^<!\[CDATA\[|\]\]>$/g, "");
    if (!body || body.length > 500_000) continue;
    try {
      blocks.push(JSON.parse(body) as Json);
    } catch {
      // Alguns sites deixam quebras de linha cruas dentro das strings.
      try {
        blocks.push(JSON.parse(body.replace(/[\u0000-\u001f]+/g, " ")) as Json);
      } catch {
        /* bloco inválido: ignora */
      }
    }
  }
  return blocks;
}

export function metaContent(html: string, key: string): string | null {
  const re = new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${key}["'][^>]*>`, "i");
  const tag = re.exec(html)?.[0];
  if (!tag) return null;
  const content = /content\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
  return content ? decodeEntities(content[2] ?? content[3] ?? "").trim() || null : null;
}

/** Título da página: og:title ou <title>. */
export function pageTitle(html: string): string | null {
  return metaContent(html, "og:title") ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? null;
}
