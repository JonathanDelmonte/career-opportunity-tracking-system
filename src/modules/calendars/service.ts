import "server-only";
import { prisma } from "@/lib/db";
import type { OAuthGrant } from "@/generated/prisma/client";
import { audit, type RequestMeta } from "@/modules/audit/audit";
import type { OAuthProvider } from "@/modules/oauth/catalog";
import { OAuthError } from "@/modules/oauth/errors";
import { accountCall, giveBack } from "@/modules/oauth/tokens";
import { CALENDARS } from "./catalog";
import { endCalendarConsent } from "./consent";
import { API, syncCalendar, type SyncResult } from "./sync";

/** Ligar, ajustar e desligar a gravação dos eventos de um perfil no Google Agenda ou no Outlook. */

/** Erro com texto pronto para a tela. */
export class CalendarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarError";
  }
}

export interface CalendarOptions {
  includeApplications: boolean;
  reminders: boolean;
}

const grantKey = (profileId: string, provider: OAuthProvider) => ({ profileId_provider_purpose: { profileId, provider, purpose: "calendar" } });
const ownedGrant = (userId: string, profileId: string, provider: OAuthProvider) => prisma.oAuthGrant.findFirst({ where: { profileId, provider, purpose: "calendar", profile: { userId } }, include: { calendar: true } });

async function connected(userId: string, profileId: string, provider: OAuthProvider) {
  const grant = await ownedGrant(userId, profileId, provider);
  if (!grant?.calendar) throw new CalendarError(`${CALENDARS[provider].The} não está conectado a este perfil.`);
  return { grant, sync: grant.calendar };
}

const LATER = { fingerprint: null, goneAt: null, failures: 0, lastError: null } as const;
/** Esquece o calendário anterior: o próximo a gravar cria outro. */
const forgetCalendar = (grantId: string) => prisma.$transaction([prisma.calendarEntry.deleteMany({ where: { syncId: grantId } }), prisma.calendarSync.update({ where: { grantId }, data: { calendarId: null, ...LATER, nextSyncAt: new Date() } })]);

/** Depois do login: liga a gravação, no mesmo calendário de antes quando ele ainda está ao alcance da conta. */
export async function linkCalendar(userId: string, grant: OAuthGrant, options: CalendarOptions, meta: RequestMeta): Promise<void> {
  const provider = grant.provider as OAuthProvider;
  const data = { ...options, ...LATER, nextSyncAt: new Date() };
  const sync = await prisma.calendarSync.upsert({ where: { grantId: grant.id }, create: { grantId: grant.id, ...data }, update: data });
  if (sync.calendarId) {
    // Outra conta, outro aplicativo ou calendário apagado por lá: começa um novo.
    const there = await API[provider](accountCall(grant))
      .exists(sync.calendarId)
      .catch((err) => {
        if (err instanceof OAuthError) return true;
        throw err;
      });
    if (!there) await forgetCalendar(grant.id);
  }
  await audit({ action: "calendar.sync.connect", userId, profileId: grant.profileId, entityType: "calendarSync", entityId: provider, metadata: { ...options }, ...meta });
}

export async function setCalendarOptions(userId: string, profileId: string, provider: OAuthProvider, options: CalendarOptions, meta: RequestMeta): Promise<void> {
  const { sync } = await connected(userId, profileId, provider);
  await prisma.calendarSync.update({ where: { grantId: sync.grantId }, data: { ...options, nextSyncAt: new Date() } });
  await audit({ action: "calendar.sync.update", userId, profileId, entityType: "calendarSync", entityId: provider, metadata: { ...options }, ...meta });
}

/** Grava agora, a pedido da pessoa, e confere se o calendário continua lá. */
export async function syncNow(userId: string, profileId: string, provider: OAuthProvider): Promise<SyncResult & { error: string | null }> {
  const { sync } = await connected(userId, profileId, provider);
  const result = await syncCalendar(sync.grantId, { deadline: Date.now() + 40_000, check: true });
  if (result.status !== "failed") return { ...result, error: null };
  const after = await ownedGrant(userId, profileId, provider);
  return { ...result, error: after?.lastError ?? (after?.calendar?.goneAt ? `O calendário do Farol não está mais ${CALENDARS[provider].at}.` : (after?.calendar?.lastError ?? null)) };
}

