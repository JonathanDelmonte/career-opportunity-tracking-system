import { redirect } from "next/navigation";
import { requireUser } from "@/modules/auth/dal";
import { openNotification } from "@/modules/notifications/open";

/** Destino do toque num aviso recebido fora do Farol: marca como lido e abre o assunto no perfil certo. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  redirect(await openNotification(user, (await params).id));
}
