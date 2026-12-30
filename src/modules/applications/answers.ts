import "server-only";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { aiAccess } from "@/modules/ai/consent";
import { enqueueTask } from "@/modules/ai/queue";
import { sensitiveTopic } from "@/modules/ai/sensitive";
import { ANSWER_MAX, ANSWERS_PER_PROFILE_MAX, QUESTION_MAX } from "@/modules/ai/tasks/answers";
import { loadProfileAggregate, type ProfileAggregate } from "@/modules/profiles/aggregate";
import { guessLanguage } from "@/modules/sources/classify";
import { parseLocation } from "@/modules/sources/location";
import { normalizeText } from "@/modules/sources/text";
import type { Application, Prisma } from "@/generated/prisma/client";
import { greenhouseJob } from "./channel";
import { ApplicationError } from "./errors";
import { addEvent, type Actor } from "./events";
import { bankKey, type BankEntry } from "./form/bank";
import { cleanFields, QUESTIONS_MAX } from "./form/clean";
import { formFacts } from "./form/facts";
import { fetchGreenhouseForm } from "./form/greenhouse";
import { formLang, type FormLang } from "./form/phrases";
import { aiCanDraft, planFields, type PlannedField, type PreviousAnswer } from "./form/plan";
import { classifyField, sensitiveFieldTopic, type FieldKind } from "./form/rules";
import type { AnswerOrigin, AnswerStatus, FieldType, FormField } from "./form/types";
import { coerceValues } from "./form/values";
import { cancelQueued } from "./queue";
import { decodeValues, encodeValues, ownedApplication, type AnswerView } from "./service";
import { isPreparing } from "./stages";

/** Idiomas do banco de respostas (os mesmos dos currículos) a partir do idioma do formulário. */
const bankLanguage = (lang: FormLang) => (lang === "pt" ? "pt-BR" : lang);

async function loadBank(profileId: string): Promise<BankEntry[]> {
  const rows = await prisma.answerBankEntry.findMany({ where: { profileId }, orderBy: { updatedAt: "desc" }, select: { id: true, question: true, answer: true, language: true, reviewedAt: true } });
  return rows.map((r) => ({ id: r.id, question: r.question, answer: r.answer, language: r.language, reviewed: r.reviewedAt !== null }));
}

export interface SyncResult {
  fields: PlannedField[];
  lang: FormLang;
  /** Perguntas em que vale pedir um rascunho à IA. */
  pendingAi: string[];
  profile: ProfileAggregate;
}

/**
 * Prepara as respostas de um formulário e guarda as perguntas na candidatura. Dados de contato não viram
 * linha: são lidos do perfil na hora. Perguntas sensíveis e aceites ficam só com o texto, sem resposta.
 */
export async function syncForm(userId: string, app: Application, rawFields: readonly FormField[]): Promise<SyncResult> {
  const fields = cleanFields(rawFields);
  const [profile, bank, rows, match] = await Promise.all([
    loadProfileAggregate(userId, app.profileId),
    loadBank(app.profileId),
    prisma.applicationAnswer.findMany({ where: { applicationId: app.id } }),
    app.matchId ? prisma.opportunityMatch.findUnique({ where: { id: app.matchId }, select: { opportunity: { select: { countryCodes: true, workMode: true } } } }) : null,
  ]);
  const previous = new Map<string, PreviousAnswer>(
    rows.map((r) => [r.key, { values: decodeValues(app.id, r.key, r.answerEnc), origin: r.origin as AnswerOrigin | null, status: r.status as AnswerStatus, note: r.note }]),
  );
  const lang = formLang(guessLanguage(fields.map((f) => f.label).join(" ")) ?? app.language);
  const planned = planFields(fields, {
    facts: formFacts(profile),
    bank,
    previous,
    lang,
    jobCountries: match?.opportunity.countryCodes ?? parseLocation(app.locationText).countryCodes,
    jobRemote: match?.opportunity.workMode === "REMOTE",
    company: app.company,
    source: app.source,
    jobUrl: app.jobUrl,
    today: new Date(),
  });

  const known = new Map(rows.map((r) => [r.key, r]));
  let position = rows.reduce((max, r) => Math.max(max, r.position), -1);
  let room = QUESTIONS_MAX - rows.length;
  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const p of planned) {
    // Contato resolvido não vira pergunta; o que falta no perfil, sim. Arquivos são tratados à parte.
    const keepRow = p.field.type !== "FILE" && (!p.identity || (p.field.required && !p.answer.values.length));
    const existing = known.get(p.key);
    if (!keepRow) {
      if (existing && p.identity) writes.push(prisma.applicationAnswer.delete({ where: { id: existing.id } }));
      continue;
    }
    if (!p.field.label && p.answer.status !== "SENSITIVE") continue;
    const data = {
      question: p.field.label || "Pergunta sem texto",
      fieldType: p.field.type,
      options: p.field.options,
      required: p.field.required,
      answerEnc: p.answer.values.length ? encodeValues(app.id, p.key, p.answer.values) : null,
      origin: p.answer.values.length ? p.answer.origin : null,
      status: p.answer.status,
      note: p.answer.note?.slice(0, 400) ?? null,
    };
    if (existing) writes.push(prisma.applicationAnswer.update({ where: { id: existing.id }, data }));
    else if (room > 0) {
      room--;
      writes.push(prisma.applicationAnswer.create({ data: { ...data, applicationId: app.id, key: p.key, position: ++position } }));
    }
  }
  writes.push(prisma.application.update({ where: { id: app.id }, data: { questionsAt: new Date() } }));
  await prisma.$transaction(writes);
  return { fields: planned, lang, pendingAi: planned.filter((p) => p.needsAi).map((p) => p.key), profile };
}

