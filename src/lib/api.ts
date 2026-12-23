/** Peças comuns das rotas chamadas por programas, com "Authorization: Bearer <token>". */

export const bearerToken = (request: Request): string | null => /^Bearer\s+(\S{10,200})$/i.exec((request.headers.get("authorization") ?? "").trim())?.[1] ?? null;

export const replyJson = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Corpo em JSON, sem ler mais do que o combinado. `json` fica indefinido quando não é JSON. */
export async function readBody(request: Request, max: number): Promise<{ tooBig: boolean; json?: unknown }> {
  if (Number(request.headers.get("content-length") ?? 0) > max) return { tooBig: true };
  const raw = await request.text();
  if (raw.length > max) return { tooBig: true };
  try {
    return { tooBig: false, json: JSON.parse(raw) };
  } catch {
    return { tooBig: false };
  }
}
