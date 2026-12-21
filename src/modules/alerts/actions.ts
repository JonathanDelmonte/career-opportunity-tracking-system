"use server";

import { revalidatePath } from "next/cache";
import { bool, fail, str, success, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/dal";
import { requestMeta } from "@/modules/audit/request-meta";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { AlertError, createAlertToken, revokeEmailAlerts } from "./service";

function refresh() {
  revalidatePath("/configuracoes/integracoes", "layout");
  revalidatePath("/configuracoes/privacidade");
}

/** Gera (ou troca) o token do perfil. O token volta só nesta resposta, para montar o script. */
export async function createAlertTokenAction(_prev: FormState<{ token: string }>, fd: FormData): Promise<FormState<{ token: string }>> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const token = await createAlertToken(user.id, profile.id, { consent: bool(fd, "consent"), meta: await requestMeta() });
    refresh();
    return success("Token gerado. Copie o script agora: o token não aparece de novo.", { token });
  } catch (err) {
    if (err instanceof AlertError || err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
}

export async function revokeEmailAlertsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const changed = await revokeEmailAlerts(user.id, profile.id, await requestMeta());
    refresh();
    return success(changed ? "Alertas por e-mail desativados. O script deste perfil passa a ser recusado." : "Os alertas por e-mail já estavam desativados.");
  } catch (err) {
    if (err instanceof NotFoundError) return fail(err.message);
    throw err;
  }
}