/** A vaga num sistema que publica as perguntas do formulário. */
export const officialForm = (app: Pick<Application, "applyUrl" | "jobUrl">) => greenhouseJob(app.applyUrl ?? app.jobUrl) ?? greenhouseJob(app.jobUrl);

/** Lê as perguntas de uma vaga do Greenhouse na API pública e prepara as respostas. */
export async function loadOfficialQuestions(userId: string, applicationId: string): Promise<{ total: number; pendingAi: string[] } | null> {
  const app = await ownedApplication(userId, applicationId);
  const ref = officialForm(app);
  if (!ref || !isPreparing(app.stage)) return null;
  const fields = await fetchGreenhouseForm(ref);
  if (!fields.length) return null;
  const { pendingAi } = await syncForm(userId, app, fields);
  return { total: await prisma.applicationAnswer.count({ where: { applicationId: app.id } }), pendingAi };
}

/** Pede à IA os rascunhos que faltam, se ela estiver configurada e autorizada. Devolve a tarefa. */
export async function requestDrafts(
  userId: string,
  app: Pick<Application, "id" | "profileId" | "matchId">,
  keys: readonly string[],
  meta?: RequestMeta,
  origin: "MANUAL" | "AUTO" = "MANUAL",
): Promise<string | null> {
  if (!keys.length) return null;
  const access = await aiAccess(userId, app.profileId);
  if (!access.ok) return null;
  const { id } = await enqueueTask({ userId, profileId: app.profileId, type: "FORM_ANSWERS", matchId: app.matchId, params: { applicationId: app.id, keys: [...keys] }, origin, dedupe: app.id }, meta);
  return id;
}

/** O máximo que a leitura leva: duas tentativas de 15 segundos, com folga. */
const READING_MAX_MS = 45_000;

/** Avisa a página da candidatura de que as perguntas estão a caminho. Falso quando o site não as publica. */
export async function expectQuestions(applicationId: string): Promise<boolean> {
  const app = await prisma.application.findUnique({ where: { id: applicationId }, select: { applyUrl: true, jobUrl: true } });
  if (!app || !officialForm(app)) return false;
  await prisma.application.updateMany({ where: { id: applicationId }, data: { questionsUntil: new Date(Date.now() + READING_MAX_MS) } });
  return true;
}

/**
 * Lê as perguntas oficiais, quando há API para isso, e pede os rascunhos que faltam. Melhor esforço: a
 * candidatura segue sem isso, e as perguntas aparecem quando a extensão abrir o formulário.
 */
export async function prepareQuestions(userId: string, applicationId: string, meta: RequestMeta, origin: "MANUAL" | "AUTO" = "MANUAL"): Promise<{ total: number; taskId: string | null } | null> {
  try {
    const loaded = await loadOfficialQuestions(userId, applicationId);
    if (!loaded) return null;
    const app = await ownedApplication(userId, applicationId);
    return { total: loaded.total, taskId: await requestDrafts(userId, app, loaded.pendingAi, meta, origin) };
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : "erro", applicationId }, "perguntas do formulário não carregadas");
    return null;
  } finally {
    // Só depois de pedir os rascunhos: a página passa a esperar por eles sem deixar de se atualizar.
    await prisma.application.updateMany({ where: { id: applicationId, questionsUntil: { not: null } }, data: { questionsUntil: null } }).catch(() => undefined);
  }
}

/** Perguntas em que um rascunho da IA ajuda: sem resposta e não reservadas à pessoa. */
export async function draftableKeys(applicationId: string): Promise<string[]> {
  const rows = await prisma.applicationAnswer.findMany({
    where: { applicationId, status: "PERSON", answerEnc: null },
    orderBy: { position: "asc" },
    include: { application: { select: { company: true } } },
  });
  return rows
    .filter((r) => {
      const field: FormField = { id: r.key, label: r.question, type: r.fieldType as FieldType, options: r.options, required: r.required };
      return aiCanDraft(field, classifyField(field, { company: r.application.company }).kind);
    })
    .map((r) => r.key);
}

