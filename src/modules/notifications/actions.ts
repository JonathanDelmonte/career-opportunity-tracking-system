"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/modules/auth/dal";
import { followProfile } from "@/modules/profiles/profile-service";
import { getNotification, markAllRead, markRead } from "./service";

export async function markNotificationReadAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (id) await markRead(user.id, id);
  // O contador de não lidas aparece na navegação de todas as páginas.
  revalidatePath("/", "layout");
}

/** Abre o assunto do aviso no perfil a que ele se refere: a mesma página muda conforme o perfil em uso. */
export async function openNotificationAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const n = await getNotification(user.id, String(fd.get("id") ?? ""));
  if (!n?.link?.startsWith("/") || n.link.startsWith("//")) redirect("/notificacoes");
  await markRead(user.id, n.id);
  // O perfil pode ter sido excluído depois do aviso: aí o link abre no perfil em uso.
  if (n.profileId && n.profileId !== user.activeProfileId) await followProfile(user.id, n.profileId).catch(() => {});
  revalidatePath("/", "layout");
  redirect(n.link);
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(user.id);
  revalidatePath("/", "layout");
}
