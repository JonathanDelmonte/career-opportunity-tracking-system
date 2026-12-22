import { logger } from "@/lib/logger";
import { extensionPackage } from "@/modules/applications/extension/package";
import { EXTENSION_VERSION } from "@/modules/applications/extension/protocol";
import { getAuthenticatedUser } from "@/modules/auth/dal";

/** Pacote da extensão, com o endereço deste Farol. Não leva dado nenhum da pessoa. */

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  try {
    return new Response(new Uint8Array(await extensionPackage()), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="farol-extensao-${EXTENSION_VERSION}.zip"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    logger.error({ err }, "falha ao montar o pacote da extensão");
    return new Response("Falha ao montar o pacote", { status: 500 });
  }
}
