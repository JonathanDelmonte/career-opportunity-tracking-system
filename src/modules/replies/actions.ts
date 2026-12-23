"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { bool, fail, str, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { parseLocalInput } from "@/lib/timezone";
import { pluralize } from "@/lib/utils";
import { ApplicationError } from "@/modules/applications/errors";
import { applicationSettings } from "@/modules/applications/settings";
import { isStage, STAGE_LABELS } from "@/modules/applications/stages";
import type { RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { isOAuthProvider } from "@/modules/oauth/catalog";
import { OAuthError } from "@/modules/oauth/errors";
import { appUrl, beginAuthorization } from "@/modules/oauth/flow";
import { minorWithoutGuardian } from "@/modules/operations/guardian";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { REPLIES_PAGE, SOURCE_LABELS } from "./catalog";
import { grantMailboxConsent, hasMailboxConsent } from "./consent";
import { createReplyToken, disconnectMailbox, mailboxIdOf } from "./mailboxes";
import { readMailbox } from "./reader";
import { addPastedReply, confirmReceipts, confirmReply, dismissReply, eraseReply } from "./service";

/** Ações das respostas das empresas: conferir as mensagens e ligar ou desligar a caixa de e-mail de um perfil. */

function handled(err: unknown, values?: Record<string, unknown>): FormState<never> {
  if (err instanceof ApplicationError || err instanceof OAuthError || err instanceof NotFoundError) return fail(err.message, undefined, values);
  logger.error({ err }, "falha em ação de resposta de empresa");
  return fail("Algo deu errado por aqui. Tente de novo.", undefined, values);
}

function refreshReplies() {
  revalidatePath("/candidaturas", "layout");
  revalidatePath("/painel");
}

function refreshMailbox() {
  revalidatePath(REPLIES_PAGE);
  revalidatePath("/configuracoes/integracoes");
  revalidatePath("/configuracoes/privacidade");
}

// ───────────────────────────── Conferir ─────────────────────────────

/** A pessoa confirmou que a mensagem é desta candidatura, com a etapa e a entrevista que ela escolheu. */
export async function confirmReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = { applicationId: str(fd, "applicationId"), stage: str(fd, "stage"), sentAt: str(fd, "sentAt"), interview: bool(fd, "interview"), when: str(fd, "when"), place: str(fd, "place").slice(0, 300) };
  try {
    if (!raw.applicationId) return fail("Escolha a candidatura.", { applicationId: ["Escolha uma"] }, raw);
    if (raw.stage && !isStage(raw.stage)) return fail("Etapa inválida.", undefined, raw);
    const { timeZone } = await applicationSettings((await assertProfileOwner(user.id, str(fd, "_profileId"))).id);
    const sentAt = raw.sentAt ? parseLocalInput(raw.sentAt, timeZone) : null;
    if (raw.sentAt && !sentAt) return fail("Confira a data do envio.", { sentAt: ["Data inválida"] }, raw);
    const dueAt = raw.interview ? parseLocalInput(raw.when, timeZone) : null;
    if (raw.interview && !dueAt) return fail("Informe a data e a hora da entrevista.", { when: ["Data ou hora inválida"] }, raw);
    const stage = isStage(raw.stage) ? raw.stage : null;
    await confirmReply(user.id, str(fd, "_replyId"), { applicationId: raw.applicationId, stage, sentAt, interview: dueAt && { dueAt, place: raw.place || null } }, await requestMeta());
    refreshReplies();
    return success([stage ? `Etapa: ${STAGE_LABELS[stage]}.` : "Mensagem guardada na candidatura.", dueAt ? "Entrevista marcada." : null].filter(Boolean).join(" "));
  } catch (err) {
    return handled(err, raw);
  }
}

export async function dismissReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await dismissReply(user.id, str(fd, "_replyId"), await requestMeta());
    refreshReplies();
    return success("Mensagem descartada e apagada do Farol.");
  } catch (err) {
    return handled(err);
  }
}

export async function eraseReplyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await eraseReply(user.id, str(fd, "_replyId"), await requestMeta());
    refreshReplies();
    return success("Mensagem apagada do Farol.");
  } catch (err) {
    return handled(err);
  }
}

/** Confirma de uma vez os avisos de "recebemos a sua candidatura" que não deixam dúvida. */
export async function confirmReceiptsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const done = await confirmReceipts(user.id, profile.id, await requestMeta());
    refreshReplies();
    return success(done ? `${pluralize(done, "confirmação de recebimento guardada", "confirmações de recebimento guardadas")}.` : "Nada para confirmar.");
  } catch (err) {
    return handled(err);
  }
}

