import { after, NextResponse, type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { CalendarError, linkCalendar, type CalendarOptions } from "@/modules/calendars/service";
import { calendarPage } from "@/modules/calendars/catalog";
import { hasCalendarConsent } from "@/modules/calendars/consent";
import { syncCalendar } from "@/modules/calendars/sync";
import type { ReturnCode } from "@/modules/oauth/return-codes";
import { isOAuthProvider } from "@/modules/oauth/catalog";
import { OAuthError } from "@/modules/oauth/errors";
import { appUrl, finishAuthorization, purposeOf, takeAttempt } from "@/modules/oauth/flow";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { REPLIES_PAGE } from "@/modules/replies/catalog";
import { hasMailboxConsent } from "@/modules/replies/consent";
import { linkOutlook } from "@/modules/replies/mailboxes";
import { readMailbox } from "@/modules/replies/reader";

/**
 * Volta do login do Google ou da Microsoft. Só conclui um pedido começado neste navegador, pela mesma conta do
 * Farol, há menos de dez minutos. O resultado vai para a tela como um código: nada do endereço é repetido lá.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: NextRequest, ctx: { params: Promise<{ provedor: string }> }) {
  const { provedor: provider } = await ctx.params;
  if (!isOAuthProvider(provider)) return new Response("Não encontrado", { status: 404 });
  const sp = request.nextUrl.searchParams;
  const page = purposeOf(sp.get("state")) === "mailbox" ? REPLIES_PAGE : calendarPage(provider);
  const go = (path: string) => NextResponse.redirect(`${appUrl()}${path}`, { status: 303, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  const back = (code: ReturnCode) => go(`${page}?volta=${code}`);

  const user = await getAuthenticatedUser();
  if (!user) return go(`/entrar?next=${encodeURIComponent(page)}`);
  // A própria tela leva ao aceite da política.
  if (!(await hasCurrentPrivacyConsent(user.id))) return go(page);
  try {
    const attempt = await takeAttempt<unknown>(user.id, provider, sp.get("state"));
    const mailbox = attempt.purpose === "mailbox";
    if (sp.get("error")) return back(sp.get("error") === "access_denied" ? "negada" : "recusada");
    const profile = await assertProfileOwner(user.id, attempt.profileId);
    // Entre a ida e a volta, a pessoa pode ter revogado a autorização em outra aba.
    const consented = await (mailbox ? hasMailboxConsent : hasCalendarConsent)(user.id, profile.id, provider);
    if (!consented || (await minorWithoutGuardian(profile.id))) return back("vencida");
    const grant = await finishAuthorization(attempt, sp.get("code") ?? "");
    const meta = { ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null, userAgent: request.headers.get("user-agent") };
    const mailboxId = mailbox ? await linkOutlook(user.id, grant, meta) : null;
    if (!mailbox) await linkCalendar(user.id, grant, attempt.options as CalendarOptions, meta);
    after(async () => {
      try {
        const deadline = Date.now() + 45_000;
        await (mailboxId ? readMailbox(mailboxId, { deadline }) : syncCalendar(grant.id, { deadline }));
      } catch (err) {
        logger.error({ err }, "falha na primeira passagem pela conta ligada");
      }
    });
    return back("conectada");
  } catch (err) {
    if (err instanceof OAuthError) return back(({ attempt: "vencida", scope: "permissao", app: "aplicativo", expired: "vencida", retry: "falhou" } as const)[err.kind]);
    if (err instanceof NotFoundError || err instanceof CalendarError) return back("vencida");
    logger.error({ err }, "falha na volta do login externo");
    return back("falhou");
  }
}
