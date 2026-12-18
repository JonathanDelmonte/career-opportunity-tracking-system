"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { fail, success, str, bool, type FormState } from "@/lib/forms";
import { safeNext } from "@/lib/safe-next";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { clearSessionCookie, getSession, requireSession, requireUser, setSessionCookie } from "./dal";
import { acceptPrivacyPolicy } from "./consent";
import { invalidateSession, invalidateUserSessions } from "./session-store";
import {
  beginTotpEnrollment,
  changePassword,
  confirmTotpEnrollment,
  disableTotp,
  loginUser,
  registerUser,
  verifySecondFactor,
} from "./service";

export async function signupAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const name = str(fd, "name");
  const email = str(fd, "email");
  const inviteCode = str(fd, "inviteCode");
  const r = await registerUser(
    { name, email, inviteCode, password: String(fd.get("password") ?? ""), acceptPrivacy: bool(fd, "acceptPrivacy") },
    meta,
  );
  if (!r.ok) return fail(r.error, r.fieldErrors, { name, email, inviteCode });
  await setSessionCookie(r.token, r.expiresAt);
  redirect("/perfis/novo?boas-vindas=1");
}

/** Aceite da política no primeiro acesso (contas criadas pelo administrador) ou após uma nova versão. */
export async function acceptPrivacyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  if (!bool(fd, "accept")) return fail("Para continuar, confirme que leu e aceita a política de privacidade.", { accept: ["Obrigatório"] });
  await acceptPrivacyPolicy(user.id, await requestMeta());
  revalidatePath("/", "layout");
  redirect(safeNext(str(fd, "next")));
}

export async function loginAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const meta = await requestMeta();
  const email = str(fd, "email");
  const r = await loginUser({ email, password: String(fd.get("password") ?? "") }, meta);
  if (!r.ok) return fail(r.error, r.fieldErrors, { email });
  await setSessionCookie(r.token, r.expiresAt);
  const next = safeNext(str(fd, "next"));
  redirect(r.twoFactorPending ? `/entrar/verificacao?next=${encodeURIComponent(next)}` : next);
}

export async function verifySecondFactorAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await getSession();
  if (!session) redirect("/entrar");
  const meta = await requestMeta();
  const r = await verifySecondFactor(session.id, str(fd, "code"), meta);
  if (!r.ok) return fail(r.error);
  redirect(safeNext(str(fd, "next")));
}

export async function logoutAction(): Promise<void> {
  const session = await getSession();
  if (session) {
    await invalidateSession(session.id);
    await audit({ action: "auth.logout", userId: session.user.id, ...(await requestMeta()) });
  }
  await clearSessionCookie();
  redirect("/entrar");
}

export async function changePasswordAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const r = await changePassword(
    session.user.id,
    { current: String(fd.get("current") ?? ""), next: String(fd.get("next") ?? ""), confirm: String(fd.get("confirm") ?? "") },
    session.id,
    await requestMeta(),
  );
  if (!r.ok) return fail(r.error, r.fieldErrors);
  revalidatePath("/configuracoes/seguranca");
  return success(r.revoked > 0 ? `Senha alterada. ${r.revoked} outra(s) sessão(ões) encerrada(s).` : "Senha alterada.");
}

export async function revokeSessionAction(fd: FormData): Promise<void> {
  const session = await requireSession();
  const id = str(fd, "sessionId");
  const target = await prisma.session.findFirst({ where: { id, userId: session.user.id } });
  if (target) {
    await invalidateSession(target.id);
    await audit({ action: "auth.session.revoke", userId: session.user.id, ...(await requestMeta()) });
  }
  if (id === session.id) {
    await clearSessionCookie();
    redirect("/entrar");
  }
  revalidatePath("/configuracoes/seguranca");
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const session = await requireSession();
  const n = await invalidateUserSessions(session.user.id, session.id);
  await audit({ action: "auth.session.revoke_others", userId: session.user.id, ...(await requestMeta()), metadata: { count: n } });
  revalidatePath("/configuracoes/seguranca");
}

export async function startTotpAction(_prev: FormState): Promise<FormState<{ secret: string; qrDataUrl: string }>> {
  const session = await requireSession();
  if (session.user.totpEnabled) return fail("A verificação em duas etapas já está ativa.");
  const { secret, qrDataUrl } = await beginTotpEnrollment(session.user.id);
  return success(undefined, { secret, qrDataUrl });
}

export async function confirmTotpAction(_prev: FormState, fd: FormData): Promise<FormState<{ recoveryCodes: string[] }>> {
  const session = await requireSession();
  const r = await confirmTotpEnrollment(session.user.id, str(fd, "code"), await requestMeta());
  if (!r.ok) return fail(r.error);
  revalidatePath("/configuracoes/seguranca");
  return success("Verificação em duas etapas ativada.", { recoveryCodes: r.recoveryCodes });
}

export async function disableTotpAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const r = await disableTotp(session.user.id, String(fd.get("password") ?? ""), await requestMeta());
  if (!r.ok) return fail(r.error);
  revalidatePath("/configuracoes/seguranca");
  return success("Verificação em duas etapas desativada.");
}
