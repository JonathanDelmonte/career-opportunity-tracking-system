"use server";

import { revalidatePath } from "next/cache";
import { fail, str, success, type FormState } from "@/lib/forms";
import type { RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { appProblem, removeOAuthApp, saveOAuthApp } from "./apps";
import { isOAuthProvider, type OAuthProvider } from "./catalog";
import { OAuthError } from "./errors";

/** Aplicativo de login de um perfil no Google ou na Microsoft. O mesmo serve às agendas e ao e-mail. */

async function guarded(fd: FormData, work: (ctx: { userId: string; profileId: string; provider: OAuthProvider; meta: RequestMeta }) => Promise<FormState>, values?: Record<string, unknown>): Promise<FormState> {
  const user = await requireUser();
  const provider = str(fd, "provider");
  if (!isOAuthProvider(provider)) return fail("Escolha o Google ou a Microsoft.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const state = await work({ userId: user.id, profileId: profile.id, provider, meta: await requestMeta() });
    // As telas das agendas e a das respostas ficam abaixo desta.
    revalidatePath("/configuracoes/integracoes", "layout");
    return state;
  } catch (err) {
    if (err instanceof OAuthError || err instanceof NotFoundError) return fail(err.message, undefined, values);
    throw err;
  }
}

export async function saveOAuthAppAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const clientId = str(fd, "clientId").slice(0, 300);
  const clientSecret = str(fd, "clientSecret").slice(0, 300);
  // A chave secreta não volta para a tela.
  const values = { clientId };
  return guarded(
    fd,
    async ({ userId, profileId, provider, meta }) => {
      const problem = appProblem(provider, clientId, clientSecret);
      if (problem) return fail(problem.message, { [problem.field]: [problem.message] }, values);
      await saveOAuthApp(userId, profileId, provider, { clientId, clientSecret }, meta);
      return success("Aplicativo salvo. Falta conectar.");
    },
    values,
  );
}

export async function removeOAuthAppAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(fd, async ({ userId, profileId, provider, meta }) => {
    await removeOAuthApp(userId, profileId, provider, meta);
    return success("Aplicativo removido.");
  });
}
