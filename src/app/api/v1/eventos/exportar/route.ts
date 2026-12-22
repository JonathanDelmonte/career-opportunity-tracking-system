import { type NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { audit } from "@/modules/audit/audit";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { calendarFile } from "@/modules/events/subscription";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";

/** Baixa um evento ("?perfil=…&evento=…") ou todos os salvos do perfil ("?perfil=…") num arquivo .ics. */

function fileName(name: string): string {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${ascii || "eventos"}.ics`;
}

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  if (!(await hasCurrentPrivacyConsent(user.id))) return new Response("Aceite a política de privacidade para continuar: abra o Farol e entre novamente.", { status: 403 });
  const sp = request.nextUrl.searchParams;
  try {
    const profile = await assertProfileOwner(user.id, sp.get("perfil") ?? "");
    const file = await calendarFile(profile.id, sp.get("evento"));
    await audit({
      action: "calendar.export",
      userId: user.id,
      profileId: profile.id,
      metadata: { events: file.count },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: request.headers.get("user-agent"),
    });
    return new Response(file.body, {
      headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${fileName(file.name)}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch (err) {
    if (err instanceof NotFoundError) return new Response("Não encontrado", { status: 404 });
    logger.error({ err }, "falha ao exportar eventos");
    return new Response("Falha ao gerar o arquivo", { status: 500 });
  }
}
