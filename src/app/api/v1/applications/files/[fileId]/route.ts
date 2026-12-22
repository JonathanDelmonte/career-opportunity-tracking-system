import { type NextRequest } from "next/server";
import { fileHeaders } from "@/lib/download";
import { logger } from "@/lib/logger";
import { readApplicationFile } from "@/modules/applications/files";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { NotFoundError } from "@/modules/profiles/access";

const IMAGES = new Set(["image/jpeg", "image/png"]);

/** Arquivo guardado com uma candidatura (currículo, carta, anexo ou imagem da página), como foi enviado. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ fileId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  const { fileId } = await ctx.params;
  try {
    const { file, data } = await readApplicationFile(user.id, fileId);
    // Só imagens abrem na tela (a miniatura do envio); o resto é sempre baixado.
    const inline = request.nextUrl.searchParams.get("inline") === "1" && IMAGES.has(file.mimeType);
    if (!inline) await audit({ action: "application.file.download", userId: user.id, profileId: file.profileId, entityType: "application", entityId: file.id, metadata: { kind: file.kind }, ...(await requestMeta()) });
    return new Response(new Uint8Array(data), { headers: fileHeaders({ name: file.name, mimeType: file.mimeType, size: data.length }, { inline }) });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Arquivo não encontrado", { status: 404 });
    logger.error({ err, fileId }, "falha ao ler arquivo de candidatura");
    return new Response("Não foi possível ler o arquivo", { status: 500 });
  }
}
