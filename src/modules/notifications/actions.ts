"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/modules/auth/dal";
import { openNotification } from "./open";
import { markAllRead, markRead } from "./service";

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
  const target = await openNotification(user, String(fd.get("id") ?? ""));
  revalidatePath("/", "layout");
  redirect(target);
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(user.id);
  revalidatePath("/", "layout");
}
