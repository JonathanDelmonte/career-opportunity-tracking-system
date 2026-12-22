"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { bool, echoValues, fail, invalid, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { automationSchema, limitsSchema, pauseSending, readAutomationForm, readLimitsForm, resumeSending, saveAutomation, saveLimits } from "./configure";
import { APPLICATION_CONSENTS, isApplicationConsent, revokeApplicationConsent } from "./consent";
import { connectEmailSender, createEmailSender, removeEmailSender, sendDueEmails, sendTestEmail } from "./email/service";
import { ApplicationError } from "./errors";
import { connectExtension, disconnectExtension } from "./extension/connections";

/** Limites, modo automático, extensão e envio pelo Gmail. */

const LIMITS_PATH = "/configuracoes/automacao";
const EXTENSION_PATH = "/configuracoes/integracoes/extensao";
const EMAIL_PATH = "/configuracoes/integracoes/gmail";

function handled(err: unknown, values?: Record<string, unknown>): FormState<never> {
  if (err instanceof NotFoundError || err instanceof ApplicationError) return fail(err.message, undefined, values);
  logger.error({ err }, "falha em configuração de candidaturas");
  return fail("Algo deu errado por aqui. Tente de novo.", undefined, values);
}

function refresh(...paths: string[]) {
  for (const p of paths) revalidatePath(p);
  revalidatePath("/candidaturas", "layout");
  revalidatePath("/painel");
}

// ───── Limites ─────

export async function saveLimitsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readLimitsForm(fd);
  const values = echoValues({ ...raw, windowStart: str(fd, "windowStart"), windowEnd: str(fd, "windowEnd") }, [], fd);
  const parsed = limitsSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await saveLimits(user.id, profile.id, parsed.data, await requestMeta());
    refresh(LIMITS_PATH);
    return success("Limites salvos.");
  } catch (err) {
    return handled(err, values);
  }
}

export async function pauseSendingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await pauseSending(user.id, profile.id, await requestMeta());
    refresh(LIMITS_PATH);
    return success("Envios em pausa. Nada sai pelo Farol até você retomar.");
  } catch (err) {
    return handled(err);
  }
}

export async function resumeSendingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const meta = await requestMeta();
    await resumeSending(user.id, profile.id, meta);
    after(async () => {
      try {
        await sendDueEmails({ deadline: Date.now() + 280_000, meta, profileId: profile.id });
      } catch (err) {
        logger.error({ err, profileId: profile.id }, "falha ao retomar e-mails aprovados");
      }
    });
    refresh(LIMITS_PATH);
    return success("Envios retomados.");
  } catch (err) {
    return handled(err);
  }
}

// ───── Modo automático ─────

export async function saveAutomationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = readAutomationForm(fd);
  const values = echoValues({ ...raw, ...raw.criteria, consent: bool(fd, "consent") }, [], fd);
  const parsed = automationSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, values);
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const returned = await saveAutomation(user.id, profile.id, parsed.data, { consent: bool(fd, "consent") }, await requestMeta());
    refresh(LIMITS_PATH);
    const left = returned === 1 ? " 1 e-mail que ia sair sem confirmação voltou a esperar a sua aprovação." : returned ? ` ${returned} e-mails que iam sair sem confirmação voltaram a esperar a sua aprovação.` : "";
    const saved = !parsed.data.enabled
      ? "Modo automático desligado. Os critérios ficaram salvos."
      : parsed.data.sendEmail
        ? "Modo automático ligado. Os e-mails dentro dos seus critérios saem sem confirmação; o resto espera a sua aprovação."
        : "Modo automático ligado. As candidaturas preparadas esperam a sua aprovação.";
    return success(saved + left);
  } catch (err) {
    return handled(err, values);
  }
}

/** Revoga uma das autorizações desta fase e desfaz na hora o que dependia dela. */
export async function revokeApplicationConsentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const kind = str(fd, "kind");
  if (!isApplicationConsent(kind)) return fail("Autorização desconhecida.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await revokeApplicationConsent(user.id, profile.id, kind, await requestMeta());
    refresh(LIMITS_PATH, EXTENSION_PATH, EMAIL_PATH, "/configuracoes/integracoes", "/configuracoes/privacidade");
    return success(`Autorização revogada: ${APPLICATION_CONSENTS[kind].label.toLowerCase()}.`);
  } catch (err) {
    return handled(err);
  }
}

// ───── Extensão do navegador ─────

/** Conecta este navegador. O código volta só agora, para a página entregar à extensão. */
export async function connectExtensionAction(_prev: FormState<{ token: string }>, fd: FormData): Promise<FormState<{ token: string }>> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const token = await connectExtension(user.id, profile.id, { consent: bool(fd, "consent") }, await requestMeta());
    refresh(EXTENSION_PATH, "/configuracoes/integracoes", "/configuracoes/privacidade");
    return success("Código criado para este navegador.", { token });
  } catch (err) {
    return handled(err);
  }
}

export async function disconnectExtensionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const done = await disconnectExtension(user.id, str(fd, "_connectionId"), await requestMeta());
    refresh(EXTENSION_PATH, "/configuracoes/integracoes");
    return done ? success("Navegador desconectado: o código dele não vale mais.") : fail("Esta conexão não existe mais.");
  } catch (err) {
    return handled(err);
  }
}

// ───── Envio pelo Gmail ─────

/** Gera o script com um segredo novo. O texto aparece só agora; o script anterior deixa de valer. */
export async function createEmailSenderAction(_prev: FormState<{ script: string }>, fd: FormData): Promise<FormState<{ script: string }>> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const script = await createEmailSender(user.id, profile.id, { consent: bool(fd, "consent") }, await requestMeta());
    refresh(EMAIL_PATH, "/configuracoes/integracoes", "/configuracoes/privacidade");
    return success("Script pronto: copie agora, ele não aparece de novo.", { script });
  } catch (err) {
    return handled(err);
  }
}

export async function connectEmailSenderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const url = str(fd, "url");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const { remaining } = await connectEmailSender(user.id, profile.id, url, await requestMeta());
    refresh(EMAIL_PATH, "/configuracoes/integracoes");
    return success(`Conectado: o seu script respondeu.${remaining === null ? "" : ` Hoje a sua conta do Google ainda pode enviar para ${remaining} destinatários.`}`);
  } catch (err) {
    // A falha também fica registrada na conexão: a página mostra o motivo.
    revalidatePath(EMAIL_PATH);
    return handled(err, { url });
  }
}

export async function testEmailSenderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const to = await sendTestEmail(user.id, profile.id, await requestMeta());
    refresh(EMAIL_PATH);
    return success(`Teste enviado para ${to}. Confira a caixa de entrada.`);
  } catch (err) {
    return handled(err);
  }
}

export async function removeEmailSenderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    await removeEmailSender(user.id, profile.id, await requestMeta());
    refresh(EMAIL_PATH, "/configuracoes/integracoes", "/configuracoes/privacidade");
    return success("Envio pelo Gmail desligado. Os e-mails que esperavam na fila foram cancelados.");
  } catch (err) {
    return handled(err);
  }
}
