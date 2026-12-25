import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { DEFAULT_TIME_ZONE } from "@/lib/dates";
import { SENIORITIES } from "@/modules/sources/classify";
import type { SearchCriteria } from "@/modules/search/matching";
import type { ApplicationSettings } from "@/generated/prisma/client";
import type { Db } from "./events";
import type { LimitSettings, SentRecord } from "./limits";

/** Limites de envio e modo automático de um perfil. Sem linha no banco, valem os padrões do esquema. */

const WORK_MODES = ["ONSITE", "HYBRID", "REMOTE"] as const;
const CONTRACTS = ["CLT", "PJ", "INTERNSHIP", "APPRENTICESHIP", "TEMPORARY", "FREELANCE", "VOLUNTEER", "TRAINEE", "FIXED_TERM", "PERMANENT"] as const;

/** Critérios do modo automático (seção 8.2 do pedido). Lista vazia = sem restrição. */
export const autoCriteriaSchema = z.object({
  minScore: z.number().int().min(0).max(100).catch(75),
  allowedCompanies: z.array(z.string().max(80)).max(100).catch([]),
  blockedCompanies: z.array(z.string().max(80)).max(200).catch([]),
  countries: z.array(z.string().length(2)).max(60).catch([]),
  cities: z.array(z.string().max(80)).max(30).catch([]),
  workModes: z.array(z.enum(WORK_MODES)).catch([]),
  contractTypes: z.array(z.enum(CONTRACTS)).catch([]),
  seniorities: z.array(z.enum(SENIORITIES)).catch([]),
  languages: z.array(z.string().max(5)).max(20).catch([]),
  salaryMin: z.number().int().min(1).nullable().catch(null),
  salaryCurrency: z.string().length(3).nullable().catch(null),
  salaryPeriod: z.enum(["HOUR", "MONTH", "YEAR"]).nullable().catch(null),
  /** Aceitar vagas "compatíveis com condições" (visto a pedir, idioma a conferir...). */
  includeConditional: z.boolean().catch(false),
});
export type AutoCriteria = z.output<typeof autoCriteriaSchema>;

export const defaultCriteria = (): AutoCriteria => autoCriteriaSchema.parse({});

export function readCriteria(raw: unknown): AutoCriteria {
  const parsed = autoCriteriaSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : defaultCriteria();
}

/** Critérios no formato do filtro das operações de busca. */
export function toSearchCriteria(c: AutoCriteria): SearchCriteria {
  return {
    keywords: [],
    excludedKeywords: [],
    searchDescription: false,
    areas: [],
    countries: c.countries,
    excludedCountries: [],
    cities: c.cities,
    workModes: c.workModes,
    contractTypes: c.contractTypes,
    seniorities: c.seniorities,
    languages: c.languages,
    salaryMin: c.salaryMin,
    salaryCurrency: c.salaryCurrency,
    salaryPeriod: c.salaryPeriod,
    maxAgeDays: null,
  };
}

/** Padrões iguais aos do esquema (src: prisma/schema.prisma, ApplicationSettings). */
export const DEFAULT_SETTINGS: Omit<ApplicationSettings, "profileId" | "updatedAt"> = {
  dailyLimit: 10,
  weeklyLimit: 40,
  sourceDailyLimit: 5,
  operationDailyLimit: 5,
  minIntervalMinutes: 2,
  weekdays: [1, 2, 3, 4, 5, 6, 7],
  windowStart: 480,
  windowEnd: 1200,
  timeZone: DEFAULT_TIME_ZONE,
  maxErrors: 3,
  consecutiveErrors: 0,
  pausedAt: null,
  pausedReason: null,
  formAutoSubmit: false,
  autoEnabled: false,
  autoCriteria: null,
  autoDailyMax: 5,
  autoOperationMax: 3,
  autoCoverLetter: true,
  autoSendEmail: false,
  autoLastRunAt: null,
};

export type SettingsView = Omit<ApplicationSettings, "profileId" | "updatedAt" | "autoCriteria"> & { profileId: string; criteria: AutoCriteria };

/** Configurações do perfil. Só para uso interno: quem chama já conferiu o dono do perfil. */
export async function applicationSettings(profileId: string, db: Db = prisma): Promise<SettingsView> {
  const row = await db.applicationSettings.findUnique({ where: { profileId } });
  const { autoCriteria, ...rest } = row ?? { ...DEFAULT_SETTINGS, profileId };
  return { ...rest, profileId, criteria: readCriteria(autoCriteria) };
}

export const toLimitSettings = (s: SettingsView): LimitSettings => ({
  dailyLimit: s.dailyLimit,
  weeklyLimit: s.weeklyLimit,
  sourceDailyLimit: s.sourceDailyLimit,
  operationDailyLimit: s.operationDailyLimit,
  minIntervalMinutes: s.minIntervalMinutes,
  weekdays: s.weekdays,
  windowStart: s.windowStart,
  windowEnd: s.windowEnd,
  timeZone: s.timeZone,
  pausedAt: s.pausedAt,
  pausedReason: s.pausedReason,
});

/**
 * Envios que contam nos limites: os confirmados dos últimos 8 dias, os que estão saindo agora e os
 * incertos (podem ter saído).
 */
export async function recentSends(profileId: string, now = new Date(), db: Db = prisma): Promise<SentRecord[]> {
  const rows = await db.applicationSubmission.findMany({
    where: {
      profileId,
      OR: [
        { status: { in: ["SENT", "UNCERTAIN"] }, sentAt: { gte: new Date(now.getTime() - 8 * 86_400_000) } },
        { status: "SENDING", updatedAt: { gte: new Date(now.getTime() - 60 * 60_000) } },
      ],
    },
    select: { sentAt: true, updatedAt: true, application: { select: { source: true, operationIds: true } } },
  });
  return rows.map((r) => {
    const sentAt = r.sentAt ?? r.updatedAt;
    return { sentAt: sentAt > now ? now : sentAt, source: r.application.source, operationIds: r.application.operationIds };
  });
}

/** Conta um erro de envio; no limite de erros seguidos, pausa os envios do perfil. Devolve true se pausou. */
export async function registerSendError(profileId: string, reason: string, now = new Date()): Promise<boolean> {
  const row = await prisma.applicationSettings.upsert({
    where: { profileId },
    create: { profileId, consecutiveErrors: 1 },
    update: { consecutiveErrors: { increment: 1 } },
    select: { consecutiveErrors: true, maxErrors: true, pausedAt: true },
  });
  if (row.pausedAt || row.consecutiveErrors < row.maxErrors) return false;
  const { count } = await prisma.applicationSettings.updateMany({
    where: { profileId, pausedAt: null },
    data: { pausedAt: now, pausedReason: `Envios em pausa depois de ${row.consecutiveErrors} ${row.consecutiveErrors === 1 ? "erro" : "erros seguidos"}. Último: ${reason}`.slice(0, 400) },
  });
  return count > 0;
}

export async function clearSendErrors(profileId: string): Promise<void> {
  await prisma.applicationSettings.updateMany({ where: { profileId, consecutiveErrors: { gt: 0 } }, data: { consecutiveErrors: 0 } });
}