/** Devolve a mensagem criada, para a tela abrir a conferência dela em seguida. */
export async function pasteReplyAction(_prev: FormState<{ id: string }>, fd: FormData): Promise<FormState<{ id: string }>> {
  const user = await requireUser();
  const raw = { text: str(fd, "text"), receivedAt: str(fd, "receivedAt") };
  try {
    const { timeZone } = await applicationSettings((await assertProfileOwner(user.id, str(fd, "_profileId"))).id);
    const receivedAt = raw.receivedAt ? parseLocalInput(raw.receivedAt, timeZone) : null;
    if (raw.receivedAt && !receivedAt) return fail("Confira a data do e-mail.", { receivedAt: ["Data inválida"] }, raw);
    const id = await addPastedReply(user.id, str(fd, "_applicationId"), { text: raw.text, receivedAt }, await requestMeta());
    refreshReplies();
    return success(undefined, { id });
  } catch (err) {
    return handled(err, raw);
  }
}

// ───────────────────────────── A caixa de e-mail ─────────────────────────────

/** Gera o token do script do Gmail. Só o servidor lembra a impressão dele; a pessoa copia agora. */
export async function createReplyTokenAction(_prev: FormState<{ token: string }>, fd: FormData): Promise<FormState<{ token: string }>> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const token = await createReplyToken(user.id, profile.id, { consent: bool(fd, "consent") }, await requestMeta());
    refreshMailbox();
    return success("Token gerado.", { token });
  } catch (err) {
    return handled(err);
  }
}

/** Registra a autorização e leva a pessoa à página de login da Microsoft. */
export async function connectOutlookMailAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let url: string;
  try {
    const { id: profileId } = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const meta: RequestMeta = await requestMeta();
    if (await minorWithoutGuardian(profileId)) return fail("Falta a autorização do responsável neste perfil.");
    if (!bool(fd, "consent") && !(await hasMailboxConsent(user.id, profileId, "microsoft"))) return fail("Para continuar, marque a autorização.", { consent: ["Marque para continuar"] });
    // A volta do login cai no endereço público do Farol. Em outro endereço, o pedido se perderia.
    const origin = (await headers()).get("origin");
    if (origin && origin !== new URL(appUrl()).origin) return fail(`Abra o Farol por ${appUrl()} e conecte por lá: é para esse endereço que a conta devolve você.`);
    url = await beginAuthorization(user.id, { profileId, provider: "microsoft", purpose: "mailbox", options: null });
    await grantMailboxConsent(user.id, profileId, "microsoft", meta);
  } catch (err) {
    return handled(err);
  }
  redirect(url);
}

export async function readOutlookAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const mailbox = await mailboxIdOf(profile.id, "microsoft");
    if (!mailbox) return fail("O Outlook não está conectado a este perfil.");
    const r = await readMailbox(mailbox, { deadline: Date.now() + 40_000 });
    refreshMailbox();
    refreshReplies();
    if (r.status === "busy") return success("O Farol já está lendo agora.");
    if (r.status === "off") return fail("A leitura está desligada neste perfil. Conecte de novo.");
    if (r.status === "failed") return fail("Não deu para ler agora. Veja o motivo acima.");
    const found = r.recognized ? `${pluralize(r.recognized, "resposta reconhecida", "respostas reconhecidas")}: confira em Candidaturas.` : "Nenhuma resposta nova.";
    return success(r.status === "partial" ? `${found} Ainda falta parte das mensagens, que o Farol lê na próxima rodada.` : found);
  } catch (err) {
    return handled(err);
  }
}

/** Desliga a caixa e revoga a autorização. Também é o "Revogar" da página de privacidade. */
export async function disconnectMailboxAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const provider = str(fd, "provider");
  if (!isOAuthProvider(provider)) return fail("Escolha o Gmail ou o Outlook.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const { deleted } = await disconnectMailbox(user.id, profile.id, provider, { deletePending: bool(fd, "deletePending") }, await requestMeta());
    refreshMailbox();
    refreshReplies();
    return success(`${SOURCE_LABELS[provider]} desligado.${deleted ? ` ${pluralize(deleted, "mensagem não conferida apagada", "mensagens não conferidas apagadas")}.` : ""}`);
  } catch (err) {
    return handled(err);
  }
}