/** Cria o calendário de novo, depois que a pessoa o apagou por lá. */
export async function recreateCalendar(userId: string, profileId: string, provider: OAuthProvider, meta: RequestMeta): Promise<void> {
  const { sync } = await connected(userId, profileId, provider);
  if (!sync.goneAt) return;
  await forgetCalendar(sync.grantId);
  await audit({ action: "calendar.sync.recreate", userId, profileId, entityType: "calendarSync", entityId: provider, ...meta });
}

/**
 * Desliga: devolve a autorização, apaga o que o Farol guardava dela e revoga o consentimento. O calendário só
 * sai da conta da pessoa se ela pedir. Devolve se ele foi apagado (nulo: não foi pedido).
 */
export async function disconnectCalendar(userId: string, profileId: string, provider: OAuthProvider, opts: { deleteCalendar: boolean }, meta: RequestMeta): Promise<{ deleted: boolean | null }> {
  const grant = await ownedGrant(userId, profileId, provider);
  let deleted: boolean | null = null;
  if (grant) {
    const calendarId = grant.calendar?.goneAt ? null : grant.calendar?.calendarId;
    if (opts.deleteCalendar && calendarId) {
      deleted = await API[provider](accountCall(grant))
        .destroy(calendarId)
        .then(() => true)
        .catch((err) => {
          if (err instanceof OAuthError) return false;
          throw err;
        });
    }
    await giveBack([grant]);
    await prisma.oAuthGrant.deleteMany({ where: { id: grant.id } });
    await audit({ action: "calendar.sync.disconnect", userId, profileId, entityType: "calendarSync", entityId: provider, metadata: { deleted }, ...meta });
  }
  await endCalendarConsent(userId, profileId, provider, meta);
  return { deleted };
}

const statusOf = (grant: { status: string }, sync: { goneAt: Date | null; failures: number }) =>
  grant.status === "expired" ? ("expired" as const) : sync.goneAt ? ("gone" as const) : sync.failures ? ("failing" as const) : ("ok" as const);
export type CalendarStatus = ReturnType<typeof statusOf>;

/** Situação de cada agenda ligada ao perfil, para as listas. */
export async function calendarStatuses(profileId: string): Promise<Partial<Record<OAuthProvider, CalendarStatus>>> {
  const grants = await prisma.oAuthGrant.findMany({ where: { profileId, purpose: "calendar" }, select: { provider: true, status: true, calendar: { select: { goneAt: true, failures: true } } } });
  return Object.fromEntries(grants.flatMap((g) => (g.calendar ? [[g.provider, statusOf(g, g.calendar)]] : [])));
}

/** O que a tela mostra de uma conexão. Nenhum token sai daqui. */
export async function calendarView(profileId: string, provider: OAuthProvider, now = new Date()) {
  const grant = await prisma.oAuthGrant.findUnique({ where: grantKey(profileId, provider), select: { status: true, lastError: true, createdAt: true, calendar: true } });
  const sync = grant?.calendar;
  if (!grant || !sync) return null;
  const states = await prisma.calendarEntry.groupBy({ by: ["state"], where: { syncId: sync.grantId }, _count: true });
  const count = (state: string) => states.find((s) => s.state === state)?._count ?? 0;
  return {
    status: statusOf(grant, sync),
    error: grant.lastError ?? sync.lastError,
    /** Gravando neste momento, ou esperando a primeira vez. */
    working: grant.status === "ok" && !sync.goneAt && !sync.failures && (Boolean(sync.leaseUntil && sync.leaseUntil > now) || !sync.lastSyncAt),
    includeApplications: sync.includeApplications,
    reminders: sync.reminders,
    connectedAt: grant.createdAt,
    lastSyncAt: sync.lastSyncAt,
    nextSyncAt: sync.nextSyncAt,
    written: count("ok"),
    refused: count("refused"),
    removed: count("removed"),
  };
}
export type CalendarView = NonNullable<Awaited<ReturnType<typeof calendarView>>>;
