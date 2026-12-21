import { z } from "zod";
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
});

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const token = /^Bearer\s+(\S{10,200})$/i.exec(header.trim())?.[1];
  if (!token) return json({ error: "Envie o token do Farol no cabeçalho Authorization: Bearer <token>." }, 401);

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > BODY_MAX) return json({ error: "E-mail grande demais." }, 413);
  const raw = await request.text();
  if (raw.length > BODY_MAX) return json({ error: "E-mail grande demais." }, 413);

  let parsed: z.infer<typeof payloadSchema>;
  try {
    const result = payloadSchema.safeParse(JSON.parse(raw));
    if (!result.success) return json({ error: "Formato inválido: envie { html, texto }." }, 400);
    parsed = result.data;
  } catch {
    return json({ error: "Formato inválido: envie JSON." }, 400);
  }

  try {
    const result = await ingestAlertEmail(token, {
      html: parsed.html?.slice(0, ALERT_HTML_MAX) ?? null,
      texto: parsed.texto?.slice(0, ALERT_TEXT_MAX) ?? null,
    });
    if (!result.ok) return json({ error: result.error }, result.status);
    return json({ ok: true, vagas: result.found, novas: result.created });
  } catch (err) {
    logger.error({ err }, "falha ao receber alerta por e-mail");
    return json({ error: "Falha ao processar o alerta. O script tenta de novo na próxima execução." }, 500);
  }
}
