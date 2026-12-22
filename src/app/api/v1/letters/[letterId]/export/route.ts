import { fileHeaders } from "@/lib/download";
import { logger } from "@/lib/logger";
import { letterDocument } from "@/modules/applications/freeze";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { renderLetterPdf } from "@/modules/resumes/render-letter";

/** Carta de apresentação em PDF, com o contato do perfil no topo. */
export async function GET(_request: Request, ctx: { params: Promise<{ letterId: string }> }) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  if (!(await hasCurrentPrivacyConsent(user.id)))
    return new Response("Aceite a política de privacidade para continuar: abra o Farol e entre novamente.", { status: 403 });
  const { letterId } = await ctx.params;
  try {
    const letter = await letterDocument(user.id, letterId);
    if (!letter) return new Response("Carta não encontrada", { status: 404 });
    const data = await renderLetterPdf(letter.document);
    await audit({ action: "ai.letter.export", userId: user.id, profileId: letter.profileId, entityType: "letter", entityId: letterId, ...(await requestMeta()) });
    return new Response(new Uint8Array(data), { headers: fileHeaders({ name: letter.fileName, mimeType: "application/pdf", size: data.length }) });
  } catch (err) {
    logger.error({ err, letterId }, "falha ao gerar PDF da carta");
    return new Response("Falha ao gerar o arquivo", { status: 500 });
  }
}
