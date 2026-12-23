"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { bool, fail, optStr, str, strList, success, type FormState } from "@/lib/forms";
import { logger } from "@/lib/logger";
import { RESUME_LOCALE_VALUES } from "@/lib/languages";
import { requireUser } from "@/modules/auth/dal";
import { audit } from "@/modules/audit/audit";
import { requestMeta } from "@/modules/audit/request-meta";
import { EXCLUDED_MAX, KEYWORDS_MAX } from "@/modules/operations/options";
import { assertProfileOwner } from "@/modules/profiles/access";
import { grantAiConsent, revokeAiConsent } from "./consent";
import { AiAccessError, AiTaskError } from "./errors";
import { normalizeText } from "./lexicon";
import { cancelTask, enqueueTask, retryTask } from "./queue";
import { runSoon } from "./run-soon";
import { sensitiveTopic } from "./sensitive";
import { ANSWER_MAX, ANSWERS_PER_PROFILE_MAX, QUESTION_MAX } from "./tasks/answers";
import { LETTER_BODY_MAX } from "./tasks/letter";
import type { TermsResult } from "./tasks/terms";
import type { AiTaskType } from "@/generated/prisma/client";

// ── Consentimento ──

export async function grantAiConsentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  try {
    await assertProfileOwner(user.id, profileId);
  } catch {
    return fail("Perfil não encontrado.");
  }
  if (!bool(fd, "accept")) return fail("Marque a caixa para autorizar.", { accept: ["Obrigatório"] });
  await grantAiConsent(user.id, profileId, await requestMeta());
  revalidatePath("/", "layout");
  return success("Uso de IA autorizado neste perfil.");
}

export async function revokeAiConsentAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  try {
    await assertProfileOwner(user.id, profileId);
  } catch {
    return fail("Perfil não encontrado.");
  }
  const canceled = await revokeAiConsent(user.id, profileId, await requestMeta());
  revalidatePath("/", "layout");
  return success(canceled ? `Autorização revogada. ${canceled} tarefa(s) na fila foram canceladas.` : "Autorização revogada.");
}

// ── Pedidos de tarefas ──

async function request(
  userId: string,
  input: { profileId: string; type: AiTaskType; matchId?: string | null; params?: Record<string, unknown>; dedupe?: string },
  okMessage: string,
  path: string,
): Promise<FormState> {
  try {
    const { id, existing } = await enqueueTask({ userId, ...input }, await requestMeta());
    if (!existing) runSoon(id);
    revalidatePath(path);
    return success(existing ? "Já está na fila: o resultado aparece aqui quando ficar pronto." : okMessage, { taskId: id });
  } catch (err) {
    if (err instanceof AiAccessError || err instanceof AiTaskError) return fail(err.message);
    logger.error({ err }, "falha ao pedir tarefa de IA");
    return fail("Não foi possível registrar o pedido. Tente de novo.");
  }
}

async function matchOf(userId: string, matchId: string) {
  return prisma.opportunityMatch.findFirst({ where: { id: matchId, profile: { userId } }, select: { id: true, profileId: true } });
}

function languageOf(fd: FormData): string {
  const lang = str(fd, "language");
  return (RESUME_LOCALE_VALUES as string[]).includes(lang) ? lang : "pt-BR";
}

export async function requestAnalysisAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const match = await matchOf(user.id, str(fd, "matchId"));
  if (!match) return fail("Vaga não encontrada.");
  return request(user.id, { profileId: match.profileId, type: "MATCH_ANALYSIS", matchId: match.id }, "Análise pedida: o resultado aparece aqui em instantes.", `/oportunidades/${match.id}`);
}

export async function requestTailoredResumeAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const match = await matchOf(user.id, str(fd, "matchId"));
  if (!match) return fail("Vaga não encontrada.");
  const language = languageOf(fd);
  const baseResumeId = optStr(fd, "baseResumeId");
  if (baseResumeId && !(await prisma.resume.count({ where: { id: baseResumeId, profileId: match.profileId } }))) return fail("Currículo de base não encontrado.");
  return request(
    user.id,
    { profileId: match.profileId, type: "TAILORED_RESUME", matchId: match.id, params: { language, baseResumeId }, dedupe: `${language}:${baseResumeId ?? ""}` },
    "Currículo personalizado pedido: ele aparece aqui quando ficar pronto. O currículo principal não muda.",
    `/oportunidades/${match.id}`,
  );
}

export async function requestCoverLetterAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const match = await matchOf(user.id, str(fd, "matchId"));
  if (!match) return fail("Vaga não encontrada.");
  const language = languageOf(fd);
  return request(
    user.id,
    { profileId: match.profileId, type: "COVER_LETTER", matchId: match.id, params: { language }, dedupe: language },
    "Carta pedida: ela aparece aqui quando ficar pronta.",
    `/oportunidades/${match.id}`,
  );
}

