import { z } from "zod";
import { bearerToken, readBody, replyJson } from "@/lib/api";
import { logger } from "@/lib/logger";
import { receiveFromScript, type ScriptMessage } from "@/modules/replies/mailboxes";
import { SCRIPT_BATCH, SCRIPT_TEXT_MAX } from "@/modules/replies/script";

/**
 * Recebe as mensagens que o script do Gmail da pessoa achou ("Authorization: Bearer <token do perfil>"). O que
 * não for resposta a uma candidatura é descartado sem ser guardado. A resposta só traz contagens.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Vinte mensagens com o texto no limite, já com folga para os acentos em JSON. */
const BODY_MAX = 900_000;

const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? "").slice(0, max));

const messageSchema = z.object({
  id: z.string().min(1).max(200),
  conversa: text(200),
  de: text(1_000),
  responderPara: text(1_000),
  assunto: text(1_000),
  data: z.number().finite(),
  autenticacao: text(2_000),
  spam: z.boolean().nullish().transform(Boolean),
  texto: text(SCRIPT_TEXT_MAX),
});

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return replyJson({ error: "Envie o token do Farol no cabeçalho Authorization: Bearer <token>." }, 401);
  const body = await readBody(request, BODY_MAX);
  if (body.tooBig) return replyJson({ error: "Envio grande demais." }, 413);
  const list = z.object({ mensagens: z.array(z.unknown()).max(SCRIPT_BATCH) }).safeParse(body.json);
  if (!list.success) return replyJson({ error: `Formato inválido: envie { mensagens: [...] }, com até ${SCRIPT_BATCH} por vez.` }, 400);
  // Uma mensagem estranha não impede as outras: sem isso, o script tentaria a mesma para sempre.
  const messages = list.data.mensagens.map((m) => messageSchema.safeParse(m).data).filter((m): m is ScriptMessage => m !== undefined);
  try {
    const result = await receiveFromScript(token, messages);
    return result.ok ? replyJson({ ok: true, conferidas: result.checked, reconhecidas: result.recognized }) : replyJson({ error: result.error }, result.status);
  } catch (err) {
    logger.error({ err }, "falha ao receber mensagens do script");
    return replyJson({ error: "Falha ao conferir as mensagens. O script tenta de novo na próxima execução." }, 500);
  }
}
