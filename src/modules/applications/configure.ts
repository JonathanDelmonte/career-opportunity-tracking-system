import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isCountryCode } from "@/lib/countries";
import { bool, lines, optInt, optStr, str, strList } from "@/lib/forms";
import { isTimeZone, parseTimeInput } from "@/lib/timezone";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import { aiAccess } from "@/modules/ai/consent";
import { AD_LANGUAGE_CODES, CURRENCY_CODES } from "@/modules/operations/options";
import { SENIORITIES } from "@/modules/sources/classify";
import type { Prisma } from "@/generated/prisma/client";
import { GUARDIAN_MESSAGE, grantApplicationConsent, hasApplicationConsent, minorWithoutGuardian, UNATTENDED_OFF } from "./consent";
import { ApplicationError } from "./errors";
import { cancelQueued, lockSending } from "./queue";
import { applicationSettings, type AutoCriteria } from "./settings";

/** Gravação dos limites de envio e do modo automático de um perfil. Quem chama já conferiu o dono. */

const amount = (min: number, max: number) => z.number({ error: "Informe um número" }).int().min(min, `Mínimo de ${min}`).max(max, `Máximo de ${max}`);
const clock = z.number({ error: "Informe um horário" }).int().min(0).max(1439);

export const limitsSchema = z
  .object({
    dailyLimit: amount(1, 50),
    weeklyLimit: amount(1, 200),
    sourceDailyLimit: amount(1, 50),
    operationDailyLimit: amount(1, 50),
    minIntervalMinutes: amount(1, 240),
    maxErrors: amount(1, 10),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .transform((v) => [...new Set(v)].sort())
      .pipe(z.array(z.number()).min(1, "Escolha pelo menos um dia")),
    windowStart: clock,
    windowEnd: clock,
    timeZone: z.string().refine(isTimeZone, "Fuso horário inválido"),
    formAutoSubmit: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.weeklyLimit < v.dailyLimit) ctx.addIssue({ code: "custom", path: ["weeklyLimit"], message: "O limite da semana precisa ser igual ou maior que o do dia." });
  });
export type LimitsInput = z.output<typeof limitsSchema>;

/** Número de um campo; `undefined` quando vazio, para a mensagem ser "Informe um número". */
const num = (fd: FormData, key: string) => optInt(fd, key) ?? undefined;

export function readLimitsForm(fd: FormData) {
  return {
    dailyLimit: num(fd, "dailyLimit"),
    weeklyLimit: num(fd, "weeklyLimit"),
    sourceDailyLimit: num(fd, "sourceDailyLimit"),
    operationDailyLimit: num(fd, "operationDailyLimit"),
    minIntervalMinutes: num(fd, "minIntervalMinutes"),
    maxErrors: num(fd, "maxErrors"),
    weekdays: strList(fd, "weekdays").map(Number),
    windowStart: parseTimeInput(str(fd, "windowStart")) ?? undefined,
    windowEnd: parseTimeInput(str(fd, "windowEnd")) ?? undefined,
    timeZone: str(fd, "timeZone"),
    formAutoSubmit: bool(fd, "formAutoSubmit"),
  };
}

export async function saveLimits(userId: string, profileId: string, input: LimitsInput, meta: RequestMeta): Promise<void> {
  if (input.formAutoSubmit && (await minorWithoutGuardian(profileId))) throw new ApplicationError(GUARDIAN_MESSAGE, "consent");
  await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, ...input }, update: input });
  // Os horários previstos valiam para os limites antigos: a próxima tentativa recalcula.
  await prisma.applicationSubmission.updateMany({ where: { profileId, status: "QUEUED", notBefore: { not: null } }, data: { notBefore: null } });
  await audit({ action: "application.settings.update", userId, profileId, entityType: "application", metadata: { limits: true, daily: input.dailyLimit, weekly: input.weeklyLimit, autoSubmit: input.formAutoSubmit }, ...meta });
}

export async function pauseSending(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  const data = { pausedAt: new Date(), pausedReason: "Você colocou os envios em pausa." };
  await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
  await audit({ action: "application.pause", userId, profileId, entityType: "application", ...meta });
}