export async function requestSearchTermsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const op = await prisma.searchOperation.findFirst({ where: { id: str(fd, "operationId"), profile: { userId: user.id } }, select: { id: true, profileId: true } });
  if (!op) return fail("Operação não encontrada.");
  return request(
    user.id,
    { profileId: op.profileId, type: "SEARCH_TERMS", params: { operationId: op.id }, dedupe: op.id },
    "Sugestões pedidas: elas aparecem aqui em instantes.",
    `/operacoes/${op.id}/editar`,
  );
}

export async function requestMarketReadingAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const report = await prisma.marketReport.findFirst({ where: { id: str(fd, "reportId"), profile: { userId: user.id } }, select: { id: true, profileId: true } });
  if (!report) return fail("Relatório não encontrado.");
  return request(
    user.id,
    { profileId: report.profileId, type: "MARKET_REPORT", params: { reportId: report.id }, dedupe: report.id },
    "Leitura pedida: ela aparece aqui em instantes.",
    `/inteligencia/relatorios/${report.id}`,
  );
}

export async function applySearchTermsAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const task = await prisma.aiTask.findFirst({ where: { id: str(fd, "taskId"), userId: user.id, type: "SEARCH_TERMS", status: "DONE" }, select: { result: true } });
  const result = task?.result as TermsResult | null | undefined;
  if (!result) return fail("Sugestões não encontradas.");
  const op = await prisma.searchOperation.findFirst({ where: { id: result.operationId, profile: { userId: user.id } } });
  if (!op) return fail("Operação não encontrada.");
  // Só termos que vieram da sugestão (o formulário não injeta termos novos por aqui).
  const allowed = new Map(result.terms.map((t) => [t.term, t.term]));
  const allowedExclude = new Map(result.exclude.map((t) => [t.term, t.term]));
  const chosen = strList(fd, "term").filter((t) => allowed.has(t));
  const chosenExclude = strList(fd, "exclude").filter((t) => allowedExclude.has(t));
  if (!chosen.length && !chosenExclude.length) return fail("Marque pelo menos um termo.");
  const merge = (current: string[], add: string[], max: number) => {
    const seen = new Set(current.map(normalizeText));
    const out = [...current];
    for (const t of add) {
      const key = normalizeText(t);
      if (seen.has(key) || out.length >= max) continue;
      seen.add(key);
      out.push(t);
    }
    return out;
  };
  const keywords = merge(op.keywords, chosen, KEYWORDS_MAX);
  const excludedKeywords = merge(op.excludedKeywords, chosenExclude, EXCLUDED_MAX);
  const added = keywords.length - op.keywords.length + excludedKeywords.length - op.excludedKeywords.length;
  if (!added) return fail(`Nada foi adicionado: os termos já estão na operação ou o limite (${KEYWORDS_MAX} termos e ${EXCLUDED_MAX} exclusões) foi atingido.`);
  await prisma.searchOperation.update({ where: { id: op.id }, data: { keywords, excludedKeywords } });
  await audit({ action: "operation.update", userId: user.id, profileId: op.profileId, entityType: "operation", entityId: op.id, metadata: { aiTerms: added }, ...(await requestMeta()) });
  revalidatePath("/operacoes");
  // Volta à edição com o formulário recarregado (os termos novos aparecem nele).
  const skipped = chosen.length + chosenExclude.length - added;
  redirect(`/operacoes/${op.id}/editar?termos=${Date.now()}&adicionados=${added}${skipped > 0 ? `&fora=${skipped}` : ""}`);
}

export async function requestAnswerDraftAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  try {
    await assertProfileOwner(user.id, profileId);
  } catch {
    return fail("Perfil não encontrado.");
  }
  const question = str(fd, "question").slice(0, QUESTION_MAX);
  if (question.length < 5) return fail("Escreva a pergunta do formulário.", { question: ["Obrigatório"] }, { question });
  const topic = sensitiveTopic(question);
  if (topic)
    return fail(`Esta pergunta trata de ${topic}. O Farol não envia esse tipo de pergunta para a IA nem preenche a resposta: responda você mesmo, se quiser.`, undefined, { question });
  const matchId = optStr(fd, "matchId");
  if (matchId && !(await matchOf(user.id, matchId))) return fail("Vaga não encontrada.");
  return request(
    user.id,
    { profileId, type: "ANSWER_DRAFT", matchId, params: { question, language: languageOf(fd) }, dedupe: normalizeText(question).slice(0, 200) },
    "Rascunho pedido: ele aparece na lista quando ficar pronto. Revise antes de usar.",
    "/respostas",
  );
}

