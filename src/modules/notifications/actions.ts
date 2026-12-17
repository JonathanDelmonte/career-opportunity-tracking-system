"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/modules/auth/dal";
import { markAllRead, markRead } from "./service";

export async function markNotificationReadAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(fd.get("id") ?? "");
  if (id) await markRead(user.id, id);
  // O contador de não lidas aparece na navegação de todas as páginas.
  revalidatePath("/", "layout");
}

export async function markAllNotificationsReadAction(): Promise<void> {
  const user = await requireUser();
  await markAllRead(user.id);
  revalidatePath("/", "layout");
}
