import { type NextRequest } from "next/server";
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
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="farol-dados-${day}.json"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