export async function cancelAiTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const ok = await cancelTask(user.id, str(fd, "taskId"), await requestMeta());
  revalidatePath(str(fd, "path") || "/");
  return ok ? success("Tarefa cancelada.") : fail("A tarefa já começou ou terminou.");
}

export async function retryAiTaskAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  try {
    const id = await retryTask(user.id, str(fd, "taskId"));
    if (!id) return fail("Tarefa não encontrada.");
    runSoon(id);
  } catch (err) {
    if (err instanceof AiAccessError) return fail(err.message);
    throw err;
  }
  revalidatePath(str(fd, "path") || "/");
  return success("Tentando de novo.");
}

// ── Banco de respostas e cartas (edição manual) ──

export async function saveAnswerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const profileId = str(fd, "profileId");
  try {
    await assertProfileOwner(user.id, profileId);
  } catch {
    return fail("Perfil não encontrado.");
  }
  const id = optStr(fd, "id");
  const question = str(fd, "question").slice(0, QUESTION_MAX);
  const answer = str(fd, "answer").slice(0, ANSWER_MAX);
  const values = { question, answer };
  if (question.length < 5) return fail("Escreva a pergunta.", { question: ["Obrigatório"] }, values);
  if (!answer) return fail("Escreva a resposta.", { answer: ["Obrigatório"] }, values);
  const language = languageOf(fd);
  if (id) {
    const entry = await prisma.answerBankEntry.findFirst({ where: { id, profileId }, select: { id: true } });
    if (!entry) return fail("Resposta não encontrada.");
    await prisma.answerBankEntry.update({ where: { id }, data: { question, answer, language, reviewedAt: new Date() } });
    await audit({ action: "ai.answer.update", userId: user.id, profileId, entityType: "answer", entityId: id, ...(await requestMeta()) });
  } else {
    if ((await prisma.answerBankEntry.count({ where: { profileId } })) >= ANSWERS_PER_PROFILE_MAX) return fail(`O limite é de ${ANSWERS_PER_PROFILE_MAX} respostas por perfil.`);
    const created = await prisma.answerBankEntry.create({ data: { profileId, question, answer, language, origin: "MANUAL", reviewedAt: new Date() }, select: { id: true } });
    await audit({ action: "ai.answer.create", userId: user.id, profileId, entityType: "answer", entityId: created.id, ...(await requestMeta()) });
  }
  revalidatePath("/respostas");
  return success("Resposta salva.");
}

export async function deleteAnswerAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const entry = await prisma.answerBankEntry.findFirst({ where: { id: str(fd, "id"), profile: { userId: user.id } }, select: { id: true, profileId: true } });
  if (!entry) return fail("Resposta não encontrada.");
  await prisma.answerBankEntry.delete({ where: { id: entry.id } });
  await audit({ action: "ai.answer.delete", userId: user.id, profileId: entry.profileId, entityType: "answer", entityId: entry.id, ...(await requestMeta()) });
  revalidatePath("/respostas");
  return success("Resposta excluída.");
}

export async function updateLetterAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const letter = await prisma.coverLetter.findFirst({ where: { id: str(fd, "id"), profile: { userId: user.id } }, select: { id: true, profileId: true } });
  if (!letter) return fail("Carta não encontrada.");
  const title = str(fd, "title").slice(0, 160);
  const body = str(fd, "body").slice(0, LETTER_BODY_MAX);
  if (!title) return fail("Dê um nome à carta.", { title: ["Obrigatório"] }, { title, body });
  if (!body) return fail("A carta está vazia.", { body: ["Obrigatório"] }, { title, body });
  await prisma.coverLetter.update({ where: { id: letter.id }, data: { title, body } });
  await audit({ action: "ai.letter.update", userId: user.id, profileId: letter.profileId, entityType: "coverLetter", entityId: letter.id, ...(await requestMeta()) });
  revalidatePath(`/cartas/${letter.id}`);
  revalidatePath("/cartas");
  return success("Carta salva.");
}

export async function deleteLetterAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const letter = await prisma.coverLetter.findFirst({ where: { id: str(fd, "id"), profile: { userId: user.id } }, select: { id: true, profileId: true } });
  if (!letter) return fail("Carta não encontrada.");
  await prisma.coverLetter.delete({ where: { id: letter.id } });
  await audit({ action: "ai.letter.delete", userId: user.id, profileId: letter.profileId, entityType: "coverLetter", entityId: letter.id, ...(await requestMeta()) });
  revalidatePath("/cartas");
  redirect("/cartas?excluida=1");
}