/** Tipos de pergunta cuja resposta não vai para o banco: contato, documentos e dados que o perfil já calcula. */
const NOT_FOR_BANK = new Set<FieldKind>(["consent", "document", "birthDate", "age", "adult", "postalCode", "address", "otherFile", "resume", "coverLetter", "fullName", "firstName", "lastName", "email", "phone", "phoneCountry"]);

function bankable(field: FormField): boolean {
  if (field.label.trim().length < 5 || field.type === "FILE" || field.type === "CHECKBOX" || field.type === "DATE") return false;
  if (sensitiveFieldTopic(field) || sensitiveTopic(field.label)) return false;
  const { kind } = classifyField(field);
  return !kind || !NOT_FOR_BANK.has(kind);
}

/** Número de documento (CPF, Social Security) ou telefone solto numa resposta: não vai para o banco. */
const PERSONAL_NUMBER = /(?<!\d)(?:\d{3}\.?\d{3}\.?\d{3}-?\d{2}|\d{3}-\d{2}-\d{4})(?!\d)/;

/** Guarda no banco de respostas o que a pessoa respondeu uma vez, para a próxima candidatura. */
export async function rememberAnswer(userId: string, app: Pick<Application, "profileId" | "company">, field: FormField, values: readonly string[], lang: FormLang, meta: RequestMeta): Promise<boolean> {
  const answer = values.join("\n").trim().slice(0, ANSWER_MAX);
  if (!answer || !bankable(field) || PERSONAL_NUMBER.test(answer)) return false;
  const question = field.label.trim().slice(0, QUESTION_MAX);
  const key = bankKey(question, app.company);
  const entries = await loadBank(app.profileId);
  const same = entries.find((e) => bankKey(e.question, app.company) === key || bankKey(e.question, null) === key);
  if (same) {
    if (same.answer.trim() === answer && same.reviewed) return false;
    await prisma.answerBankEntry.update({ where: { id: same.id }, data: { answer, reviewedAt: new Date(), language: bankLanguage(lang) } });
    await audit({ action: "ai.answer.update", userId, profileId: app.profileId, entityType: "answer", entityId: same.id, ...meta });
    return true;
  }
  if (entries.length >= ANSWERS_PER_PROFILE_MAX) return false;
  const created = await prisma.answerBankEntry.create({ data: { profileId: app.profileId, question, answer, language: bankLanguage(lang), origin: "MANUAL", reviewedAt: new Date() }, select: { id: true } });
  await audit({ action: "ai.answer.create", userId, profileId: app.profileId, entityType: "answer", entityId: created.id, ...meta });
  return true;
}

/** O que foi aprovado mudou: precisa de nova aprovação. */
const ANSWER_CHANGED = "Uma resposta mudou depois da aprovação.";

/** Resposta da pessoa a uma pergunta da candidatura, no Farol ou no painel da extensão. */
export async function answerQuestion(
  userId: string,
  applicationId: string,
  input: { key: string; values: readonly string[]; remember: boolean },
  meta: RequestMeta,
  actor: Actor = "PERSON",
): Promise<{ values: string[]; remembered: boolean }> {
  const app = await ownedApplication(userId, applicationId);
  if (!isPreparing(app.stage)) throw new ApplicationError("A candidatura já foi enviada: as respostas dela não mudam mais.", "conflict");
  const row = await prisma.applicationAnswer.findUnique({ where: { applicationId_key: { applicationId: app.id, key: input.key } } });
  if (!row) throw new ApplicationError("Pergunta não encontrada nesta candidatura.");
  if (row.status === "SENSITIVE" || row.status === "PAGE") throw new ApplicationError("Esta pergunta é respondida só na página do formulário: o Farol não recebe a resposta.");
  const field: FormField = { id: row.key, label: row.question, type: row.fieldType as FieldType, options: row.options, required: row.required };
  const empty = !input.values.some((v) => v.trim());
  if (empty) {
    await prisma.applicationAnswer.update({ where: { id: row.id }, data: { answerEnc: null, origin: null, status: "PERSON", note: row.required ? "Falta a sua resposta." : "Opcional: em branco por escolha sua." } });
    await cancelQueued(prisma, { applicationId: app.id }, ANSWER_CHANGED);
    return { values: [], remembered: false };
  }
  const values = coerceValues(field, input.values);
  if (!values) throw new ApplicationError(row.options.length ? "Escolha uma das opções do formulário." : row.fieldType === "NUMBER" ? "Escreva só o número." : "Confira a resposta.");
  const changed = decodeValues(app.id, row.key, row.answerEnc).join("\n") !== values.join("\n");
  await prisma.applicationAnswer.update({
    where: { id: row.id },
    // Confirmar um rascunho sem mudar o texto mantém a origem dele (IA, banco ou perfil).
    data: { answerEnc: encodeValues(app.id, row.key, values), status: "READY", origin: changed ? "PERSON" : row.origin, note: null },
  });
  if (changed) await cancelQueued(prisma, { applicationId: app.id }, ANSWER_CHANGED);
  const lang = formLang(guessLanguage(row.question) ?? app.language);
  const remembered = input.remember && (changed || row.origin === "AI") ? await rememberAnswer(userId, app, field, values, lang, meta) : false;
  if (changed) await addEvent(prisma, app.id, { kind: "answers", actor, summary: `Resposta sua: “${row.question.slice(0, 120)}”.${remembered ? " Guardada no banco de respostas." : ""}` });
  return { values, remembered };
}

