import { prisma } from "@/lib/db";

// Verificação de saúde para o provedor de hospedagem e monitoramento. Não expõe versões,
// configuração nem dados: só se a aplicação responde e alcança o banco.
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok", database: "ok", latencyMs: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "degraded", database: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