export async function resumeSending(userId: string, profileId: string, meta: RequestMeta): Promise<void> {
  await prisma.applicationSettings.updateMany({ where: { profileId }, data: { pausedAt: null, pausedReason: null, consecutiveErrors: 0 } });
  await prisma.applicationSubmission.updateMany({ where: { profileId, status: "QUEUED" }, data: { notBefore: null } });
  await audit({ action: "application.resume", userId, profileId, entityType: "application", ...meta });
}

// ───── Modo automático ─────

const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
const CONTRACTS = ["CLT", "PJ", "INTERNSHIP", "APPRENTICESHIP", "TEMPORARY", "FREELANCE", "VOLUNTEER", "TRAINEE", "FIXED_TERM", "PERMANENT"] as const;

const names = (max: number, label: string) =>
  z
    .array(z.string().trim().min(1).max(80, `Cada ${label} pode ter até 80 caracteres`))
    .transform((list) => list.filter((v, i) => list.findIndex((o) => o.toLocaleLowerCase("pt-BR") === v.toLocaleLowerCase("pt-BR")) === i))
    .pipe(z.array(z.string()).max(max, `No máximo ${max} itens`));
const oneOf = <T extends readonly [string, ...string[]]>(values: T) => z.array(z.enum(values)).transform((v) => [...new Set(v)]);

export const automationSchema = z
  .object({
    enabled: z.boolean(),
    dailyMax: amount(1, 20),
    operationMax: amount(1, 20),
    coverLetter: z.boolean(),
    sendEmail: z.boolean(),
    criteria: z.object({
      minScore: amount(0, 100),
      allowedCompanies: names(100, "empresa"),
      blockedCompanies: names(200, "empresa"),
      countries: z
        .array(z.string())
        .transform((v) => [...new Set(v.map((c) => c.toUpperCase()))])
        .refine((v) => v.every(isCountryCode), "País inválido")
        .pipe(z.array(z.string()).max(60, "No máximo 60 países")),
      cities: names(30, "cidade"),
      workModes: oneOf(WORK_MODES),
      contractTypes: oneOf(CONTRACTS),
      seniorities: oneOf(SENIORITIES),
      languages: oneOf(AD_LANGUAGE_CODES),
      salaryMin: z.number({ error: "Informe um número" }).int().min(1, "Informe um valor maior que zero").max(10_000_000, "Valor alto demais").nullable(),
      salaryCurrency: z.enum(CURRENCY_CODES).nullable(),
      salaryPeriod: z.enum(["HOUR", "MONTH", "YEAR"]).nullable(),
      includeConditional: z.boolean(),
    }),
  })
  .superRefine((v, ctx) => {
    if (v.criteria.salaryMin && !v.criteria.salaryCurrency) ctx.addIssue({ code: "custom", path: ["criteria", "salaryCurrency"], message: "Escolha a moeda do salário mínimo" });
    if (v.criteria.salaryMin && !v.criteria.salaryPeriod) ctx.addIssue({ code: "custom", path: ["criteria", "salaryPeriod"], message: "Escolha o período do salário mínimo" });
  });
export type AutomationInput = z.output<typeof automationSchema>;

export function readAutomationForm(fd: FormData) {
  return {
    enabled: bool(fd, "enabled"),
    dailyMax: num(fd, "dailyMax"),
    operationMax: num(fd, "operationMax"),
    coverLetter: bool(fd, "coverLetter"),
    sendEmail: bool(fd, "sendEmail"),
    criteria: {
      minScore: num(fd, "minScore"),
      allowedCompanies: lines(fd, "allowedCompanies"),
      blockedCompanies: lines(fd, "blockedCompanies"),
      countries: strList(fd, "countries"),
      cities: lines(fd, "cities"),
      workModes: strList(fd, "workModes"),
      contractTypes: strList(fd, "contractTypes"),
      seniorities: strList(fd, "seniorities"),
      languages: strList(fd, "languages"),
      salaryMin: optInt(fd, "salaryMin"),
      salaryCurrency: optStr(fd, "salaryCurrency"),
      salaryPeriod: optStr(fd, "salaryPeriod"),
      includeConditional: bool(fd, "includeConditional"),
    },
  };
}

