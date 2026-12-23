"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { bool, fail, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import type { RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { appProblem, removeOAuthApp, saveOAuthApp } from "@/modules/oauth/apps";
import { isOAuthProvider, type OAuthProvider } from "@/modules/oauth/catalog";
import { OAuthError } from "@/modules/oauth/errors";
import { appUrl, beginAuthorization } from "@/modules/oauth/flow";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { calendarPage, CALENDARS } from "./catalog";
import { grantCalendarConsent, hasCalendarConsent } from "./consent";
import { CalendarError, disconnectCalendar, recreateCalendar, setCalendarOptions, syncNow, type CalendarOptions } from "./service";
import { syncProfileCalendars, type SyncResult } from "./sync";

/** Ações da gravação no Google Agenda e no Outlook, por perfil. */

interface Context {
  userId: string;
  profileId: string;
  provider: OAuthProvider;
  meta: RequestMeta;
}

function refresh(provider: OAuthProvider) {
  revalidatePath(calendarPage(provider));
  revalidatePath("/configuracoes/integracoes");
  revalidatePath("/configuracoes/privacidade");
  revalidatePath("/eventos/calendario/configurar");
}

/** Confere a sessão, o dono do perfil e o serviço antes de qualquer ação. */
async function guarded(fd: FormData, work: (ctx: Context) => Promise<FormState>, values?: Record<string, unknown>): Promise<FormState> {
  const user = await requireUser();
  const provider = str(fd, "provider");
  if (!isOAuthProvider(provider)) return fail("Escolha o Google Agenda ou o Outlook.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    return await work({ userId: user.id, profileId: profile.id, provider, meta: await requestMeta() });
  } catch (err) {
    if (err instanceof CalendarError || err instanceof OAuthError || err instanceof NotFoundError) return fail(err.message, undefined, values);
    throw err;
  }
}

const optionsOf = (fd: FormData): CalendarOptions => ({ includeApplications: bool(fd, "includeApplications"), reminders: bool(fd, "reminders") });

// ───────────────────────────── Aplicativo de login ─────────────────────────────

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
      refresh(provider);
      return success("Aplicativo salvo. Falta conectar.");
    },
    values,
  );
}

export async function removeOAuthAppAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(fd, async ({ userId, profileId, provider, meta }) => {
    await removeOAuthApp(userId, profileId, provider, meta);
    refresh(provider);
    return success("Aplicativo removido.");
  });
}

// ───────────────────────────── Conexão ─────────────────────────────

/** Registra a autorização e leva a pessoa à página de login do Google ou da Microsoft. */
export async function connectCalendarAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const options = optionsOf(fd);
  let url = "";
  const state = await guarded(
    fd,
    async ({ userId, profileId, provider, meta }) => {
      if (await minorWithoutGuardian(profileId)) return fail("Falta a autorização do responsável neste perfil.");
      if (!bool(fd, "consent") && !(await hasCalendarConsent(userId, profileId, provider))) return fail("Para continuar, marque a autorização.", { consent: ["Marque para continuar"] }, { ...options });
      // A volta do login cai no endereço público do Farol. Em outro endereço, o pedido se perderia.
      const origin = (await headers()).get("origin");
      if (origin && origin !== new URL(appUrl()).origin) return fail(`Abra o Farol por ${appUrl()} e conecte por lá: é para esse endereço que a conta devolve você.`);
      url = await beginAuthorization(userId, { profileId, provider, purpose: "calendar", options });
      await grantCalendarConsent(userId, profileId, provider, meta);
      return success();
    },
    { ...options },
  );
  if (url) redirect(url);
  return state;
}

function described(provider: OAuthProvider, r: SyncResult): string {
  const { at } = CALENDARS[provider];
  if (r.status === "busy") return "O Farol já está gravando agora.";
  if (r.status === "partial") return `${r.written} ${r.written === 1 ? "compromisso gravado" : "compromissos gravados"}. O resto sai na próxima rodada, em até meia hora.`;
  const parts = [
    r.written ? `${r.written} ${r.written === 1 ? "compromisso gravado" : "compromissos gravados"}` : null,
    r.removed ? `${r.removed} ${r.removed === 1 ? "apagado" : "apagados"}` : null,
    r.refused ? `${r.refused} ${r.refused === 1 ? "recusado" : "recusados"}` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")} ${at}.` : `Tudo em dia ${at}.`;
}

export async function syncCalendarAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(fd, async ({ userId, profileId, provider, meta }) => {
    if (str(fd, "recreate") === "1") await recreateCalendar(userId, profileId, provider, meta);
    const result = await syncNow(userId, profileId, provider);
    refresh(provider);
    return result.error ? fail(result.error) : success(described(provider, result));
  });
}

export async function calendarOptionsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const options = optionsOf(fd);
  return guarded(fd, async ({ userId, profileId, provider, meta }) => {
    await setCalendarOptions(userId, profileId, provider, options, meta);
    refresh(provider);
    after(async () => {
      try {
        await syncProfileCalendars(profileId, { deadline: Date.now() + 45_000 });
      } catch (err) {
        logger.error({ err }, "falha ao gravar nas agendas");
      }
    });
    return success("Salvo. O calendário acompanha em instantes.");
  }, { ...options });
}

/** Desliga e revoga a autorização. Também é o "Revogar" da página de privacidade. */
export async function disconnectCalendarAction(_prev: FormState, fd: FormData): Promise<FormState> {
  return guarded(fd, async ({ userId, profileId, provider, meta }) => {
    const { deleted } = await disconnectCalendar(userId, profileId, provider, { deleteCalendar: bool(fd, "deleteCalendar") }, meta);
    refresh(provider);
    const { label, at } = CALENDARS[provider];
    if (deleted === null) return success(`${label} desconectado. O que já foi gravado continua na sua conta.`);
    return deleted ? success(`${label} desconectado e calendário do Farol apagado.`) : success(`${label} desconectado, mas não deu para apagar o calendário do Farol ${at}. Apague por lá.`);
  });
}
