import { bearerToken, replyJson } from "@/lib/api";
import { logger } from "@/lib/logger";
import { scriptSearches } from "@/modules/replies/mailboxes";

/** O que o script do Gmail deve procurar: as buscas montadas com as candidaturas do perfil dono do token. */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(request: Request) {
  const token = bearerToken(request);
  if (!token) return replyJson({ error: "Envie o token do Farol no cabeçalho Authorization: Bearer <token>." }, 401);
  try {
    const result = await scriptSearches(token);
    return result.ok ? replyJson({ buscas: result.searches }) : replyJson({ error: result.error }, result.status);
  } catch (err) {
    logger.error({ err }, "falha ao montar as buscas do script");
    return replyJson({ error: "Falha ao montar as buscas. O script tenta de novo na próxima execução." }, 500);
  }
}