/**
 * O que falta para o modo automático funcionar neste perfil. Sem análise da IA não há nota de
 * compatibilidade, e é ela que decide.
 */
export async function automationRequirements(userId: string, profileId: string) {
  const [access, resumes, operations, sender] = await Promise.all([
    aiAccess(userId, profileId),
    prisma.resume.count({ where: { profileId, kind: { not: "TAILORED" } } }),
    prisma.searchOperation.count({ where: { profileId, status: "ACTIVE", autoRun: true } }),
    prisma.emailSender.findUnique({ where: { profileId }, select: { status: true } }),
  ]);
  return { ai: access.ok, resume: resumes > 0, operations: operations > 0, email: sender?.status === "ok" };
}

/**
 * Grava o modo automático. Desligar o envio sem confirmação também tira da fila o que já tinha entrado por
 * ele: devolve quantas candidaturas voltaram a esperar a aprovação da pessoa.
 */
export async function saveAutomation(userId: string, profileId: string, input: AutomationInput, opts: { consent: boolean }, meta: RequestMeta): Promise<number> {
  if (input.enabled) {
    if (await minorWithoutGuardian(profileId)) throw new ApplicationError(GUARDIAN_MESSAGE, "consent");
    const ready = await automationRequirements(userId, profileId);
    if (!ready.ai) throw new ApplicationError("O modo automático usa a nota de compatibilidade da IA: configure um provedor e autorize a IA neste perfil antes de ligar.", "not_configured");
    if (!ready.resume) throw new ApplicationError("Crie um currículo neste perfil antes de ligar o modo automático.", "not_configured");
    if (!(await hasApplicationConsent(userId, profileId, "automation"))) {
      if (!opts.consent) throw new ApplicationError("Para ligar, marque a autorização do modo automático.", "consent");
      await grantApplicationConsent(userId, profileId, "automation", meta);
    }
  }
  const criteria: AutoCriteria = input.criteria as AutoCriteria;
  const data = {
    autoEnabled: input.enabled,
    autoDailyMax: input.dailyMax,
    autoOperationMax: input.operationMax,
    autoCoverLetter: input.coverLetter,
    autoSendEmail: input.enabled && input.sendEmail,
    autoCriteria: criteria as unknown as Prisma.InputJsonValue,
  };
  const returned = await prisma.$transaction(async (tx) => {
    await lockSending(tx, profileId);
    await tx.applicationSettings.upsert({ where: { profileId }, create: { profileId, ...data }, update: data });
    return data.autoSendEmail ? 0 : cancelQueued(tx, { profileId, approvedBy: "RULE" }, UNATTENDED_OFF);
  });
  await audit({
    action: "application.settings.update",
    userId,
    profileId,
    entityType: "application",
    metadata: { automation: input.enabled, minScore: criteria.minScore, sendEmail: data.autoSendEmail },
    ...meta,
  });
  return returned;
}

/** Acrescenta uma empresa às bloqueadas do modo automático (botão da candidatura). */
export async function blockCompany(userId: string, profileId: string, company: string, meta: RequestMeta): Promise<void> {
  const { criteria } = await applicationSettings(profileId);
  const name = company.trim().slice(0, 80);
  if (!name || criteria.blockedCompanies.some((c) => c.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"))) return;
  if (criteria.blockedCompanies.length >= 200) throw new ApplicationError("A lista de empresas bloqueadas está cheia (200).");
  const autoCriteria = { ...criteria, blockedCompanies: [...criteria.blockedCompanies, name] } as unknown as Prisma.InputJsonValue;
  await prisma.applicationSettings.upsert({ where: { profileId }, create: { profileId, autoCriteria }, update: { autoCriteria } });
  await audit({ action: "application.settings.update", userId, profileId, entityType: "application", metadata: { blocked: true }, ...meta });
}
