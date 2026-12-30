import { z } from "zod";
import { bearerToken, readBody, replyJson } from "@/lib/api";
import { logger } from "@/lib/logger";
import { ALERT_HTML_MAX, ALERT_TEXT_MAX } from "@/modules/alerts/parse";
import { ingestAlertEmail } from "@/modules/alerts/service";

/**
 * Recebe um e-mail de alerta de vagas enviado pelo script do Google da pessoa
 * ("Authorization: Bearer <token do perfil>"). O e-mail é lido em memória e descartado:
 * só as vagas extraídas são gravadas. A resposta não devolve nada do e-mail.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Corpo máximo aceito (HTML + texto em JSON). Alertas reais têm algumas centenas de KB. */
const BODY_MAX = 2_500_000;

const payloadSchema = z.object({
  html: z.string().nullish(),
  texto: z.string().nullish(),
  versao: z.number().int().min(1).max(999).nullish(),
});

export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) return replyJson({ error: "Envie o token do Farol no cabeçalho Authorization: Bearer <token>." }, 401);
  const body = await readBody(request, BODY_MAX);
  if (body.tooBig) return replyJson({ error: "E-mail grande demais." }, 413);
  if (body.json === undefined) return replyJson({ error: "Formato inválido: envie JSON." }, 400);
  const parsed = payloadSchema.safeParse(body.json);
  if (!parsed.success) return replyJson({ error: "Formato inválido: envie { html, texto }." }, 400);

  try {
    const result = await ingestAlertEmail(token, {
      html: parsed.data.html?.slice(0, ALERT_HTML_MAX) ?? null,
      texto: parsed.data.texto?.slice(0, ALERT_TEXT_MAX) ?? null,
      versao: parsed.data.versao,
    });
    if (!result.ok) return replyJson({ error: result.error }, result.status);
    return replyJson({ ok: true, vagas: result.found, novas: result.created });
  } catch (err) {
    logger.error({ err }, "falha ao receber alerta por e-mail");
    return replyJson({ error: "Falha ao processar o alerta. O script tenta de novo na próxima execução." }, 500);
  }
}
