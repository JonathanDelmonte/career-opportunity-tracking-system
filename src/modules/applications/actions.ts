"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { bool, echoValues, fail, invalid, optStr, str, strList, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { parseLocalInput } from "@/lib/timezone";
import { AiAccessError, AiTaskError } from "@/modules/ai/errors";
import { processTask, taskWindowMs } from "@/modules/ai/queue";
import { runSoon } from "@/modules/ai/run-soon";
import type { RequestMeta } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { requireUser } from "@/modules/auth/dal";
import { saveFoundJob } from "@/modules/job-search/search";
import { assertProfileOwner, NotFoundError } from "@/modules/profiles/access";
import { aiAccess } from "@/modules/ai/consent";
import { answerQuestion, confirmAnswers, draftableKeys, expectQuestions, loadOfficialQuestions, prepareQuestions, requestDrafts } from "./answers";
import { blockCompany } from "./configure";
import { BODY_MAX, SUBJECT_MAX } from "./email/compose";
import { resetEmailDraft, saveEmailDraft, switchChannel } from "./email/draft";
import { sendDueEmails } from "./email/service";
import { ApplicationError } from "./errors";
import { LEAD_OPTIONS, isReminderKind } from "./reminder-kinds";
import { addReminder, deleteReminder, setReminderDone, updateReminder } from "./reminders";
import { changeStage, createApplication, deleteApplication, markAlreadySent, NOTES_MAX, ownedApplication, setDocuments, setNotes } from "./service";
import { applicationSettings } from "./settings";
import { isStage, STAGE_LABELS } from "./stages";
import { approveApplications, cancelApproval, settleUncertain } from "./submissions";

/** Ações das telas de candidaturas. As regras ficam nos serviços; aqui, só entrada, saída e telas a atualizar. */

function handled(err: unknown, values?: Record<string, unknown>): FormState {
  if (err instanceof NotFoundError || err instanceof ApplicationError || err instanceof AiAccessError || err instanceof AiTaskError) return fail(err.message, undefined, values);
  logger.error({ err }, "falha em ação de candidatura");
  return fail("Algo deu errado por aqui. Tente de novo.", undefined, values);
}

function refresh() {
  revalidatePath("/candidaturas", "layout");
  revalidatePath("/painel");
}

const appId = (fd: FormData) => str(fd, "_applicationId");

/** Manda os e-mails aprovados logo depois de responder. O que não couber nos limites sai pelo agendador. */
function sendEmailsSoon(profileId: string, meta: RequestMeta) {
  after(async () => {
    try {
      await sendDueEmails({ deadline: Date.now() + 280_000, meta, profileId });
    } catch (err) {
      logger.error({ err, profileId }, "falha ao enviar e-mails aprovados");
    }
  });
}

// ───── Criar ─────

/** "Candidatar-se": cria a candidatura da vaga e já busca as perguntas do formulário, quando há API para isso. */
export async function startApplicationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id: string;
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const meta = await requestMeta();
    const matchId = str(fd, "_matchId") || (await saveFoundJob(user.id, profile.id, str(fd, "_opportunityId"), meta)).matchId;
    const created = await createApplication(user.id, profile.id, matchId, meta);
    id = created.id;
    if (created.created && (await expectQuestions(id))) {
      after(async () => {
        const prepared = await prepareQuestions(user.id, id, meta);
        if (prepared?.taskId) await processTask(prepared.taskId, { deadline: Date.now() + taskWindowMs() - 30_000, wait: true });
      });
    }
  } catch (err) {
    return handled(err);
  }
  refresh();
  revalidatePath("/oportunidades", "layout");
  redirect(`/candidaturas/${id}`);
}

// ───── Aprovar e enviar ─────

