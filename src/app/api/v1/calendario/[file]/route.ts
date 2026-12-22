import { logger } from "@/lib/logger";
import { readCalendarFeed } from "@/modules/events/subscription";

/**
 * Calendário assinado de um perfil ("/api/v1/calendario/<código>.ics"). O código do endereço é a
 * autorização: o Google Agenda e os demais aplicativos leem sem login. Só devolve compromissos.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// O endereço é secreto: nada dele deve ficar em caches ou em buscadores.
const PRIVATE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

export async function GET(_request: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const plain = (message: string, status: number, headers: Record<string, string> = {}) => new Response(message, { status, headers: { ...PRIVATE, "Content-Type": "text/plain; charset=utf-8", ...headers } });
  try {
    const result = await readCalendarFeed(file.replace(/\.ics$/i, ""));
    if (!result.ok) return plain(result.error, result.status, result.status === 429 ? { "Retry-After": "21600" } : {});
    return new Response(result.body, { headers: { ...PRIVATE, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="farol.ics"' } });
  } catch (err) {
    logger.error({ err }, "falha ao gerar calendário assinado");
    return plain("Falha ao gerar o calendário. O aplicativo tenta de novo depois.", 500);
  }
}
