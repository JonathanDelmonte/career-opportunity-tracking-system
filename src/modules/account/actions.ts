"use server";

import { redirect } from "next/navigation";
import { fail, str, type FormState } from "@/lib/forms";
import { requestMeta } from "@/modules/audit/request-meta";
import { clearSessionCookie, requireUser } from "@/modules/auth/dal";
import { deleteAccount } from "./service";

export async function deleteAccountAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const r = await deleteAccount(user.id, String(fd.get("password") ?? ""), str(fd, "confirmation"), await requestMeta());
  if (!r.ok) return fail(r.error, r.field ? { [r.field]: [r.error] } : undefined);
  await clearSessionCookie();
  redirect("/entrar?conta=excluida");
}