export interface ApprovalFeedback {
  refused: { id: string; title: string; reason: string }[];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Aprova uma ou várias candidaturas. Os e-mails começam a sair; os formulários vão para a fila da extensão. */
export async function approveApplicationsAction(_prev: FormState<ApprovalFeedback>, fd: FormData): Promise<FormState<ApprovalFeedback>> {
  const user = await requireUser();
  const ids = strList(fd, "id");
  if (!ids.length) return fail("Escolha pelo menos uma candidatura.");
  try {
    const profile = await assertProfileOwner(user.id, str(fd, "_profileId"));
    const meta = await requestMeta();
    const owned = await prisma.application.findMany({ where: { id: { in: ids }, profileId: profile.id }, select: { id: true } });
    const result = await approveApplications(user.id, owned.map((a) => a.id), meta);
    const emails = result.approved.filter((a) => a.method === "EMAIL").length;
    const forms = result.approved.length - emails;
    if (emails) sendEmailsSoon(profile.id, meta);
    refresh();
    if (!result.approved.length) {
      const [first] = result.refused;
      return { ...fail(result.refused.length > 1 ? "Nenhuma pôde ser aprovada. Veja o motivo de cada uma." : (first?.reason ?? "Nada para aprovar."))!, data: { refused: result.refused } } as FormState<ApprovalFeedback>;
    }
    const parts = [
      ...(emails ? [`${count(emails, "e-mail sai", "e-mails saem")} pelo seu Gmail dentro dos seus limites`] : []),
      ...(forms ? [`${count(forms, "formulário está", "formulários estão")} na fila da extensão`] : []),
    ];
    const left = result.refused.length ? ` ${count(result.refused.length, "ficou de fora", "ficaram de fora")}.` : "";
    return success(`${count(result.approved.length, "Candidatura aprovada", "candidaturas aprovadas")}: ${parts.join(" e ")}.${left}`, { refused: result.refused });
  } catch (err) {
    return handled(err) as FormState<ApprovalFeedback>;
  }
}

export async function cancelApprovalAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const undone = await cancelApproval(user.id, appId(fd), await requestMeta());
    refresh();
    return undone ? success("Aprovação desfeita: a candidatura saiu da fila.") : fail("O envio já saiu ou não estava mais na fila.");
  } catch (err) {
    return handled(err);
  }
}

/** Data e hora de um campo `datetime-local`, no fuso do perfil. */
async function localDate(profileId: string, value: string): Promise<Date | null> {
  const { timeZone } = await applicationSettings(profileId);
  return parseLocalInput(value, timeZone);
}

/** "Já enviei": registra o envio que a pessoa fez pelo site ou pelo próprio e-mail. */
export async function markSentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const app = await ownedApplication(user.id, appId(fd));
    const when = str(fd, "sentAt");
    const at = when ? await localDate(app.profileId, when) : null;
    if (when && !at) return fail("Confira a data do envio.", { sentAt: ["Data inválida"] });
    await markAlreadySent(user.id, app.id, at, await requestMeta());
    refresh();
    return success("Envio registrado, com uma cópia dos documentos desta candidatura.");
  } catch (err) {
    return handled(err);
  }
}

export async function settleUncertainAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const wasSent = str(fd, "wasSent") === "1";
  try {
    await settleUncertain(user.id, str(fd, "_submissionId"), wasSent, await requestMeta());
    refresh();
    return success(wasSent ? "Envio confirmado." : "Registrado: a candidatura não saiu. Você pode aprovar de novo.");
  } catch (err) {
    return handled(err);
  }
}

// ───── Acompanhar ─────

export async function changeStageAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const to = str(fd, "stage");
  if (!isStage(to)) return fail("Etapa inválida.");
  try {
    const when = str(fd, "sentAt");
    const sentAt = when ? await localDate((await ownedApplication(user.id, appId(fd))).profileId, when) : null;
    if (when && !sentAt) return fail("Confira a data do envio.", { sentAt: ["Data inválida"] });
    await changeStage(user.id, appId(fd), to, await requestMeta(), sentAt ? { sentAt } : {});
    refresh();
    return success(`Etapa: ${STAGE_LABELS[to]}.`);
  } catch (err) {
    return handled(err);
  }
}

