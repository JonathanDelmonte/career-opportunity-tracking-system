import { logger } from "@/lib/logger";
import { AiAccessError, AiTaskError } from "@/modules/ai/errors";
import { ApplicationError } from "@/modules/applications/errors";
import { ExtensionError, handlers } from "@/modules/applications/extension/api";
import { extensionSession, type ExtensionSession } from "@/modules/applications/extension/connections";
import { isExtensionAction, REQUEST_MAX, requests } from "@/modules/applications/extension/protocol";
import { requestMeta } from "@/modules/audit/request-meta";
import { LinkError } from "@/modules/opportunities/link";
import { NotFoundError } from "@/modules/profiles/access";
import { consumeUsage } from "@/modules/search/usage";

/**
 * Porta da extensão do navegador ("Authorization: Bearer <código de conexão>"). O código vale para um
 * perfil só e deixa de valer na hora em que a pessoa desconecta o navegador ou revoga a autorização.
 */

export const dynamic = "force-dynamic";
/** A ação "ia" espera os rascunhos ficarem prontos. */
export const maxDuration = 300;

const CALLS_PER_DAY = 4_000;

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

export async function POST(request: Request, { params }: { params: Promise<{ acao: string }> }) {
  const { acao } = await params;
  if (!isExtensionAction(acao)) return json({ error: "Ação desconhecida. Atualize a extensão do Farol.", code: "update" }, 404);

  const token = /^Bearer\s+(\S{10,200})$/i.exec((request.headers.get("authorization") ?? "").trim())?.[1];
  if (!token) return json({ error: "Conecte a extensão ao Farol.", code: "disconnected" }, 401);
  const auth = await extensionSession(token, await requestMeta(), request.headers.get("x-farol-extension"));
  if (!auth.ok) return json({ error: auth.error, code: auth.code }, auth.status);
  if (!(await consumeUsage({ scope: `extension:${auth.session.connectionId}`, limit: CALLS_PER_DAY })))
    return json({ error: "Muitos pedidos deste navegador hoje. Tente de novo amanhã.", code: "limit" }, 429);

  if (Number(request.headers.get("content-length") ?? 0) > REQUEST_MAX) return json({ error: "Pedido grande demais.", code: "too_large" }, 413);
  const raw = await request.text();
  if (raw.length > REQUEST_MAX) return json({ error: "Pedido grande demais.", code: "too_large" }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw || "{}");
  } catch {
    return json({ error: "Pedido inválido.", code: "invalid" }, 400);
  }
  const parsed = requests[acao].safeParse(body);
  if (!parsed.success) return json({ error: "Pedido inválido. Atualize a extensão do Farol.", code: "invalid" }, 400);

  try {
    // O esquema de cada ação garante o tipo que o atendente dela espera.
    const handle = handlers[acao] as (session: ExtensionSession, input: unknown) => Promise<object>;
    return json(await handle(auth.session, parsed.data));
  } catch (err) {
    if (err instanceof ExtensionError) return json({ error: err.message, code: err.code }, err.status);
    if (err instanceof ApplicationError) return json({ error: err.message, code: err.code }, 409);
    if (err instanceof LinkError) return json({ error: err.message, code: err.field }, 422);
    if (err instanceof AiAccessError || err instanceof AiTaskError) return json({ error: err.message, code: "ai" }, 409);
    if (err instanceof NotFoundError) return json({ error: err.message, code: "not_found" }, 404);
    logger.error({ err, acao }, "falha ao atender a extensão");
    return json({ error: "O Farol não conseguiu atender agora. Tente de novo.", code: "error" }, 500);
  }
}
