import { type NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";
import { readDocument } from "@/modules/documents/service";
import { logger } from "@/lib/logger";

function asciiName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100) || "documento";
}

/** Download de um documento do usuário (descriptografado sob demanda, sempre como anexo). */
export async function GET(request: NextRequest, ctx: { params: Promise<{ documentId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  const { documentId } = await ctx.params;
  const meta = {
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: request.headers.get("user-agent"),
  };
  try {
    const { doc, data } = await readDocument(user.id, documentId, meta);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Length": String(data.length),
        "Content-Disposition": `attachment; filename="${asciiName(doc.name)}"; filename*=UTF-8''${encodeURIComponent(doc.name)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Documento não encontrado", { status: 404 });
    logger.error({ err, documentId }, "falha ao ler documento");
    return new Response("Não foi possível ler o documento", { status: 500 });
  }
}