export async function saveNotesAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const notes = str(fd, "notes");
  if (notes.length > NOTES_MAX) return fail(`As observações podem ter até ${NOTES_MAX} caracteres.`, { notes: ["Texto longo demais"] }, { notes });
  try {
    await setNotes(user.id, appId(fd), notes || null, await requestMeta());
    refresh();
    return success("Observações salvas.");
  } catch (err) {
    return handled(err, { notes });
  }
}

const reminderSchema = z.object({
  kind: z.string().refine(isReminderKind, "Escolha o tipo"),
  title: z.string().trim().min(2, "Escreva um título").max(120),
  when: z.string().min(1, "Informe a data e a hora"),
  leadMinutes: z.coerce.number().refine((v) => LEAD_OPTIONS.some((o) => o.value === v), "Escolha quando avisar"),
  place: z.string().max(300).nullable(),
  notes: z.string().max(2_000).nullable(),
});

/** Cria ou altera um lembrete (entrevista, tarefa ou acompanhamento). */
export async function saveReminderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = { kind: str(fd, "kind"), title: str(fd, "title") || (str(fd, "kind") === "INTERVIEW" ? "Entrevista" : ""), when: str(fd, "when"), leadMinutes: str(fd, "leadMinutes"), place: optStr(fd, "place"), notes: optStr(fd, "notes") };
  const parsed = reminderSchema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, undefined, echoValues(raw));
  const { when, kind, ...rest } = parsed.data;
  if (!isReminderKind(kind)) return fail("Escolha o tipo.");
  try {
    const app = await ownedApplication(user.id, appId(fd));
    const dueAt = await localDate(app.profileId, when);
    if (!dueAt) return fail("Confira a data e a hora.", { when: ["Data ou hora inválida"] }, echoValues(raw));
    const id = str(fd, "_reminderId");
    if (id) await updateReminder(user.id, id, { ...rest, kind, dueAt });
    else await addReminder(user.id, app.id, { ...rest, kind, dueAt }, await requestMeta());
    refresh();
    return success(kind === "INTERVIEW" ? "Entrevista salva." : "Lembrete salvo.");
  } catch (err) {
    return handled(err, echoValues(raw));
  }
}

export async function setReminderDoneAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const done = bool(fd, "done");
  try {
    await setReminderDone(user.id, str(fd, "_reminderId"), done);
    refresh();
    return success(done ? "Lembrete concluído." : "Lembrete reaberto.");
  } catch (err) {
    return handled(err);
  }
}

export async function deleteReminderAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteReminder(user.id, str(fd, "_reminderId"));
    refresh();
    return success("Lembrete excluído.");
  } catch (err) {
    return handled(err);
  }
}

export async function deleteApplicationAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await deleteApplication(user.id, appId(fd), await requestMeta());
  } catch (err) {
    return handled(err);
  }
  refresh();
  revalidatePath("/oportunidades", "layout");
  redirect("/candidaturas");
}

// ───── Documentos ─────

export async function setDocumentsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await setDocuments(user.id, appId(fd), { resumeId: optStr(fd, "resumeId"), coverLetterId: optStr(fd, "coverLetterId") }, await requestMeta());
    refresh();
    return success("Documentos da candidatura salvos.");
  } catch (err) {
    return handled(err);
  }
}

// ───── Respostas ─────

export async function answerQuestionAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = strList(fd, "value");
  try {
    const { remembered } = await answerQuestion(user.id, appId(fd), { key: str(fd, "_key"), values, remember: bool(fd, "remember") }, await requestMeta());
    refresh();
    if (remembered) revalidatePath("/respostas");
    return success(!values.length ? "Pergunta deixada em branco." : remembered ? "Resposta salva, aqui e no banco de respostas." : "Resposta salva.");
  } catch (err) {
    return handled(err, { value: values.join("\n") });
  }
}

export async function confirmAnswersAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const n = await confirmAnswers(user.id, appId(fd));
    refresh();
    return success(n ? `${count(n, "resposta conferida", "respostas conferidas")}.` : "Nada para conferir.");
  } catch (err) {
    return handled(err);
  }
}

