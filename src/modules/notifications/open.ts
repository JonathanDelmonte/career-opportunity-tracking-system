import "server-only";
import { followProfile } from "@/modules/profiles/profile-service";
import { getNotification, markRead } from "./service";

/** Marca o aviso como lido, passa para o perfil dele e devolve a página do assunto. */
export async function openNotification(user: { id: string; activeProfileId: string | null }, id: string): Promise<string> {
  const n = await getNotification(user.id, id);
  if (n) await markRead(user.id, n.id);
  if (!n?.link?.startsWith("/") || n.link.startsWith("//")) return "/notificacoes";
  // O perfil pode ter sido excluído depois do aviso: aí o link abre no perfil em uso.
  if (n.profileId && n.profileId !== user.activeProfileId) await followProfile(user.id, n.profileId).catch(() => {});
  return n.link;
}
