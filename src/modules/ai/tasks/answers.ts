import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { RESUME_LOCALES, RESUME_LOCALE_VALUES, type ResumeLocale } from "@/lib/languages";
import type { AiTask, Prisma } from "@/generated/prisma/client";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { loadMatchForAi } from "../analysis/service";
import { buildDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { restoreMarkers } from "../privacy";
import { postingBlock, systemPrompt, untrusted } from "../prompts";
import { sensitiveTopic } from "../sensitive";
import { verifyText, type Removal } from "../verifier";

/**
 * Rascunho de resposta para o banco de respostas (perguntas de formulários de candidatura).
 * Perguntas sobre dados sensíveis nunca vão para a IA: a pessoa responde, se quiser.
 */

export const AnswerOutput = z.object({
  answer: z.string().describe("Resposta em primeira pessoa, no idioma pedido, só com fatos do perfil."),
  needsUserInput: z.boolean().describe("true se a resposta depende de algo que o perfil não informa."),
  missingInfo: z.array(z.string()).describe("O que falta no perfil para responder bem, em português."),
});

export const QUESTION_MAX = 1_000;
export const ANSWER_MAX = 4_000;
export const ANSWERS_PER_PROFILE_MAX = 200;
const OUTPUT_MAX = 3_000;

export interface AnswerReport {
  taskId: string;
  provider: string;
  model: string;
  costMicroUsd: number;
  free: boolean;
  removed: Removal[];
  needsUserInput: boolean;
  missingInfo: string[];
  matchId: string | null;
  createdAt: string;
}

export function answerParams(raw: unknown): { question: string; language: ResumeLocale } {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    question: typeof p.question === "string" ? p.question.trim().slice(0, QUESTION_MAX) : "",
    language: (RESUME_LOCALE_VALUES as string[]).includes(String(p.language)) ? (p.language as ResumeLocale) : "pt-BR",
  };
}

export async function runAnswerDraft(task: AiTask, ctx: { deadline: number }) {
  const { question, language } = answerParams(task.params);
  if (!question) throw new AiTaskError("Pergunta vazia.");
  const topic = sensitiveTopic(question);
  if (topic) throw new AiTaskError(`A pergunta trata de ${topic}: o Farol não preenche dados sensíveis. Responda você mesmo, se quiser.`);
  const count = await prisma.answerBankEntry.count({ where: { profileId: task.profileId } });
  if (count >= ANSWERS_PER_PROFILE_MAX) throw new AiTaskError(`O limite é de ${ANSWERS_PER_PROFILE_MAX} respostas por perfil.`);
  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const digest = buildDigest(profile, { details: "short", preferences: true, instructionScopes: ["ALL", "APPLICATION_ANSWERS"] });
  const match = task.matchId ? await loadMatchForAi(task.userId, task.profileId, task.matchId) : null;
  const languageLabel = RESUME_LOCALES.find((l) => l.value === language)?.label ?? language;
  const safeQuestion = digest.redact(question);
  const prompt = [
    digest.text,
    ...(match ? ["", "VAGA", postingBlock(match.opportunity, 2_500)] : []),
    "",
    "PERGUNTA DO FORMULÁRIO",
    untrusted("pergunta", safeQuestion),
    "",
    "PEDIDO",
    `Escreva um rascunho de resposta em ${languageLabel}, em primeira pessoa, objetivo (até 120 palavras), só com fatos do perfil.`,
    "Se o perfil não tiver o que a pergunta pede, não invente: responda só o que der e marque needsUserInput, listando em missingInfo o que falta.",
  ].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "answers",
    system: systemPrompt("rascunhar a resposta de uma pergunta de candidatura.", digest.isMinor),
    prompt,
    schemaName: "resposta_de_candidatura",
    schema: AnswerOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });
  const jobText = match ? [match.opportunity.title, match.opportunity.company, match.opportunity.description].filter(Boolean).join("\n") : undefined;
  const verified = verifyText(digest.redact(res.data.answer).slice(0, ANSWER_MAX), digest.fidelity, { scope: "profile", jobText, company: match?.opportunity.company });
  const answer = restoreMarkers(verified.text, digest.displayName);
  const needsUserInput = res.data.needsUserInput || verified.removed.length > 0 || !answer;
  const report: AnswerReport = {
    taskId: task.id,
    provider: res.provider,
    model: res.model,
    costMicroUsd: res.costMicroUsd,
    free: res.free,
    removed: verified.removed.slice(0, 20),
    needsUserInput,
    missingInfo: res.data.missingInfo.map((m) => m.trim().slice(0, 200)).filter(Boolean).slice(0, 8),
    matchId: match?.id ?? null,
    createdAt: new Date().toISOString(),
  };
  const entry = await prisma.answerBankEntry.create({
    data: { profileId: task.profileId, question, answer, language, origin: "AI", report: report as unknown as Prisma.InputJsonValue },
    select: { id: true },
  });
  return { entryId: entry.id, needsUserInput, removed: verified.removed.length };
}