/** Rascunhos da IA para as perguntas sem resposta no perfil nem no banco. */
export async function draftAnswersAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const app = await ownedApplication(user.id, appId(fd));
    const access = await aiAccess(user.id, app.profileId);
    if (!access.ok) return fail(access.message);
    const keys = await draftableKeys(app.id);
    if (!keys.length) return fail("Não há perguntas em que a IA possa ajudar: as que faltam são só suas.");
    const taskId = await requestDrafts(user.id, app, keys, await requestMeta());
    if (!taskId) return fail("A IA não está disponível para este perfil.");
    runSoon(taskId);
    refresh();
    return success("Pedido feito: os rascunhos aparecem aqui em instantes.", { taskId });
  } catch (err) {
    return handled(err);
  }
}

/** Lê de novo as perguntas na API pública do sistema de vagas. */
export async function loadQuestionsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const loaded = await loadOfficialQuestions(user.id, appId(fd));
    refresh();
    if (!loaded) return fail("O site desta vaga não publica as perguntas. Elas aparecem aqui quando você abrir o formulário com a extensão.");
    return success(loaded.total ? `${count(loaded.total, "pergunta lida", "perguntas lidas")} do formulário oficial.` : "O formulário só pede dados de contato e documentos, que o Farol já tem.");
  } catch (err) {
    if (!(err instanceof NotFoundError || err instanceof ApplicationError)) {
      logger.warn({ err: err instanceof Error ? err.message : "erro" }, "perguntas oficiais não carregadas");
      return fail("O site da vaga não respondeu agora. Tente de novo em alguns minutos.");
    }
    return handled(err);
  }
}

// ───── E-mail ─────

export async function saveEmailDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const draft = { to: str(fd, "to"), subject: str(fd, "subject"), body: str(fd, "body") };
  const errors: Record<string, string[]> = {};
  if (!draft.to) errors.to = ["Informe o endereço"];
  if (!draft.subject) errors.subject = ["Escreva o assunto"];
  else if (draft.subject.length > SUBJECT_MAX) errors.subject = [`Até ${SUBJECT_MAX} caracteres`];
  if (!draft.body) errors.body = ["Escreva a mensagem"];
  else if (draft.body.length > BODY_MAX) errors.body = [`Até ${BODY_MAX} caracteres`];
  if (Object.keys(errors).length) return fail("Revise os campos destacados.", errors, draft);
  try {
    await saveEmailDraft(user.id, appId(fd), draft, await requestMeta());
    refresh();
    return success("E-mail salvo.");
  } catch (err) {
    return handled(err, draft);
  }
}

export async function resetEmailDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    await resetEmailDraft(user.id, appId(fd), await requestMeta());
    refresh();
    return success("E-mail refeito a partir da carta.");
  } catch (err) {
    return handled(err);
  }
}

/** Troca o caminho da candidatura: pelo site da vaga ou por e-mail. */
export async function switchChannelAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const to = str(fd, "to");
  const email = str(fd, "channel") === "EMAIL";
  if (email && !to) return fail("Informe o endereço que recebe os currículos.", { to: ["Obrigatório"] });
  try {
    await switchChannel(user.id, appId(fd), email ? { channel: "EMAIL", to } : { channel: "SITE" }, await requestMeta());
    refresh();
    return success(email ? "Candidatura por e-mail: confira o texto antes de aprovar." : "Candidatura pelo site da vaga.");
  } catch (err) {
    return handled(err, { to });
  }
}

/** A empresa sai das candidaturas automáticas deste perfil. */
export async function blockCompanyAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const app = await ownedApplication(user.id, appId(fd));
    if (!app.company) return fail("Esta vaga não informa a empresa.");
    await blockCompany(user.id, app.profileId, app.company, await requestMeta());
    refresh();
    revalidatePath("/configuracoes/automacao");
    return success(`O modo automático não prepara mais candidaturas para ${app.company}.`);
  } catch (err) {
    return handled(err);
  }
}