/** Marca como conferidas todas as respostas que pedem conferência. */
export async function confirmAnswers(userId: string, applicationId: string): Promise<number> {
  const app = await ownedApplication(userId, applicationId);
  const { count } = await prisma.applicationAnswer.updateMany({ where: { applicationId: app.id, status: "REVIEW", answerEnc: { not: null } }, data: { status: "READY", note: null } });
  return count;
}

export interface AnswerSummary {
  total: number;
  ready: number;
  review: number;
  /** Obrigatórias sem resposta, que a pessoa pode responder no Farol. */
  missing: number;
  /** Só na página: aceites, documentos, anexos e dados sensíveis. */
  onPage: number;
}

export function summarizeAnswers(answers: readonly Pick<AnswerView, "status" | "required">[]): AnswerSummary {
  const count = (test: (a: Pick<AnswerView, "status" | "required">) => boolean) => answers.filter(test).length;
  return {
    total: answers.length,
    ready: count((a) => a.status === "READY"),
    review: count((a) => a.status === "REVIEW"),
    missing: count((a) => a.status === "PERSON" && a.required),
    onPage: count((a) => a.status === "PAGE" || a.status === "SENSITIVE"),
  };
}

export interface FinalAnswer {
  field: FormField;
  values: string[];
}

/**
 * Respostas como ficaram no formulário no momento do envio, sem o que o Farol não guarda (sensíveis, aceites
 * e documentos). `learn` traz as perguntas que a pessoa respondeu na página, para o banco de respostas.
 */
export async function collectFinalAnswers(app: Application, finals: readonly FinalAnswer[]) {
  const rows = await prisma.applicationAnswer.findMany({ where: { applicationId: app.id } });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const fields = cleanFields(finals.map((f) => f.field));
  const hasLastName = fields.some((f) => classifyField(f).kind === "lastName");
  const seen = new Map<string, number>();
  const kept: { question: string; value: string; origin: AnswerOrigin | null }[] = [];
  const learn: FinalAnswer[] = [];
  for (const [i, field] of fields.entries()) {
    const { kind, key: classKey } = classifyField(field, { hasLastName, company: app.company });
    const base = classKey || normalizeText(field.name) || field.id;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const values = (finals[i]?.values ?? []).map((v) => v.trim().slice(0, ANSWER_MAX)).filter(Boolean);
    if (!values.length || field.type === "FILE" || field.type === "CHECKBOX") continue;
    if (sensitiveFieldTopic(field) || kind === "consent" || kind === "document") continue;
    const row = byKey.get(n > 1 ? `${base}#${n}` : base);
    const prepared = row ? decodeValues(app.id, row.key, row.answerEnc) : [];
    const same = prepared.join("\n") === values.join("\n");
    kept.push({ question: field.label.slice(0, 300) || "Pergunta sem texto", value: values.join("; "), origin: same ? ((row?.origin as AnswerOrigin | null) ?? null) : row ? "PERSON" : null });
    if (row && !same && (row.status === "PERSON" || row.origin === "AI")) learn.push({ field, values });
  }
  return { kept: kept.slice(0, QUESTIONS_MAX), learn, lang: formLang(guessLanguage(fields.map((f) => f.label).join(" ")) ?? app.language) };
}

/** Guarda no banco o que a pessoa respondeu na página. Devolve quantas respostas novas entraram. */
export async function learnAnswers(userId: string, app: Application, final: Pick<Awaited<ReturnType<typeof collectFinalAnswers>>, "learn" | "lang">, meta: RequestMeta): Promise<number> {
  let learned = 0;
  for (const l of final.learn) {
    try {
      if (await rememberAnswer(userId, app, l.field, l.values, final.lang, meta)) learned++;
    } catch (err) {
      logger.error({ err, applicationId: app.id }, "falha ao guardar resposta no banco");
    }
  }
  return learned;
}
