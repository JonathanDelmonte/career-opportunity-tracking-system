import "server-only";
import { prisma } from "@/lib/db";
import type { AiTask } from "@/generated/prisma/client";
import { addEvent } from "@/modules/applications/events";
import { sensitiveFieldTopic } from "@/modules/applications/form/rules";
import type { FieldType } from "@/modules/applications/form/types";
import { encodeValues } from "@/modules/applications/service";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { buildDigest } from "../digest";
import { AiTaskError } from "../errors";
import { runStructured } from "../gateway";
import { postingBlock, systemPrompt, untrusted } from "../prompts";
import { checkFormAnswer, FormAnswersOutput, questionsBlock, type QuestionForAi } from "./form-check";

/**
 * Rascunhos para as perguntas de um formulário que o perfil e o banco de respostas não resolveram.
 * Uma chamada só para todas as perguntas da candidatura; assuntos sensíveis nunca vão para a IA.
 */

export const QUESTIONS_PER_CALL = 20;
const OUTPUT_MAX = 6_000;

export function formAnswerParams(raw: unknown): { applicationId: string; keys: string[] } {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    applicationId: typeof p.applicationId === "string" ? p.applicationId : "",
    keys: Array.isArray(p.keys) ? p.keys.filter((k): k is string => typeof k === "string") : [],
  };
}

export async function runFormAnswers(task: AiTask, ctx: { deadline: number }) {
  const { applicationId, keys } = formAnswerParams(task.params);
  const app = await prisma.application.findFirst({ where: { id: applicationId, profileId: task.profileId, profile: { userId: task.userId } } });
  if (!app) throw new AiTaskError("A candidatura não existe mais.");
  const rows = await prisma.applicationAnswer.findMany({
    where: { applicationId: app.id, status: "PERSON", answerEnc: null, ...(keys.length ? { key: { in: keys } } : {}) },
    orderBy: [{ required: "desc" }, { position: "asc" }],
  });
  const questions: QuestionForAi[] = rows
    .map((r) => ({ key: r.key, question: r.question, fieldType: r.fieldType as FieldType, options: r.options, required: r.required }))
    .filter((q) => !sensitiveFieldTopic({ label: q.question, options: q.options }))
    .slice(0, QUESTIONS_PER_CALL);
  if (!questions.length) return { applicationId: app.id, answered: 0, forPerson: 0 };

  const profile = await loadProfileAggregate(task.userId, task.profileId);
  const digest = buildDigest(profile, { details: "short", preferences: true, instructionScopes: ["ALL", "APPLICATION_ANSWERS"] });
  const job = postingBlock(
    { title: app.title, company: app.company, locationText: app.locationText, workMode: null, contractType: null, employmentText: null, salaryText: null, language: app.language, description: app.description },
    2_500,
  );
  const prompt = [
    digest.text,
    "",
    "VAGA",
    job,
    "",
    "PERGUNTAS DO FORMULÁRIO",
    untrusted("pergunta", questionsBlock(questions, digest.redact)),
    "",
    "PEDIDO",
    "Responda cada pergunta com o que o perfil mostra, no idioma em que a pergunta está escrita e em primeira pessoa.",
    "- Perguntas com opções: devolva em options os números das opções, exatamente uma quando o pedido é escolher uma.",
    "- Em evidence, cite os códigos do perfil que sustentam a resposta. Sem base no perfil, marque needsUserInput.",
    "- Não deduza domínio de uma ferramenta a partir de outra parecida, nem anos de experiência que as datas não mostrem.",
    "- Perguntas de opinião ou motivação: rascunhe a partir das experiências, dos objetivos do perfil e do anúncio.",
  ].join("\n");
  const res = await runStructured({
    userId: task.userId,
    profileId: task.profileId,
    taskId: task.id,
    kind: "answers",
    system: systemPrompt("responder às perguntas de um formulário de candidatura só com fatos do perfil.", digest.isMinor),
    prompt,
    schemaName: "respostas_do_formulario",
    schema: FormAnswersOutput,
    maxOutputTokens: OUTPUT_MAX,
    deadline: ctx.deadline,
  });

  const jobText = [app.title, app.company, app.description].filter(Boolean).join("\n");
  let answered = 0;
  for (const [i, q] of questions.entries()) {
    const draft = res.data.answers.find((a) => a.q.trim().toUpperCase().replace(/[[\]]/g, "") === `Q${i + 1}`);
    const checked = checkFormAnswer(q, draft, { digest, hasPreferences: Boolean(profile.preferences), jobText, company: app.company });
    // A pessoa pode ter respondido enquanto a IA trabalhava: a resposta dela não é trocada.
    const { count } = await prisma.applicationAnswer.updateMany({
      where: { applicationId: app.id, key: q.key, status: "PERSON", answerEnc: null },
      data: checked.values
        ? { answerEnc: encodeValues(app.id, q.key, checked.values), origin: "AI", status: "REVIEW", note: checked.note.slice(0, 400) }
        : { note: checked.note.slice(0, 400) },
    });
    if (count && checked.values) answered++;
  }
  if (answered)
    await addEvent(prisma, app.id, {
      kind: "answers",
      actor: "FAROL",
      summary: `A IA rascunhou ${answered} ${answered === 1 ? "resposta" : "respostas"} do formulário. Confira antes de aprovar.`,
    });
  return { applicationId: app.id, answered, forPerson: questions.length - answered };
}
