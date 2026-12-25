import { type NextRequest } from "next/server";
import { jsonStream } from "@/lib/json-stream";
import { logger } from "@/lib/logger";
import { getAuthenticatedUser } from "@/modules/auth/dal";
import { exportAccountData } from "@/modules/account/service";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  const data = await exportAccountData(user.id, {
    ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: request.headers.get("user-agent"),
  });
  const day = new Date().toISOString().slice(0, 10);
  const body = jsonStream(data, (err) => logger.error({ err, userId: user.id }, "falha no meio da exportação da conta"));
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="farol-dados-${day}.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
